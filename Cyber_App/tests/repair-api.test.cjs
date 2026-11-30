const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),path=require('node:path')
const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/service/repairApi.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
function setup({status=200,result={id:'r'},owner='u',url='https://backend.example.test'}={}){
 const out={},calls=[]
 vm.runInNewContext(code,{exports:out,URL,AbortController,setTimeout,clearTimeout,__DEV__:false,process:{env:{EXPO_PUBLIC_API_URL:url}},
 require:()=>({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:'synthetic'}}})}}}),
 fetch:async(url,options)=>{calls.push({url,...options});return {ok:status===200,status,json:async()=>result}}
 });return {out,calls}
}
test('repair submit uses authenticated POST and exact confirmed request id',async()=>{
 const x=setup();assert.equal(await x.out.submitRepair('u',{request_id:'r'}),'r')
 assert.equal(x.calls[0].method,'POST');assert.equal(x.calls[0].redirect,'error')
 assert.ok(!x.calls[0].url.includes('synthetic'))
})
test('session mismatch and unsafe configuration cannot send a request',async()=>{
 for(const config of [{owner:'other'},{url:''},{url:'http://untrusted.test'},{url:'https://user:password@backend.test'}]){
  const x=setup(config);await assert.rejects(x.out.submitRepair('u',{request_id:'r'}));assert.equal(x.calls.length,0)
 }
})
test('request failures never retry automatically or claim saved',async()=>{
 for(const status of [401,403,404,409,422,503]){const x=setup({status});await assert.rejects(x.out.submitRepair('u',{request_id:'r'}));assert.equal(x.calls.length,1)}
 const x=setup({result:{id:'other'}});await assert.rejects(x.out.submitRepair('u',{request_id:'r'}))
})
test('cancel requires server-confirmed cancelled status',async()=>{
 await assert.rejects(setup().out.cancelRepair('u','r','Reason'))
 const x=setup({result:{id:'r',status:'cancelled'}});await x.out.cancelRepair('u','r','Reason')
 assert.ok(x.calls[0].url.endsWith('/repairs/r/cancel'))
})
test('detail response cannot display another repair or missing payment metadata',async()=>{
 await assert.rejects(setup({result:{repair:{id:'other'}}}).out.getRepair('u','r'))
 await assert.rejects(setup({result:{repair:{id:'r',status:'pending'}}}).out.getRepair('u','r'))
})
