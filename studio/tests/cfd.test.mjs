import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {Readable} from 'node:stream'

test('CFD proxy restricts paths and forwards only STL bytes after authentication',async t=>{
 process.env.DATA_DIR=await mkdtemp('/tmp/scadcloud-cfd-')
 t.after(()=>rm(process.env.DATA_DIR,{recursive:true,force:true}))
 process.env.SCAD_PASSWORD='test-pass'
 const {handle}=await import('../server.mjs?cfd')
 const auth='Basic '+Buffer.from('admin:test-pass').toString('base64')
 let path='/cfd/steady/coarse/21000psia'
 const bytes=Buffer.from('test geometry')
 let calls=0
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   calls++
   if(url==='http://cfd:8000/cfd/benchmark'){
     assert.equal(options.body,undefined)
     return Response.json({id:'b'.repeat(32)})
   }
   assert.equal(url,'http://cfd:8000'+path)
   assert.equal(options.headers,undefined)
   assert.deepEqual(Buffer.from(await new Response(options.body).arrayBuffer()),bytes)
   return Response.json({id:'a'.repeat(32)})
 })
 async function post(url,authorization,type='model/stl'){
   const req=Object.assign(Readable.from([bytes]),{url,method:'POST',headers:{authorization,'content-type':type}})
   let status
   await handle(req,{setHeader(){},writeHead(s){status=s},end(){}})
   return status
 }
 assert.equal(await post(path,''),401)
 assert.equal(await post('/cfd/steady/coarse/102000',auth),400)
 assert.equal(await post(path+'/bad',auth),400)
 assert.equal(await post(path,auth,'text/plain'),415)
 assert.equal(await post(path,auth),200)
 assert.equal(await post('/cfd/benchmark',auth),400)
 assert.equal(await post('/cfd/benchmark',auth,'application/json'),200)
 path='/cfd/high/coarse/1000000/600/500/2000/sst'
 assert.equal(await post(path,auth),200)
 assert.equal(await post(path+'/bad',auth),400)
 assert.equal(await post(path.replace('sst','unknown'),auth),400)
 assert.equal(calls,3)
})
