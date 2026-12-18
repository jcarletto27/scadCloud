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
export async function compile(root,dir,input,output,format,res,timeout=300_000){
 const start=Date.now()
 const args=format==='png'?['--imgsize=1100,820','--autocenter','--viewall','--colorscheme=Tomorrow Night']:
   format==='csg'||format==='preview-csg'?['-D','$preview='+String(format==='preview-csg')]:
   format==='preview'?['-D','$preview=true','--export-format','binstl']:
   format==='stl'?['--export-format','binstl']:[]
 try{
   const {stderr}=await promisify(execFile)('openscad',[...args,'-o',output,input],{
     cwd:dir,timeout,killSignal:'SIGKILL',maxBuffer:1024*1024,
     env:{...process.env,OPENSCADPATH:[dir,root,process.env.OPENSCADPATH].filter(Boolean).join(':')}
   })
   if(/^ERROR:/m.test(stderr))throw Object.assign(Error('OpenSCAD error'),{stderr})
   res.setHeader?.('X-Render-Log',Buffer.from(stderr.slice(0,3000)).toString('base64'))
 }finally{res.setHeader?.('X-Render-Ms',String(Date.now()-start))}
}
const mime={
 colors:'application/octet-stream',preview:'model/stl',png:'image/png',stl:'model/stl','3mf':'model/3mf',off:'application/octet-stream',svg:'application/octet-stream',dxf:'application/dxf'}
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
 const input=temp+'.scad',output=temp+'.'+(format==='colors'?'csg':format==='preview'?'stl':format)
 try{
   await writeFile(input,code)
   if(format==='colors'){
     const data=await colorModel(root,dir,input,output,req.headers['x-preview']==='1')
     return data?send(200,data,mime.colors):send(204,'')
   }
   await compile(root,dir,input,output,format,res)
   return send(200,await readFile(output),mime[format])
 }catch(e){
   return send(422,e.killed?'Render timed out':e.stderr||e.message)
 }finally{
   rendering=false
   await Promise.all([input,output].map(f=>rm(f,{force:true}).catch(console.error)))
 }
}

// Split only operations that distribute over a union. Keep cutters attached
// to every positive part so a hole through several colors stays open.
function colorGroups(csg){
 const roots=[],stack=[roots]
 for(const raw of csg.split('\n')){
   const line=raw.trim()
   if(!line)continue
   if(line==='}'){stack.pop();continue}
   const node={line,children:[]}
   stack.at(-1).push(node)
   if(line.endsWith('{'))stack.push(node.children)
   else if(!line.endsWith(';'))return
   if(stack.length>128)return
 }
 if(stack.length!==1)return
 const groups=new Map()
 let size=0
 function source(node){
   return node.children.length||node.line.endsWith('{')?
     node.line+node.children.map(source).join('\n')+'}':node.line
 }
 function visit(node,before='',after=''){
   const {line,children}=node
   if(/^(group|union|multmatrix)\(/.test(line)&&children.length){
     for(const child of children)visit(child,before+line,'}'+after)
     return
   }
   if(line==='difference() {'&&children.length){
     visit(children[0],before+'difference(){union(){','}'+children.slice(1).map(source).join('\n')+'}'+after)
     return
   }
   const color=/^color\(\[([^\]]+)\]/.exec(line)
   const rgb=color?color[1].split(',').slice(0,3).map(Number):null
   if(rgb&&!rgb.every(Number.isFinite))throw Error('Invalid color')
   const key=rgb?rgb.map(x=>Math.round(Math.max(0,Math.min(1,x))*255)).join(','):''
   const part=before+source(node)+after
   size+=part.length
   if(size>4*1024*1024)throw Error('Color model too large')
   if(!groups.has(key))groups.set(key,[])
   groups.get(key).push(part)
 }
 roots.forEach(node=>visit(node))
 if(groups.size<=16&&[...groups.keys()].some(Boolean))return groups
}

async function colorModel(root,dir,input,output,preview){
 const part=output+'.scad',mesh=output+'.stl'
 try{
   const deadline=Date.now()+30_000
   await compile(root,dir,input,output,preview?'preview-csg':'csg',{},30_000)
   if((await stat(output)).size>4*1024*1024)return
   const groups=colorGroups(await readFile(output,'utf8'))
   if(!groups)return
   const chunks=[]
   let total=0
   for(const [key,parts] of groups){
     // Each record has RGB, a default-color flag and a little-endian byte
     // count. A single color can reuse the original STL without re-rendering.
     const header=Buffer.alloc(8)
     if(key)header.set(key.split(',').map(Number))
     else header[3]=1
     chunks.push(header)
     if(groups.size===1)break
     await writeFile(part,parts.join('\n'))
     const remaining=deadline-Date.now()
     if(remaining<=0)return
     await compile(root,dir,part,mesh,'stl',{},remaining)
     const {size}=await stat(mesh)
     total+=size
     if(total>32*1024*1024)return
     header.writeUInt32LE(size,4)
     chunks.push(await readFile(mesh))
   }
   return Buffer.concat(chunks)
 }finally{await Promise.all([part,mesh].map(f=>rm(f,{force:true})))}
}
