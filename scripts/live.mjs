import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createClient} from 'genlayer-js'
import {chain,client,read,wait,outcome,write} from '../src/chain.js'
import {createAccount,fund} from '../src/test-wallet.js'

const source=fs.readFileSync('contracts/docket_loom.py','utf8')
const e={chainId:chain.id,sourceSha256:createHash('sha256').update(source).digest('hex'),transactions:{},state:{}}
const file=process.argv[2]||'evidence/script.json'
if(fs.existsSync(file))throw Error('Evidence already exists; choose another output')
const save=()=>fs.writeFileSync(file,JSON.stringify(e,(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n')
const [owner,reviewer]=[createAccount(),createAccount()]
e.owner=owner.address.toLowerCase()
e.reviewer=reviewer.address.toLowerCase()
const onFinal=[]
async function tx(label,promise,expected='SUCCESS'){
  const hash=await promise
  e.transactions[label]={hash};save();console.log(label,hash)
  onFinal.push(wait(hash).then(r=>{
    Object.assign(e.transactions[label],outcome(r));save()
    return r.statusName==='FINALIZED' && outcome(r).execution===expected
  }).catch(error=>{console.error(error.message);return false}))
  const r=await client.waitForTransactionReceipt({hash,waitUntil:'decided',interval:2200,retries:100,fullTransaction:true})
  assert.equal(outcome(r).execution,expected,JSON.stringify(outcome(r)))
  return r
}
try{
  await Promise.all([fund(owner.address),fund(reviewer.address)])
  for(const a of [owner,reviewer]){
    for(let i=0;await client.getBalance({address:a.address})===0n;i++){
      assert(i<18,'Faucet balance unavailable')
      await new Promise(r=>setTimeout(r,2000))
    }
  }
  const fees=await client.estimateTransactionFees()
  const deployment=await tx('deploy',createClient({chain,account:owner}).deployContract({code:source,args:[],fees}))
  e.address=deployment.data.contract_address;save()
  const data=deployment.data.contract_code
  assert([Buffer.from(data,'base64'),Buffer.from(data),Buffer.from(data.replace(/^0x/,''),'hex')].some(bytes=>bytes.equals(Buffer.from(source))))
  e.deployedSourceMatches=true;save()
  const w=(account,name,...args)=>write(account,undefined,e.address,name,args)
  const digest=createHash('sha256').update('Accessibility and documentation feedback.').digest('hex')
  await tx('create_open',w(owner,'create','2026-24372',e.reviewer,digest))
  await tx('unauthorized',w(owner,'inspect',1n),'ERROR')
  await tx('inspect_open',w(reviewer,'inspect',1n))
  await tx('changed_draft',w(reviewer,'approve',1n,'a'.repeat(64)),'ERROR')
  await tx('approve',w(reviewer,'approve',1n,digest))
  await tx('issue',w(owner,'issue',1n))
  await tx('duplicate',w(owner,'issue',1n),'ERROR')
  await tx('create_held',w(owner,'create','2024-18824',e.reviewer,digest))
  await tx('inspect_held',w(reviewer,'inspect',2n))
  assert((await Promise.all(onFinal)).every(Boolean))
  for(const id of [1n,2n])e.state[id]=JSON.parse(await read(e.address,'dossier',[id]))
  save()
  assert.equal(e.state[1].state,'ISSUED')
  assert.equal(e.state[1].closes,'2027-01-15')
  assert.equal(e.state[2].state,'HELD')
  assert.equal(e.state[2].reason,'MISSING_DATES')
  for(const [label,reason] of [['unauthorized','REVIEWER_AND_PROPOSAL_REQUIRED'],['changed_draft','DRAFT_CHANGED'],['duplicate','OWNER_AND_APPROVAL_REQUIRED']]) assert.equal(e.transactions[label].reason,reason)
  fs.writeFileSync('public/deployment.json',JSON.stringify({address:e.address,hash:e.transactions.deploy.hash,examples:[1,2],receipts:{1:e.transactions.issue.hash,2:e.transactions.inspect_held.hash}},null,2)+'\n')
  console.log('Finalized readback verified',e.address)
}catch(error){console.error(error.message);await Promise.allSettled(onFinal);process.exitCode=1}
