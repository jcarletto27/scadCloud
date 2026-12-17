import {stat} from 'node:fs/promises'
import http from 'node:http'
import {readFile,writeFile,rename,rm,mkdir,readdir} from 'node:fs/promises'
import {requiresLogin,valid,authorized,projects,backup,moveHistory,getHistory,compile,render,savedMesh} from './features.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const root=resolve(process.env.DATA_DIR||'data')
const main=import.meta.url===pathToFileURL(process.argv[1]).href
if(main)console.log('Starting scadCloud',process.version,'using',root)
await mkdir(root,{recursive:true})
const assets={
 '/example.scad':'public/example.scad','/example.stl':'public/example.stl',
 '/':'public/index.html','/app.js':'public/app.js','/style.css':'public/style.css',
 '/three.js':'node_modules/three/build/three.module.js',
 '/three.core.js':'node_modules/three/build/three.core.js',
 '/controls.js':'node_modules/three/examples/jsm/controls/OrbitControls.js',
 '/loader.js':'node_modules/three/examples/jsm/loaders/STLLoader.js'
}
let busy=false
export async function handle(req,res){
 const start=Date.now()
 const route=JSON.stringify(req.url.split('?')[0].slice(0,200))
 const send=(status,data,type='text/plain')=>{
   if(status>=400||req.headers['user-agent']!=='studio-healthcheck')
     console.log(req.method,route,status,Date.now()-start+'ms')
   res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
   res.end(data)
 }
 let path=decodeURIComponentSafe(req.url.split('?')[0])
 try{
   if(path==='/health'&&req.method==='GET')return send(200,'OK')
   if(!authorized(req)){
     res.setHeader('WWW-Authenticate','Basic realm="scadCloud"')
     return send(401,'Sign in to scadCloud')
   }
   if(path.startsWith('/cfd/')){
     const benchmark=req.method==='POST' && path==='/cfd/benchmark' && req.headers['content-type']==='application/json'
     const upload=req.method==='POST' && (
       /^\/cfd\/high\/(coarse|medium|fine)\/\d{7,8}\/\d{3,4}\/\d{3,4}\/\d{4,5}\/(sst|laminar)$/.test(path) ||
       /^\/cfd\/(steady|pulse|volume)\/(coarse|medium|fine)\/\d{5}psia$/.test(path))
     const asset=req.method==='GET' && /^\/cfd\/[a-f0-9]{32}(\/(fluid\.stl|result\.json|slice\.vtp|lines\.vtp|case\.zip|frame\d{3}\.(json|vtp)))?$/.test(path)
     const cancel=req.method==='DELETE' && /^\/cfd\/[a-f0-9]{32}$/.test(path)
     if(!benchmark&&!upload&&!asset&&!cancel)return send(400,'Invalid simulation request')
     if(upload && req.headers['content-type']!=='model/stl')return send(415,'Expected model/stl')
     try{
       const response=await fetch('http://cfd:8000'+path,{
         method:req.method,body:upload?req:undefined,duplex:'half',signal:AbortSignal.timeout(60000)
       })
       return send(response.status,Buffer.from(await response.arrayBuffer()),response.headers.get('content-type'))
     }catch{return send(503,'CFD worker unavailable')}
   }
   if(path==='/projects')return await projects(root,req,send)
   let dir=root
   const project=/^\/p\/([^/]+)(\/.*)$/.exec(path)
   if(project){
     if(!valid.test(project[1]))return send(400,'Invalid project')
     dir=root+'/.projects/'+project[1]
     if(!(await stat(dir)).isDirectory())return send(404,'Unknown project')
     path=project[2]
   }
   const history=/^\/history\/([^/]+)(?:\/(\d{13}))?$/.exec(path)
   if(history&&req.method==='GET')return await getHistory(dir,history,send)
   if(path.startsWith('/render/'))return await render(root,dir,path.slice(8),req,res,send)
   if(req.method==='GET' && Object.hasOwn(assets,path))
     return send(200,await readFile(assets[path]),path==='/'?'text/html; charset=utf-8':path.endsWith('.stl')?'model/stl':path.endsWith('.scad')?'text/plain':path.endsWith('.css')?'text/css':'text/javascript')
   if(req.method==='GET' && path==='/library'){
     const entries=[]
     for(const file of (await readdir(dir)).sort()){
       if(!/\.(scad|stl)$/.test(file)||!valid.test(file.slice(0,file.lastIndexOf('.'))))continue
       const info=await stat(dir+'/'+file).catch(e=>{if(e.code!=='ENOENT')throw e})
       if(info?.isFile())entries.push({file,size:info.size,modified:info.mtimeMs})
     }
     return send(200,JSON.stringify(entries),'application/json')
   }
   if(req.method==='GET' && path==='/files'){
     const names=(await readdir(dir)).filter(f=>f.endsWith('.scad')).map(f=>f.slice(0,-5)).filter(n=>valid.test(n))
     return send(200,JSON.stringify(names.sort()),'application/json')
   }
   const match=/^\/files\/(.+)\.(scad|stl)$/.exec(path)
   if(!match||!valid.test(match[1]))return send(404,'File not found')
   const base=dir+'/'+match[1]
   if(req.method==='GET')return send(200,await readFile(base+'.'+match[2]),match[2]==='stl'?'model/stl':'text/plain; charset=utf-8')
   const binary=req.method==='PUT'&&match[2]==='stl'
   if(!['DELETE','PATCH','PUT'].includes(req.method))return send(405,'Unsupported method')
   if(req.headers['content-type']!==(binary?'model/stl':'application/json'))return send(400,'Unexpected content type')
   const chunks=[]
   let size=0
   for await(const chunk of req){
     if((size+=chunk.length)>(binary?32*1024*1024:512*1024))
       return send(413,binary?'STL exceeds 32 MiB':'Request exceeds 512 KiB')
     chunks.push(chunk)
   }
   if(busy)return send(409,'File operation in progress. Try again shortly.')
   busy=true
   try{
     const existing=new Set(await readdir(dir))
     const filename=match[1]+'.'+match[2]
     if(req.method==='DELETE'){
       await rm(dir+'/'+filename)
       if(match[2]==='scad')await moveHistory(base)
       return send(204,'')
     }
     const body=Buffer.concat(chunks)
     const code=binary?null:JSON.parse(body)
     if(req.method==='PATCH'){
       if(typeof code!=='string'||!valid.test(code))return send(400,'Use 1–64 letters, digits, spaces, underscores or hyphens. Start with a letter or digit.')
       if(!existing.has(filename))return send(404,'File not found')
       if(existing.has(code+'.scad')||existing.has(code+'.stl'))return send(409,'Name already in use')
       const next=dir+'/'+code
       const pair=existing.has(match[1]+'.scad')&&existing.has(match[1]+'.stl')
       await rename(base+'.'+match[2],next+'.'+match[2])
       if(pair||match[2]==='scad')await moveHistory(base,next)
       if(pair){
         const other=match[2]==='stl'?'.scad':'.stl'
         try{await rename(base+other,next+other)}
         catch(e){await rename(next+'.'+match[2],base+'.'+match[2]);throw e}
       }
       return send(204,'')
     }
     const source=existing.has(match[1]+'.scad')
     const model=existing.has(match[1]+'.stl')
     if((binary||req.headers['if-none-match']==='*')&&(model||source))
       return send(409,'That name is already in use. Choose another name.')
     if(binary){
       if(!validSTL(body))return send(400,'Expected a binary or ASCII STL with triangles')
       await writeFile(base+'.tmp',body)
       await rename(base+'.tmp',base+'.stl')
       return send(201,'')
     }
     if(model&&!source)return send(409,'A standalone STL uses this name. Save under another name.')
     if(typeof code!=='string')return send(400,'Expected source text')
     if(source&&model){
       const bytes=await savedMesh(base,code,res)
       if(bytes)return send(200,bytes,'model/stl')
     }
     if(source&&await readFile(base+'.scad','utf8')!==code)await backup(base)
     await writeFile(base+'.tmp',code)
     await rm(base+'.stl',{force:true})
     await rename(base+'.tmp',base+'.scad')
     try{
       console.log('Starting OpenSCAD export',route)
       await compile(root,dir,base+'.scad',base+'.part.stl','stl',res)
       await rename(base+'.part.stl',base+'.stl')
     }catch(e){
       console.error('OpenSCAD export failed',route,e.signal||e.code)
       await rm(base+'.part.stl',{force:true})
       return send(422,e.killed?'Render stopped after reaching a resource limit.':e.stderr||'OpenSCAD export failed')
     }
     return send(200,await readFile(base+'.stl'),'model/stl')
   }finally{busy=false}
 }catch(e){
   if(e instanceof SyntaxError)return send(400,'Invalid JSON')
   if(e.code==='ENOENT')return send(404,'File not found')
   console.error(e)
   send(500,'Server error')
 }
}
function validSTL(data){
 if(data.length<84)return false
 const count=data.readUInt32LE(80)
 if(count>0&&84+count*50===data.length){
   for(let i=84;i<data.length;i+=50)
     for(let j=0;j<48;j+=4)if(!Number.isFinite(data.readFloatLE(i+j)))return false
   return true
 }
 const text=data.toString('utf8')
 if(!/^solid\b/.test(text)||!/endsolid\b/.test(text)||text.includes('\0'))return false
 const vertices=text.match(/\bvertex\s+[-+.\deE]+\s+[-+.\deE]+\s+[-+.\deE]+/g)
 return !!vertices&&vertices.length===3*(text.match(/\bendfacet\b/g)||[]).length
}
function decodeURIComponentSafe(url){
 try{return decodeURIComponent(url)}catch{return ''}
}
export function start(server=http.createServer(handle)){
 return server.listen(8080,requiresLogin?'0.0.0.0':'127.0.0.1',()=>{
   console.log('scadCloud listening on container port 8080. Model directory',root)
 })
}
if(main)start()
