const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),path=require('node:path')
const out={}
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/service/repairPresentation.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:out})
test('missing price never formats as a free service',()=>{assert.equal(out.paymentAmount(null,null),'Not available yet');assert.equal(out.paymentAmount('0.00','MYR').replace(/\u00a0/g,' '),'MYR 0.00')})
test('payment failed/cancelled stay pending and unknown states do not claim payment',()=>{
 for(const state of ['failed','cancelled'])assert.match(out.paymentLabel(state),/Pending payment/)
 assert.equal(out.paymentLabel('successful'),'Payment successful')
 assert.equal(out.paymentLabel('unavailable'),'Payment not available yet')
 assert.equal(out.paymentLabel('unexpected'),'Payment status unavailable')
})
test('repair cancellation is distinct from payment cancellation',()=>{
 assert.equal(out.repairLabel('cancelled'),'Request cancelled')
 assert.equal(out.repairLabel('pending'),'Request submitted')
})
test('form validation matches RPC limits and rejects phone without digits',()=>{
 const valid={applianceId:'a',title:'Issue',description:'Details',addressId:'b',country:'Malaysia',postcode:'12345',contactName:'Member',contactPhone:'0123456789'}
 assert.equal(out.validateRepair(valid),'')
 for(const patch of [{title:' '},{description:'x'.repeat(5001)},{contactPhone:'-------'},{postcode:'123'}])assert.ok(out.validateRepair({...valid,...patch}))
})
