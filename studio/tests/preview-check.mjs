import assert from 'node:assert/strict'
import {mkdtemp,rm,readdir} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {render} from '../features.mjs'

const dir=await mkdtemp('/tmp/scad-preview-')
try{
 const source='echo($preview); difference(){cube(20); sphere(15);}'
 const req=Readable.from([Buffer.from(JSON.stringify(source))])
 req.method='POST'
 req.headers={'content-type':'application/json'}
 const headers={}
 const result=await render(dir,dir,'png',req,{setHeader(k,v){headers[k]=v}},
   (status,data,type)=>({status,data,type}))
 assert.equal(result.status,200,result.status===200?'':String(result.data))
 assert.equal(result.type,'image/png')
 assert.equal(result.data.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.match(Buffer.from(headers['X-Render-Log'],'base64').toString(),/ECHO: true/)
 assert.deepEqual(await readdir(dir),[])
 console.log('OpenSCAD PNG preview passed')
}finally{await rm(dir,{recursive:true,force:true})}

const meshDir=await mkdtemp('/tmp/scad-mesh-')
try{
 for(const format of ['preview','stl']){
   const req=Readable.from([Buffer.from(JSON.stringify('echo($preview); cube(10);'))])
   req.method='POST'
   req.headers={'content-type':'application/json'}
   const headers={}
   const result=await render(meshDir,meshDir,format,req,{setHeader(k,v){headers[k]=v}},
     (status,data,type)=>({status,data,type}))
   assert.equal(result.status,200)
   assert.equal(result.type,'model/stl')
   assert.equal(result.data.readUInt32LE(80),12)
   assert.ok(Buffer.from(headers['X-Render-Log'],'base64').toString().includes('ECHO: '+(format==='preview')))
 }
 assert.deepEqual(await readdir(meshDir),[])
 console.log('Interactive preview and full STL passed')
}finally{await rm(meshDir,{recursive:true,force:true})}
