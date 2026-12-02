import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {client,read,outcome} from '../src/chain.js'
const e=JSON.parse(fs.readFileSync('evidence/script.json'))
const config=JSON.parse(fs.readFileSync('public/deployment.json'))
assert.equal(config.address,e.address)
const source=fs.readFileSync('contracts/docket_loom.py')
assert.equal(createHash('sha256').update(source).digest('hex'),e.sourceSha256)
const deploy=await client.getTransaction({hash:config.hash})
const data=deploy.data.contract_code
assert([Buffer.from(data,'base64'),Buffer.from(data),Buffer.from(data.replace(/^0x/,''),'hex')].some(b=>b.equals(source)))
for(const filename of ['evidence/script.json','evidence/browser.json']){
  if(!fs.existsSync(filename))continue
  const record=JSON.parse(fs.readFileSync(filename))
  assert.equal(record.address,config.address)
  for(const [name,{hash,status,execution,consensus}] of Object.entries(record.transactions)){
    assert.equal(status,'FINALIZED')
    const live=outcome(await client.getTransaction({hash}))
    assert.deepEqual([live.status,live.execution,live.consensus],[status,execution,consensus])
    console.log(filename,name,status,execution,consensus,hash)
  }
  if(record.id)assert.deepEqual(JSON.parse(await read(e.address,'dossier',[BigInt(record.id)])),record.state)
}
for (const [id,state] of Object.entries(e.state)) {
  assert.deepEqual(JSON.parse(await read(e.address,'dossier',[BigInt(id)])),state)
}
console.log('Deployment bytes, finalized receipts and latest-final dossiers verified.')
