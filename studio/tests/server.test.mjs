import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {STLLoader} from 'three/addons/loaders/STLLoader.js'
import {Vector3} from 'three'

test('save, render, reopen and invalidate an old export',async t=>{
 process.env.DATA_DIR=await mkdtemp('/tmp/studio-')
 t.after(()=>rm(process.env.DATA_DIR,{recursive:true,force:true}))
 const {handle}=await import('../server.mjs')
 async function call(url,source){
   const req=Readable.from(source?[Buffer.from(JSON.stringify(source))]:[])
   Object.assign(req,{url,method:source?'PUT':'GET',headers:{'content-type':'application/json'}})
   const out={}
   await handle(req,{writeHead(status){out.status=status},end(body){out.body=body}})
   return out
 }
 for(const url of ['/','/app.js','/style.css','/example.scad','/three.js','/three.core.js','/controls.js','/loader.js'])
   assert.equal((await call(url)).status,200,url)
 const base='/files/My%20part'
 const source='cube([4,5,6]);'
 const saved=await call(base+'.scad',source)
 assert.equal(saved.status,200,String(saved.body).slice(0,100))
 const g=new STLLoader().parse(new Uint8Array(saved.body).buffer)
 g.computeBoundingBox()
 assert.deepEqual(g.boundingBox.getSize(new Vector3()).toArray(),[4,5,6])
 assert.deepEqual((await call(base+'.stl')).body,saved.body)
 assert.deepEqual(JSON.parse((await call('/files')).body),['My part'])
 assert.equal(String((await call(base+'.scad')).body),source)
 assert.equal((await call(base+'.scad','cube(')).status,422)
 assert.equal(String((await call(base+'.scad')).body),'cube(')
 assert.equal((await call(base+'.stl')).status,404)
 assert.equal((await call('/files/..%2Fbad.scad',source)).status,404)
})

test('manage SCAD pairs, standalone meshes and conflicting names',async t=>{
 const dir=process.env.DATA_DIR=await mkdtemp('/tmp/scadcloud-library-')
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const {handle}=await import('../server.mjs?library')
 async function call(method,file='',data,expected=200){
   const binary=Buffer.isBuffer(data)
   const req=Readable.from(data===undefined?[]:[binary?data:Buffer.from(JSON.stringify(data))])
   Object.assign(req,{url:file?'/files/'+file:'/library',method,headers:{'content-type':binary?'model/stl':'application/json'}})
   let status,body
   await handle(req,{writeHead(s){status=s},end(value){body=value}})
   assert.equal(status,expected,String(body).slice(0,120))
   return body
 }
 const mesh=await call('PUT','part.scad','cube(4);')
 await call('PUT','bad.stl',Buffer.alloc(100),400)
 await call('PUT','original.stl',mesh,201)
 await call('PUT','original.stl',mesh,409)
 await call('PUT','original.scad','cube(5);',409)
 await call('PATCH','part.scad','../escape',400)
 await call('PATCH','part.scad','original',409)
 await call('PATCH','part.stl','new',204)
 assert.deepEqual(JSON.parse(await call('GET')).map(x=>x.file),['new.scad','new.stl','original.stl'])
 await call('DELETE','new.stl',undefined,204)
 assert.equal(String(await call('GET','new.scad')),'cube(4);')
 await call('DELETE','new.scad',undefined,204)
 await call('PATCH','original.stl','mesh',204)
 assert.deepEqual(await call('GET','mesh.stl'),mesh)
 await call('PUT','copy.scad','import("mesh.stl");')
 await call('DELETE','copy.scad',undefined,204)
 await call('GET','copy.stl')
})

