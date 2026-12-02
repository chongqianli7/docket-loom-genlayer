import {chain,client,read,wait,outcome,success,write,explorer} from './chain.js'
import {renderScene} from './scene.js'
import './style.css'

const $=id=>document.getElementById(id)
const el=(tag,text='',className)=>Object.assign(document.createElement(tag),{textContent:text,className:className??''})
const link=(label,href)=>Object.assign(el('a',label),{href,target:'_blank',rel:'noopener'})
const button=(label,action)=>Object.assign(el('button',label),{type:'button',onclick:action})
let demo,config,wallet,record,id,busy=false,revision=0
const providers=new Map()
const receipts=new Map()
const reason={
  OPEN_WINDOW:'The official comment window is currently open; the internal cutoff has not passed.',
  MISSING_DATES:'The official record has no complete comment window. This dossier cannot be signed off.',
  NOT_FOUND:'The Federal Register could not find this document.',
  NOT_PUBLISHED:'The notice is not yet published.',
  INTERNAL_CUTOFF_PASSED:'The team’s conservative UTC cutoff has passed.',
  WINDOW_CHANGED:'The official dates changed since the original check. Start a new dossier.',
  DRAFT_CHANGED:'The reviewed text differs from the sealed draft. Check the exact text and retry.',
  REVIEWER_AND_PROPOSAL_REQUIRED:'Only the assigned reviewer may inspect a proposed dossier.',
  REVIEWER_AND_READY_REQUIRED:'Only the assigned reviewer may approve a ready dossier.',
  OWNER_AND_APPROVAL_REQUIRED:'Only the owner may issue an approved dossier.',
  REGISTER_UNAVAILABLE:'Federal Register is temporarily unavailable. Recheck before retrying.'
}
const same=(a,b)=>Boolean(a&&b&&a.toLowerCase()===b.toLowerCase())
const address=()=>wallet?.address
const call=(method,args=[])=>read(config.address,method,args)
const display=(message,hash)=>{
  $('notice').replaceChildren(el('span',message))
  if(hash)$('notice').append(' · ',link('Explorer receipt ↗',explorer+hash))
}
const safe=async f=>{try{await f()}catch(e){display(e.shortMessage??e.message)}}
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,'0')).join('')
}
function render(){
  renderScene(record)
  const article=$('record')
  article.replaceChildren()
  if(!record){article.append(el('p','Choose a published dossier or prepare a new one.'));return}
  const isOwner=same(record.owner,address()), isReviewer=same(record.reviewer,address())
  const roles=el('div','','record-head')
  roles.append(el('h3','Dossier '+id+' · '+record.number),el('span',record.state,'tag'+(record.state==='HELD'?' held':'')))
  article.append(roles)
  const stages=['PROPOSED','READY','APPROVED','ISSUED']
  const stage=el('div','','trail')
  for(const [index,phase] of stages.entries())stage.append(el('span',phase,index<=stages.indexOf(record.state)?'hit':''))
  article.append(stage)
  const fields=el('div','','fields')
  for(const [label,value] of [['Organizer',record.owner],['Assigned reviewer',record.reviewer],['Published',record.published||'Unverified'],['Published close date',record.closes||'Unavailable'],['Draft SHA-256',record.digest],['Internal handoff',record.issued_day||'Pending']]){
    const box=el('div');box.append(el('small',label),el('strong',value));fields.append(box)
  }
  article.append(fields,el('p',reason[record.reason]??'Only the assigned reviewer can verify the official dates.'))
  const links=el('div','','proof-links')
  links.append(link('Official document ↗','https://www.federalregister.gov/d/'+record.number))
  const hash=receipts.get(String(id))??config.receipts?.[String(id)]
  if(hash)links.append(link('Decision receipt ↗',explorer+hash))
  article.append(links)
  const action=(title,handler)=>{
    const control=button(title,handler)
    control.className='primary'
    control.disabled=busy||wallet.network!==chain.id
    article.append(control)
  }
  if(isReviewer&&record.state==='PROPOSED')action('Verify official window',()=>transact('inspect',[id],'Verify Federal Register dates'))
  else if(isReviewer&&record.state==='READY'){
    const label=el('label','Exact draft text')
    const input=el('textarea');input.rows=3;input.maxLength=16000
    label.append(input);article.append(label)
    action('Approve matching draft',()=>safe(async()=>{
      if(!input.value.trim())throw Error('Enter the draft text before signing.')
      const hashed=await digest(input.value)
      await transact('approve',[id,hashed],'Approve the draft SHA-256 '+hashed)
    }))
  }else if(isOwner&&record.state==='APPROVED')action('Issue internal handoff',()=>transact('issue',[id],'Recheck the window and issue handoff'))
  else if(record.state==='ISSUED')article.append(button('Download handoff JSON',()=>{
    const data={contract:config.address,dossier:String(id),receipt:hash??null,...record}
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
    Object.assign(el('a'),{href:url,download:'docket-'+id+'.json'}).click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }))
}
async function inspect(next){
  if(!config?.address)throw Error('Deployment is not configured.')
  const turn=++revision
  const raw=await call('dossier',[next])
  if(turn!==revision)return
  if(!raw)throw Error('Dossier not found in finalized state.')
  id=next;record=JSON.parse(raw);$('record-id').value=String(id)
  render()
  if(wallet)void safe(updateIdentity)
}
function walletDialog(){
  const area=$('providers'),actions=$('wallet-actions')
  area.replaceChildren()
  actions.replaceChildren()
  for(const {info,provider} of providers.values())area.append(button(info.name,()=>safe(async()=>{
    const [account]=await provider.request({method:'eth_requestAccounts'})
    if(!account)throw Error('The wallet did not return an account.')
    await choose({mode:info.name,address:account,provider})
    $('wallet').close()
  })))
  if(!providers.size)area.append(el('p','Connect a MetaMask, OKX Wallet or other compatible wallet extension.'))
  if(wallet?.provider&&wallet.network!==chain.id)actions.append(button('Switch to Stable Studionet',()=>safe(switchNetwork)))
  if(wallet)actions.append(button('Disconnect',()=>safe(async()=>{await choose(null);$('wallet').close()})))
  demo?.renderWalletControls({actions, wallet, choose, updateIdentity, walletDialog, display, safe, button, el, close:()=>$('wallet').close()})
}
async function switchNetwork(){
  const provider=wallet.provider
  const chainId='0xf22f'
  try{await provider.request({method:'wallet_switchEthereumChain',params:[{chainId}]})}
  catch(error){
    if(error.code!==4902)throw error
    await provider.request({method:'wallet_addEthereumChain',params:[{chainId,chainName:'GenLayer Stable Studionet',
      nativeCurrency:{name:'GEN',symbol:'GEN',decimals:18},rpcUrls:chain.rpcUrls.default.http}]})
  }
  await updateIdentity();walletDialog()
}
async function updateIdentity(){
  const selected=wallet
  if(!selected){$('identity').textContent='Read-only visitor';render();return}
  selected.network=selected.provider?Number(await selected.provider.request({method:'eth_chainId'})):chain.id
  if(wallet!==selected)return
  const role=same(selected.address,record?.owner)?'Organizer':same(selected.address,record?.reviewer)?'Reviewer':'Connected visitor'
  const base=selected.mode+' · '+selected.address+' · '+role+' · Chain '+selected.network
  $('identity').textContent=base+(selected.network!==chain.id?' · Switch network':'')
  render()
  try{
    const balance=await client.getBalance({address:selected.address})
    if(wallet===selected)$('identity').textContent+=' · '+(Number(balance)/1e18).toPrecision(4)+' test GEN'
  }catch{if(wallet===selected)$('identity').textContent+=' · Balance unavailable'}
}
function accountChanged(accounts){safe(()=>choose(accounts[0]?{...wallet,address:accounts[0]}:null))}
function networkChanged(){safe(updateIdentity)}
async function choose(next){
  wallet?.provider?.removeListener?.('accountsChanged',accountChanged)
  wallet?.provider?.removeListener?.('chainChanged',networkChanged)
  wallet=next
  wallet?.provider?.on?.('accountsChanged',accountChanged)
  wallet?.provider?.on?.('chainChanged',networkChanged)
  $('connect').textContent=wallet?'Wallet connected':'Connect Wallet'
  await updateIdentity()
}
window.addEventListener('eip6963:announceProvider',({detail})=>{
  providers.set(detail.info.rdns,detail)
  if($('wallet').open)walletDialog()
})
window.dispatchEvent(new Event('eip6963:requestProvider'))
for(const [name,provider] of [['OKX Wallet',window.okxwallet],['MetaMask',window.ethereum?.isMetaMask?window.ethereum:null],['Browser wallet',window.ethereum?.isMetaMask?null:window.ethereum]]){
  if(provider&&![...providers.values()].some(entry=>entry.provider===provider))providers.set(name,{info:{name},provider})
}
$('connect').onclick=()=>{walletDialog();$('wallet').showModal()}
async function transact(method,args,title,redirect){
  if(busy)return
  if(!wallet){display('Connect a wallet before signing.');$('connect').click();return}
  if(wallet.network!==chain.id){display('Switch the selected wallet to Stable Studionet (61999).');return}
  if(!config?.address){display('Deployment is not configured.');return}
  busy=true
  const signer=wallet
  const prompt=$('confirm')
  let hash
  try{
    $('intent').textContent=title+'\n'+signer.address+'\nStable Studionet (61999)'
    prompt.returnValue=''
    prompt.showModal()
    await new Promise(resolve=>prompt.addEventListener('close',resolve,{once:true}))
    if(prompt.returnValue!=='sign'){display('Signature canceled.');return}
    if(signer!==wallet)throw Error('Wallet changed. Review the action again.')
    display('Waiting for signature…')
    hash=await write(signer.account??signer.address,signer.provider,config.address,method,args)
    display('Submitted · Waiting for consensus and finality',hash)
    const result=outcome(await wait(hash))
    if(!success(result)){
      display('Finalized rejection · '+(reason[result.reason]??result.reason??'Inspect the receipt.'),hash)
      return
    }
    try{
      if(method!=='create'){receipts.set(String(args[0]),hash);await inspect(args[0])}
      if(redirect)await redirect(hash)
      display('Finalized · Execution succeeded · State read back',hash)
    }catch{display('Execution succeeded. Read the record again before retrying.',hash)}
  }catch(error){
    display(hash?'Transaction submitted. Check its receipt before retrying.':error.code===4001?'Signature rejected.':error.shortMessage??error.message,hash)
  }finally{busy=false;render()}
}
$('lookup').onsubmit=event=>{event.preventDefault();safe(()=>inspect(BigInt($('record-id').value)))}
$('open-controls').onclick=()=>{
  const controls=$('controls');controls.hidden=!controls.hidden
  if(!controls.hidden)controls.scrollIntoView({block:'nearest'})
}
$('create-form').onsubmit=event=>{
  event.preventDefault()
  const data=new FormData(event.currentTarget)
  safe(async()=>{
    if(!data.get('draft').trim())throw Error('Enter nonempty draft text.')
    const fingerprint=await digest(data.get('draft')), owner=address()
    await transact('create',[data.get('number'),data.get('reviewer'),fingerprint],
      'Seal draft digest '+fingerprint,async hash=>{
        const total=BigInt(await call('count'))
        for(let current=total;current>0n&&current>total-8n;current--){
          const value=JSON.parse(await call('dossier',[current]))
          if(same(value.owner,owner)&&value.digest===fingerprint&&value.number===data.get('number')){
            receipts.set(String(current),hash)
            await inspect(current);$('controls').hidden=true;return
          }
        }
        throw Error('Open the finalized dossier using its ID.')
      })
  })
}
safe(async()=>{
  if(import.meta.env.MODE==='demo')demo=await import('./test-wallet.js')
  const response=await fetch(new URL('deployment.json',document.baseURI))
  config=await response.json()
  if(!config.address){render();return}
  $('contract').href='https://explorer-studio.genlayer.com/address/'+config.address
  for(const [index,example] of config.examples.entries())$('examples').append(button(index===0?'Issued handoff':'Missing dates',()=>safe(()=>inspect(BigInt(example)))))
  const initial=new URLSearchParams(location.search).get('dossier')??config.examples[0]
  if(initial)await inspect(BigInt(initial))
})
