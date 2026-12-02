import assert from 'node:assert/strict'
import fs from 'node:fs'
import {chromium} from 'playwright-core'
import {read,client,outcome} from '../src/chain.js'

const prod=process.env.DOCKET_PROD||'http://127.0.0.1:4173/'
const demo=process.env.DOCKET_DEMO||'http://127.0.0.1:4174/'
const output=process.argv[2]||'evidence/browser.json'
if(fs.existsSync(output))throw Error('Choose a new evidence path')
const config=JSON.parse(fs.readFileSync('public/deployment.json'))
const launch={executablePath:process.env.DOCKET_CHROME,channel:process.env.DOCKET_CHROME_CHANNEL,
  args:process.env.DOCKET_CHROME_ARGS?JSON.parse(process.env.DOCKET_CHROME_ARGS):undefined}
const report={address:config.address,productionUrl:prod,signing:process.env.DOCKET_VISITOR_ONLY==='1'?'Read-only visitor':'Browser Demo accounts',viewports:[],transactions:{},state:{}}
const save=()=>fs.writeFileSync(output,JSON.stringify(report,(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n')
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const walletLabel='Connect Wallet'
async function prepare(page){
  if(process.env.DOCKET_PAGE_RELAY&&prod.startsWith('https://')){
    const origin=new URL(prod).origin
    await page.route(origin+'/**',async route=>{
      const response=await fetch(route.request().url(),{signal:AbortSignal.timeout(60000)})
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers.entries()),body:Buffer.from(await response.arrayBuffer())})
    })
  }
  if(!process.env.DOCKET_RELAY)return
  await page.route('https://studio.genlayer.com/api',async route=>{
    const r=route.request()
    const response=await fetch(r.url(),{method:'POST',headers:{'content-type':'application/json'},body:r.postData(),signal:AbortSignal.timeout(60000)})
    await route.fulfill({status:response.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await response.text()})
  })
}
for(const [width,height] of [[1440,1000],[390,844]]){
  const browser=await chromium.launch(launch)
  try{
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'})
    await prepare(page)
    await page.goto(prod)
    await page.locator('#record .tag').filter({hasText:'ISSUED'}).waitFor({timeout:60000})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    await page.screenshot({path:'evidence/folio-'+width+'.png',animations:'disabled'})
    const folio=page.locator('#folio-object')
    await folio.click()
    assert.equal(await folio.getAttribute('aria-pressed'),'true')
    await page.getByRole('button',{name:walletLabel}).click()
    assert.equal(await page.getByText('Demo / Test Wallet',{exact:true}).count(),0)
    await page.getByRole('button',{name:'Close',exact:true}).click()
    const downloadPromise=page.waitForEvent('download')
    await page.getByRole('button',{name:'Download handoff JSON',exact:true}).click()
    const handoff=JSON.parse(fs.readFileSync(await (await downloadPromise).path()))
    assert.equal(handoff.state,'ISSUED')
    assert.equal(handoff.contract,config.address)
    await page.getByRole('button',{name:'Missing dates',exact:true}).click()
    await page.locator('#record .tag').filter({hasText:'HELD'}).waitFor()
    await page.locator('#record').scrollIntoViewIfNeeded()
    await page.screenshot({path:'evidence/viewport-'+width+'.png',animations:'disabled'})
    report.viewports.push({width,height,readOnly:true,overflow:false,formalWalletEntry:true,downloadedHandoff:true})
    save()
  }finally{await browser.close()}
}
if(process.env.DOCKET_VISITOR_ONLY==='1')process.exit(0)
const browser=await chromium.launch(launch)
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'})
  await prepare(page)
  await page.goto(demo)
  await page.locator('#record .tag').filter({hasText:'ISSUED'}).waitFor({timeout:60000})
  async function walletMenu(){await page.locator('#connect').click()}
  async function walletAction(name){await page.getByRole('button',{name,exact:true}).click()}
  async function currentAddress(){
    await page.locator('#identity').filter({hasText:/0x[0-9a-f]{40}/i}).waitFor()
    return (await page.locator('#identity').innerText()).match(/0x[0-9a-f]{40}/i)[0]
  }
  async function newWallet(){
    await walletMenu()
    await walletAction('Create test wallet')
    const address=await currentAddress()
    await walletMenu()
    await walletAction('Fund active test wallet')
    await page.getByText('Test faucet request completed.',{exact:true}).waitFor({timeout:60000})
    await walletAction('Close')
    for(let i=0;await client.getBalance({address})===0n;i++){assert(i<20);await delay(2000)}
    return address
  }
  report.owner=(await newWallet()).toLowerCase()
  report.reviewer=(await newWallet()).toLowerCase()
  assert.notEqual(report.owner,report.reviewer)
  await walletMenu()
  await walletAction('Test wallet 1')
  async function sign(label,click){
    const previous = await page.locator('#notice a').getAttribute('href',{timeout:1000}).catch(()=>null)
    await click()
    await page.getByRole('button',{name:'Sign and send',exact:true}).click()
    const receipt=page.locator('#notice a')
    await page.waitForFunction(prior=>{
      const next=document.querySelector('#notice a')?.href
      return next && next!==prior
    },previous,{timeout:90000})
    const hash=(await receipt.getAttribute('href')).split('/').at(-1)
    assert.match(hash,/^0x[\da-f]{64}$/)
    report.transactions[label]={hash};save()
    console.log(label,hash)
    await page.getByText('Finalized · Execution succeeded · State read back',{exact:true}).waitFor({timeout:300000})
    const transaction=await client.getTransaction({hash})
    assert.equal(transaction.from_address.toLowerCase(),['inspect','approve'].includes(label)?report.reviewer:report.owner)
    const result=outcome(transaction)
    assert.equal(result.status,'FINALIZED')
    assert.equal(result.execution,'SUCCESS')
    assert.equal(result.consensus,'MAJORITY_AGREE')
    Object.assign(report.transactions[label],result);save()
  }
  await page.getByRole('button',{name:'Prepare a dossier',exact:true}).click()
  const form=page.locator('#create-form')
  const draft='Please provide a machine-readable appendix and accessible consultation materials.'
  await form.getByLabel('Federal Register number').fill('2026-24372')
  await form.getByLabel('Assigned reviewer').fill(report.reviewer)
  await form.getByLabel('Draft text').fill(draft)
  await sign('create',()=>form.getByRole('button',{name:'Sign dossier creation'}).click())
  const id=BigInt(await page.locator('#record-id').inputValue())
  await walletMenu()
  await walletAction('Test wallet 2')
  await sign('inspect',()=>page.getByRole('button',{name:'Verify official window',exact:true}).click())
  await page.getByLabel('Exact draft text').fill(draft)
  await sign('approve',()=>page.getByRole('button',{name:'Approve matching draft',exact:true}).click())
  await walletMenu()
  await walletAction('Test wallet 1')
  await sign('issue',()=>page.getByRole('button',{name:'Issue internal handoff',exact:true}).click())
  report.id=String(id)
  report.state=JSON.parse(await read(config.address,'dossier',[id]))
  assert.equal(report.state.state,'ISSUED')
  assert.equal(report.state.owner,report.owner)
  assert.equal(report.state.reviewer,report.reviewer)
  save()
}finally{await browser.close()}