test('project isolation, history and temporary renders',async t=>{
 const dir=process.env.DATA_DIR=await mkdtemp('/tmp/scadcloud-projects-')
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const {handle}=await import('../server.mjs?projects')
 async function call(method,url,data,expected=200,extra={}){
   const req=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))])
   Object.assign(req,{url,method,headers:{'content-type':'application/json',...extra}})
   let status,body
   const headers={}
   await handle(req,{setHeader(k,v){headers[k]=v},writeHead(s){status=s},end(b){body=b}})
   assert.equal(status,expected,String(body).slice(0,400))
   return {body,headers}
 }
 await call('POST','/projects','..',400)
 await call('POST','/projects','Parts')
 await call('POST','/projects','Parts',409)
 await call('GET','/p/../files',undefined,400)
 const path='/p/Parts/files/hub.scad'
 await call('PUT',path,'cube(3);')
 await call('PUT',path,'cube(4);')
 assert.deepEqual(JSON.parse((await call('GET','/files')).body),[])
 const history='/p/Parts/history/hub'
 const stamps=JSON.parse((await call('GET',history)).body)
 assert.equal(stamps.length,1)
 assert.equal(String((await call('GET',history+'/'+stamps[0])).body),'cube(3);')
 const before=await call('GET','/p/Parts/files/hub.stl')
 const renderPath='/p/Parts/render/stl'
 const design={'x-design':'hub'}
 const only={...design,'x-saved-only':'1'}
 for(const result of [await call('POST',renderPath,'cube(4);',200,only),await call('PUT',path,'cube(4);')]){
   assert.equal(result.headers['X-STL-Reused'],'1')
   assert.equal(result.headers['X-Render-Ms'],undefined)
   assert.deepEqual(result.body,before.body)
 }
 assert.deepEqual(JSON.parse((await call('GET',history)).body),stamps)
 await call('POST',renderPath,'cube(5);',204,only)
 await call('POST','/render/stl','cube(4);',204,only)
 const changed=await call('POST',renderPath,'cube(5);',200,design)
 assert.notDeepEqual(changed.body,before.body)
 assert.equal(changed.headers['X-STL-Reused'],undefined)
 for(const fmt of ['stl','3mf','off','svg','dxf']){
   const {body,headers}=await call('POST','/p/Parts/render/'+fmt,'echo("check");'+(['svg','dxf'].includes(fmt)?'square(3);':'cube(9);'))
   assert.ok(body.length>30)
   assert.match(Buffer.from(headers['X-Render-Log'],'base64').toString(),/check/)
   assert.ok(Number(headers['X-Render-Ms'])>=0)
 }
 const colors='/p/Parts/render/colors'
 await call('POST',colors,'cube(5);',204)
 const single=await call('POST',colors,'color($preview?"red":"blue") cube(5);',200,{'x-preview':'1'})
 assert.deepEqual([...single.body],[255,0,0,0,0,0,0,0])
 const assembly=await call('POST',colors,`difference(){
   union(){
     for(i=[0:1]) translate([0,0,i*5]) color(i?"blue":"red") cube(5);
   }
   translate([1,1,-1]) cube([2,2,12]);
 }`)
 let offset=0
 for(const [z,rgb] of [[0,[255,0,0]],[5,[0,0,255]]]){
   assert.deepEqual([...assembly.body.subarray(offset,offset+3)],rgb)
   const length=assembly.body.readUInt32LE(offset+4)
   offset+=8
   const part=new STLLoader().parse(Uint8Array.from(assembly.body.subarray(offset,offset+length)).buffer)
   part.computeBoundingBox()
   assert.equal(part.boundingBox.min.z,z)
   assert.equal(part.boundingBox.max.z,z+5)
   assert.ok(part.attributes.position.count>36,'through hole retained')
   offset+=length
 }
 assert.equal(offset,assembly.body.length)
 await call('POST','/render/unknown','cube(1);',400)
 await call('POST','/render/stl','cube(',422)
 assert.deepEqual((await call('GET','/p/Parts/files/hub.stl')).body,before.body)
 assert.equal(String((await call('GET',path)).body),'cube(4);')
 await call('DELETE','/p/Parts/files/hub.stl',undefined,204)
 await call('POST',renderPath,'cube(4);',204,only)
 const rebuilt=await call('PUT',path,'cube(4);')
 assert.ok(rebuilt.headers['X-Render-Ms'])
 const imported='import("hub.stl");'
 await call('PUT','/p/Parts/files/copy.scad',imported)
 await call('POST',renderPath,imported,204,{...only,'x-design':'copy'})
 await call('DELETE','/p/Parts/files/copy.scad',undefined,204)
 await call('PATCH',path,'wheel',204)
 assert.deepEqual(JSON.parse((await call('GET','/p/Parts/history/wheel')).body),stamps)
 await call('DELETE','/p/Parts/files/wheel.scad',undefined,204)
 assert.deepEqual(JSON.parse((await call('GET','/p/Parts/history/wheel')).body),[])
})
test('shared login rejects bad credentials',async()=>{
 process.env.SCAD_PASSWORD='test-only'
 const {authorized}=await import('../features.mjs?auth')
 assert.equal(authorized({headers:{}}),false)
 assert.equal(authorized({headers:{authorization:'Basic bad'}}),false)
 assert.equal(authorized({headers:{authorization:'Basic '+Buffer.from('admin:test-only').toString('base64')}}),true)
 assert.equal(process.env.SCAD_PASSWORD,undefined)
})

test('server logs the model root after listening',async t=>{
 const dir=process.env.DATA_DIR=await mkdtemp('/tmp/scadcloud-start-')
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const {start}=await import('../server.mjs?startup')
 const log=t.mock.method(console,'log',()=>{})
 start({listen(port,host,ready){
   assert.equal(port,8080)
   ready()
 }})
 assert.equal(log.mock.calls[0].arguments.at(-1),dir)
})
