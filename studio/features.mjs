import {open,stat,mkdir,readFile,writeFile,readdir,rm,rename,copyFile} from 'node:fs/promises'
import {randomUUID,createHash,timingSafeEqual} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

export const valid=/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}$/
const digest=value=>createHash('sha256').update(value).digest()
const password=process.env.SCAD_PASSWORD
export const requiresLogin=Boolean(password)
delete process.env.SCAD_PASSWORD
const expected=password&&digest('Basic '+Buffer.from('admin:'+password).toString('base64'))
export function authorized(req){
 return !expected||timingSafeEqual(expected,digest(req.headers.authorization||''))
}
export async function jsonBody(req){
 let size=0
 const parts=[]
 for await(const chunk of req){
   if((size+=chunk.length)>524288)throw new SyntaxError()
   parts.push(chunk)
 }
 return JSON.parse(Buffer.concat(parts))
}
export async function projects(root,req,send){
 const folder=root+'/.projects'
 await mkdir(folder,{recursive:true})
 if(req.method==='POST'&&req.headers['content-type']==='application/json'){
   const name=await jsonBody(req)
   if(typeof name!=='string'||!valid.test(name)||name==='Default')return send(400,'Invalid or reserved project name')
   try{await mkdir(folder+'/'+name)}
   catch(e){if(e.code==='EEXIST')return send(409,'Project exists');throw e}
 }else if(req.method!=='GET')return send(405,'Unsupported method')
 return send(200,JSON.stringify((await readdir(folder)).filter(n=>valid.test(n)).sort()),'application/json')
}
const history=base=>base+'.history'
async function versions(base){
 try{return (await readdir(history(base))).filter(n=>/^\d{13}$/.test(n)).sort().reverse()}
 catch(e){if(e.code==='ENOENT')return [];throw e}
}
export async function backup(base){
 await mkdir(history(base),{recursive:true})
 await copyFile(base+'.scad',history(base)+'/'+Date.now())
 for(const old of (await versions(base)).slice(20))await rm(history(base)+'/'+old)
}
export async function moveHistory(base,next){
 try{
   if(next)await rename(history(base),history(next))
   else await rm(history(base),{recursive:true,force:true})
 }catch(e){if(e.code!=='ENOENT')throw e}
}
export async function getHistory(dir,match,send){
 if(!valid.test(match[1]))return send(400,'Invalid name')
 const base=dir+'/'+match[1]
 if(match[2])return send(200,await readFile(history(base)+'/'+match[2]),'text/plain; charset=utf-8')
 return send(200,JSON.stringify(await versions(base)),'application/json')
}
export async function compile(root,dir,input,output,format,res){
 const start=Date.now()
 const args=format==='png'?['--imgsize=1100,820','--autocenter','--viewall','--colorscheme=Tomorrow Night']:
   format==='preview'?['-D','$preview=true','--export-format','binstl']:
   format==='stl'?['--export-format','binstl']:[]
 try{
   const {stderr}=await promisify(execFile)('openscad',[...args,'-o',output,input],{
     cwd:dir,timeout:300_000,killSignal:'SIGKILL',maxBuffer:1024*1024,
     env:{...process.env,OPENSCADPATH:[dir,root,process.env.OPENSCADPATH].filter(Boolean).join(':')}
   })
   if(/^ERROR:/m.test(stderr))throw Object.assign(Error('OpenSCAD error'),{stderr})
   res.setHeader?.('X-Render-Log',Buffer.from(stderr.slice(0,3000)).toString('base64'))
 }finally{res.setHeader?.('X-Render-Ms',String(Date.now()-start))}
}
const mime={preview:'model/stl',png:'image/png',stl:'model/stl','3mf':'model/3mf',off:'application/octet-stream',svg:'application/octet-stream',dxf:'application/dxf'}
// Open the mesh first so a concurrent save cannot swap it after source validation.
export async function savedMesh(base,code,res){
 if(/\b(?:include|use)\s*<|\b(?:import\w*|surface)\s*\(/.test(code))return
 let file
 try{
   file=await open(base+'.stl','r')
   const mesh=await file.stat()
   const source=await stat(base+'.scad')
   if(!mesh.size||mesh.mtimeMs<source.mtimeMs||await readFile(base+'.scad','utf8')!==code)return
   const bytes=await file.readFile()
   res.setHeader?.('X-STL-Reused','1')
   return bytes
 }catch(e){
   if(e.code!=='ENOENT')throw e
 }finally{await file?.close()}
}
let rendering=false
export async function render(root,dir,format,req,res,send){
 if(req.method!=='POST'||req.headers['content-type']!=='application/json'||!Object.hasOwn(mime,format))return send(400,'Invalid export')
 const code=await jsonBody(req)
 if(typeof code!=='string')return send(400,'Expected source text')
 const design=req.headers['x-design']
 if(format==='stl'&&design&&valid.test(design)){
   const bytes=await savedMesh(dir+'/'+design,code,res)
   if(bytes)return send(200,bytes,mime.stl)
   if(req.headers['x-saved-only']==='1')return send(204,'')
 }
 if(rendering)return send(409,'Renderer busy')
 rendering=true
 const temp=dir+'/.render-'+randomUUID()
 const input=temp+'.scad',output=temp+'.'+(format==='preview'?'stl':format)
 try{
   await writeFile(input,code)
   await compile(root,dir,input,output,format,res)
   return send(200,await readFile(output),mime[format])
 }catch(e){
   return send(422,e.killed?'Render timed out':e.stderr||e.message)
 }finally{
   rendering=false
   await Promise.all([input,output].map(f=>rm(f,{force:true}).catch(console.error)))
 }
}
