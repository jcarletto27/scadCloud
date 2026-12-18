const activity=new WeakMap()
const $=id=>document.getElementById(id)
const icons={
 folder:'M2 6V4H9L12 7H22V20H2ZM2 10H22',
 plus:'M5 12H19M12 5V19',minus:'M5 12H19',
 download:'M12 3V15M7 10L12 15 17 10M4 15V20H20V15',
 save:'M4 3H16L21 8V21H4ZM8 3V9H16V3M8 21V14H17V21',
 code:'M7 6L1 12 7 18M17 6L23 12 17 18M14 4L10 20',
 cube:'M12 2L22 7.5V17L12 22 2 17V7.5ZM2 7.5L12 13 22 7.5M12 13V22',
 grid:'M3 3H21V21H3ZM9 3V21M15 3V21M3 9H21M3 15H21',
 wire:'M12 2L22 8 19 20H5L2 8ZM2 8H22L12 17ZM5 20L12 2 19 20Z',
 fit:'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15'
}
for(const el of document.querySelectorAll('[data-icon]')){
 el.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[el.dataset.icon]+'"/></svg>')
}
const code=$('code'), name=$('name'), files=$('files'), link=$('download')
const view=$('view'), notice=$('notice')
let project='',timer,revision=0,liveURL,manual=false,point,marker
const prefix=()=>project?'/p/'+encodeURIComponent(project):''
const draftKey=()=>'scadCloud:draft:'+project
const sessionFlows=new Map()
let flowObject,flowData
let dirty=false,current='',url,mesh,renderer,controls
let T,STLLoader,scene,camera,material,grid,viewer
let wire=false,cut=false
const draw=()=>renderer?.render(scene,camera)
function loadViewer(){
 if(!viewer)viewer=initViewer().catch(error=>{viewer=null;throw error})
 return viewer
}
async function initViewer(){
 const [three,controlsModule,loader]=await Promise.all([
   import('/three.js'),import('/controls.js'),import('/loader.js')
 ])
 T=three
 STLLoader=loader.STLLoader
 const {OrbitControls}=controlsModule
 scene=new T.Scene()
 camera=new T.PerspectiveCamera(35,1,.01,10000)
 camera.up.set(0,0,1)
 material=new T.MeshStandardMaterial({color:0x44cbb4,roughness:.52,metalness:.18})
 grid=new T.GridHelper(400,40,0x667987,0x465564)
 grid.rotation.x=Math.PI/2
 grid.material.transparent=true
 grid.material.opacity=.45
 scene.add(grid,new T.HemisphereLight(0xf4ffff,0x849aba,1.45))
 for(const [x,y,z,intensity] of [[-3,-5,8,2.2],[1,4,3,1.4]]){
  const light=new T.DirectionalLight(0xffffff,intensity)
  light.position.set(x,y,z)
  scene.add(light)
 }
 try{
  renderer=new T.WebGLRenderer({alpha:true,antialias:true})
  renderer.localClippingEnabled=true
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  view.append(renderer.domElement)
  controls=new OrbitControls(camera,renderer.domElement)
  controls.addEventListener('change',draw)
  new ResizeObserver(()=>{
    camera.aspect=view.clientWidth/view.clientHeight
    camera.updateProjectionMatrix()
    renderer.setSize(view.clientWidth,view.clientHeight)
    fit()
  }).observe(view)
 }catch{notice.textContent='Enable WebGL 2 for the 3D preview.'}
}
function fit(){
 if(!(flowObject||mesh)||!controls)return
 const r=(flowObject||mesh).geometry.boundingSphere.radius
 camera.near=r/1000
 camera.far=r*1000
 camera.updateProjectionMatrix()
 controls.target.set(0,0,0)
 camera.position.set(1,-1.45,1.25).setLength(4.35*r/Math.min(1,camera.aspect))
 controls.update()
 draw()
}
$('fit').onclick=$('home').onclick=fit
for(const [id,factor] of [['plus',.8],['minus',1.25]]){
 $(id).onclick=()=>{
   if(!controls)return
   camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
   controls.update()
 }
}
$('grid').onclick=()=>{
 if(!grid)return
 grid.visible=!grid.visible
 $('grid').setAttribute('aria-pressed',grid.visible)
 draw()
}
function applyView(){
 const percent=Number($('cutDepth').value)
 $('cutValue').textContent=percent+'%'
 if(!mesh)return
 if(point||$('measure').getAttribute('aria-pressed')==='true')resetMeasure()
 material.wireframe=wire
 material.side=cut?T.DoubleSide:T.FrontSide
 material.clippingPlanes=null
 if(cut){
   const axis=$('cutAxis').value.toLowerCase()
   const normal=new T.Vector3()
   // Remove the side facing the isometric camera.
   normal[axis]=axis==='y'?1:-1
   const half=mesh.geometry.boundingBox.max[axis]
   material.clippingPlanes=[new T.Plane(normal,half*(1-percent/50))]
 }
 draw()
}
for(const id of ['wire','cut']){
 $(id).onclick=()=>{
   if(id==='wire')wire=!wire
   else cut=!cut
   $(id).setAttribute('aria-pressed',id==='wire'?wire:cut)
   $('cutControls').hidden=!cut
   applyView()
   if((wire||cut)&&!flowObject&&(!mesh||!$('png').hidden)&&code.value.trim())return run('png',true)
 }
}
$('cutAxis').onchange=$('cutDepth').oninput=applyView
$('cutCenter').onclick=()=>{
 $('cutDepth').value='50'
 applyView()
}
function clear(keepDownload=false){
 removeFlow()
 invalidate()
 showMesh()
 resetMeasure()
 if(mesh){scene.remove(mesh);mesh.geometry.dispose();mesh=null}
 if(!keepDownload){
   URL.revokeObjectURL(url)
   link.removeAttribute('href')
 }
 $('size').textContent=''
 notice.textContent=''
 draw()
}
async function preview(bytes,interactive=false){
 clear(interactive)
 const ticket=revision
 if(!interactive){
   url=URL.createObjectURL(new Blob([bytes],{type:'model/stl'}))
   link.href=url
   link.download=name.value+'.stl'
 }
 $('status').textContent='Loading 3D viewer…'
 try{await loadViewer()}catch(e){
   if(ticket===revision){
     notice.textContent='3D viewer unavailable. Use Preview for a PNG. '+e.message
     $('status').textContent='STL ready for download'
   }
   return
 }
 if(ticket!==revision)return
 const geometry=new STLLoader().parse(bytes)
 geometry.computeBoundingBox()
 const center=geometry.boundingBox.getCenter(new T.Vector3())
 geometry.center()
 material.vertexColors=false
 material.color.setHex(0x44cbb4)
 material.needsUpdate=true
 geometry.computeBoundingSphere()
 const dimensions=geometry.boundingBox.getSize(new T.Vector3())
 const pos=geometry.attributes.position
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
 let volume=0
 for(let i=0;i<pos.count;i+=3){
   a.fromBufferAttribute(pos,i)
   b.fromBufferAttribute(pos,i+1)
   c.fromBufferAttribute(pos,i+2)
   volume+=a.dot(b.cross(c))/6
 }
 $('size').textContent=dimensions.toArray().map(n=>+n.toFixed(2)).join(' × ')+' mm · '+(Math.abs(volume)/1000).toFixed(2)+' cm³'
 grid.scale.setScalar(geometry.boundingSphere.radius/36)
 grid.position.z=-dimensions.z/2-.001
 mesh=new T.Mesh(geometry,material)
 scene.add(mesh)
 applyView()
 showMesh()
 fit()
 $('status').textContent=interactive?'3D preview':'STL ready'
 if(!renderer)notice.textContent='Enable WebGL 2 for the 3D preview.'
 else if(/\bcolor\s*\(|\b(?:include|use)\s*</.test(code.value)){
   await applyColors(geometry,center,interactive,ticket)
 }
}

async function applyColors(original,center,interactive,ticket){
 try{
   const options=renderRequest('colors')
   if(interactive)options.headers['X-Preview']='1'
   const response=await request(prefix()+'/render/colors',options)
   if(response.status===204)return
   const data=new DataView(await response.arrayBuffer())
   if(ticket!==revision||mesh?.geometry!==original)return
   const parts=[]
   let count=0
   for(let offset=0;offset<data.byteLength;){
     const color=data.getUint8(offset+3)?material.color.clone():
       new T.Color(data.getUint32(offset)>>>8)
     const length=data.getUint32(offset+4,true)
     offset+=8
     if(!length){
       material.color.copy(color)
       draw()
       return
     }
     const part=new STLLoader().parse(data.buffer.slice(offset,offset+length))
     part.translate(-center.x,-center.y,-center.z)
     parts.push({part,color})
     count+=part.attributes.position.count
     offset+=length
   }
   const geometry=new T.BufferGeometry()
   for(const name of ['position','normal','color']){
     const values=new Float32Array(count*3)
     let index=0
     for(const {part,color} of parts){
       const length=part.attributes.position.count*3
       if(name==='color'){
         for(let i=0;i<length;i+=3)color.toArray(values,index+i)
       }else values.set(part.attributes[name].array,index)
       index+=length
     }
     geometry.setAttribute(name,new T.BufferAttribute(values,3))
   }
   geometry.computeBoundingBox()
   const tolerance=original.boundingSphere.radius*.0001
   if(['min','max'].some(k=>geometry.boundingBox[k].distanceTo(original.boundingBox[k])>tolerance))return
   geometry.boundingSphere=original.boundingSphere.clone()
   mesh.geometry=geometry
   original.dispose()
   material.color.setHex(0xffffff)
   material.vertexColors=true
   material.needsUpdate=true
   draw()
 }catch(error){
   console.warn('Using standard STL shading',error)
 }
}
function sync(){
 $('numbers').style.transform='translateY(-'+code.scrollTop+'px)'
 $('highlight').style.transform='translate('+-code.scrollLeft+'px,'+-code.scrollTop+'px)'
}
function cursor(){
 const lines=code.value.slice(0,code.selectionStart).split('\n')
 $('position').textContent='Ln '+lines.length+', Col '+(lines.at(-1).length+1)
}
function highlight(){
 const tokens=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|\b(?:for|if|else|function|module|each|let|true|false|undef|include|use)\b|\$?\w+(?=\s*\()|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')
 let html='',end=0
 for(const m of code.value.matchAll(tokens)){
   const s=m[0]
   const cls=s.startsWith('/')?'comment':s.startsWith('"')?'str':/^\d/.test(s)?'num':/^(for|if|else|function|module|each|let|true|false|undef|include|use)$/.test(s)?'keyword':'fn'
   html+=escape(code.value.slice(end,m.index))+'<span class="'+cls+'">'+escape(s)+'</span>'
   end=m.index+s.length
 }
 $('highlight').innerHTML=html+escape(code.value.slice(end))+'\n'
 $('numbers').textContent=code.value.split('\n').map((_,i)=>i+1).join('\n')
 sync()
 cursor()
}
code.onscroll=sync
document.onselectionchange=cursor
code.onkeydown=e=>{
 if(e.key==='Tab'){e.preventDefault();document.execCommand('insertText',false,'    ')}
}
function update(changed){
 dirty=changed
 $('state').textContent=dirty?'Unsaved':current?'Saved':'Example'
 name.style.width=Math.max(5,name.value.length+1)+'ch'
 highlight()
 invalidate()
 if(dirty){
   saveDraft()
   if($('live').checked&&code.value.trim())timer=setTimeout(()=>run('png',true),750)
   link.removeAttribute('href')
   $('status').textContent=mesh?'Previous render':'Ready to render'
 }
}
name.oninput=code.oninput=()=>update(true)
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}}
function lock(on){
 for(const el of [$('wire'),$('cut'),$('live'),$('project'),$('export'),$('preview'),$('render'),files,$('manage'),$('create'),$('save')])el.disabled=on
 code.readOnly=name.readOnly=on
}
async function request(path,options){
 const res=await fetch(path,options)
 if(!res.ok)throw Object.assign(new Error(await res.text()),{status:res.status})
 return res
}
async function list(){
 const names=await (await request(prefix()+'/files')).json()
 files.replaceChildren(new Option('Open file…',''),...names.map(n=>new Option(n+'.scad',n)))
 files.value=current
 return names
}
const path=n=>prefix()+'/files/'+encodeURIComponent(n)
function renderRequest(format,savedOnly=false){
 const headers={'Content-Type':'application/json'}
 if(format==='stl'&&current)headers['X-Design']=current
 if(savedOnly)headers['X-Saved-Only']='1'
 return {method:'POST',headers,body:JSON.stringify(code.value)}
}
async function open(n){
 if(dirty&&!confirm('Discard unsaved changes?')){files.value=current;return}
 lock(true)
 try{
   const base=n?path(n):'/example'
   const source=await (await request(base+'.scad')).text()
   if(dirty)dropDraft()
   clear()
   tab('source')
   files.value=current=n
   code.value=source
   name.value=n||'flange'
   update(false)
   if(n){
     const saved=await request(prefix()+'/render/stl',renderRequest('stl',true))
     if(saved.status===200)return await preview(await saved.arrayBuffer())
   }
   if($('live').checked){
     lock(false)
     run('png',true)
     if(!n){
       link.href=base+'.stl'
       link.download=name.value+'.stl'
     }
   }else if(n){
     lock(false)
     await run('stl')
   }else await preview(await (await request(base+'.stl')).arrayBuffer())
 }catch(e){
   files.value=current
   $('status').textContent='Preview unavailable'
   notice.textContent=e.status===404?'File unavailable. Save & render to generate an STL.':e.message
 }finally{lock(false)}
}
files.onchange=()=>open(files.value)
$('create').onclick=()=>{
 if(dirty&&!confirm('Discard unsaved changes?'))return
 clear()
 tab('source')
 files.value=current=''
 name.value='untitled'
 code.value=''
 update(true)
 name.select()
}
$('save').onclick=async()=>{
 const n=name.value
 if(!/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}$/.test(n)){
   notice.textContent='Start with a letter or digit. Use letters, digits, spaces, underscores or hyphens.'
   name.focus()
   return
 }
 lock(true)
 tab('source')
 let stop
 try{
   const create=n!==current&&!(await list()).includes(n)
   if(n!==current&&!create&&!confirm('Overwrite '+n+'.scad?'))return
   clear()
   stop=showActivity($('status'))
   $('status').textContent='Saving and rendering…'
   const res=await fetch(path(n)+'.scad',{method:'PUT',headers:{'Content-Type':'application/json',...(create?{'If-None-Match':'*'}:{})},body:JSON.stringify(code.value)})
   if(!res.ok&&res.status!==422)throw Error(await res.text())
   current=n
   dropDraft()
   report(res)
   update(false)
   if(res.ok)await preview(await res.arrayBuffer())
   else{
     $('status').textContent='Export failed'
     notice.textContent=await res.text()
     log(notice.textContent)
   }
   await list()
 }catch(e){notice.textContent=e.message;$('status').textContent='Request failed'}
 finally{stop?.();lock(false)}
}
document.addEventListener('keydown',e=>{
 if(library.open||e.isComposing||!(e.ctrlKey||e.metaKey))return
 const action=e.key==='Enter'?(e.shiftKey?'render':'preview'):e.key.toLowerCase()==='s'?'save':null
 if(!action)return
 e.preventDefault()
 if(!e.repeat)$(action).click()
},true)

const library=$('library'),message=$('message')
let entries=[],working=false
async function refresh(){
 entries=await (await request(prefix()+'/library')).json()
 await list()
 renderRows()
}
async function operation(action){
 if(working)return
 working=true
 library.querySelectorAll('button').forEach(el=>el.disabled=true)
 message.textContent=''
 try{await action()}catch(e){message.textContent=e.message}
 finally{
   working=false
   library.querySelectorAll('button').forEach(el=>el.disabled=false)
 }
}
library.oncancel=e=>{if(working)e.preventDefault()}
$('manage').onclick=()=>{
 library.showModal()
 $('search').value=$('kind').value=''
 $('search').focus()
 operation(refresh)
}
$('closeFiles').onclick=()=>library.close()
$('search').oninput=$('kind').onchange=renderRows
function renderRows(){
 const rows=$('rows')
 thumbnails.disconnect()
 rows.replaceChildren()
 for(const {file,size,modified} of entries){
   if(!file.endsWith($('kind').value)||!file.toLowerCase().includes($('search').value.toLowerCase()))continue
   const row=document.createElement('div')
   row.className='row'
   const info=document.createElement('div'),meta=document.createElement('small')
   info.textContent=file
   meta.textContent=(size<1024?size+' B':(size/1024).toFixed(1)+' KiB')+' · '+new Date(modified).toLocaleString()
   info.append(meta)
   row.append(info)
   if(rows.classList.contains('gallery')&&file.endsWith('.stl')){
     const canvas=document.createElement('canvas')
     canvas.dataset.src=path(file)
     row.prepend(canvas)
     thumbnails.observe(canvas)
   }
   function button(label,action){
     const el=document.createElement('button')
     el.textContent=label
     el.onclick=()=>operation(action)
     row.append(el)
   }
   const base=file.slice(0,file.lastIndexOf('.'))
   const stl=file.endsWith('.stl')
   button(stl?'Preview':'Open',async()=>{
     if(!stl){library.close();return open(base)}
     if(dirty&&!confirm('Discard unsaved changes and open this STL?'))return
     const bytes=await (await request(path(file))).arrayBuffer()
     tab('source')
     files.value=current=''
     code.value='import("'+file+'");\n'
     name.value=base.slice(0,58)+'-model'
     update(true)
     await preview(bytes)
     link.download=file
     $('status').textContent='STL preview'
     library.close()
   })
   const download=document.createElement('a')
   download.href=path(file)
   download.download=file
   download.textContent='Download'
   row.append(download)
   button('Rename',async()=>{
     const next=prompt('New name without extension. Existing import paths must be updated manually.',base)
     if(!next||next===base)return
     await request(path(file),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})
     if(current===base){
       current=next
       if(name.value===base)name.value=next
       tab('source')
       update(dirty)
       link.download=next+'.stl'
     }
     await refresh()
   })
   button('Delete',async()=>{
     if(!confirm('Permanently delete '+file+(stl?'':' and its history')+' from the server?'))return
     await request(path(file),{method:'DELETE',headers:{'Content-Type':'application/json'}})
     if(current===base){
       if(stl){clear();$('status').textContent='STL deleted'}
       else{current='';update(true)}
     }
     await refresh()
   })
   rows.append(row)
 }
 if(!rows.children.length){
   const p=document.createElement('p')
   p.textContent=entries.length?'No matching files.':'Upload a SCAD or STL file, or save a design to get started.'
   rows.append(p)
 }
}
$('upload').onclick=()=>$('picker').click()
$('picker').onchange=()=>operation(async()=>{
 const file=$('picker').files[0]
 if(!file)return
 $('picker').value=''
 if(!/\.(scad|stl)$/i.test(file.name))throw Error('Choose a .scad or .stl file.')
 const stl=/\.stl$/i.test(file.name)
 if(file.size>(stl?32*1024*1024:512*1024))throw Error('Upload limit is 32 MiB for STL and 512 KiB for SCAD.')
 const base=file.name.slice(0,file.name.lastIndexOf('.'))
 const safe=base.replace(/[^a-zA-Z0-9 _-]/g,'_').replace(/^[^a-zA-Z0-9]+/,'').slice(0,64)
 const n=safe===base?safe:prompt('Choose a compatible filename without extension',safe||'model')
 if(!n)return
 if(!/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}$/.test(n))throw Error('Invalid filename')
 message.textContent=stl?'Uploading…':'Uploading and rendering…'
 const body=stl?file:JSON.stringify(await file.text())
 const stop=showActivity(message)
 const res=await fetch(path(n)+(stl?'.stl':'.scad'),{
   method:'PUT',headers:{'Content-Type':stl?'model/stl':'application/json','If-None-Match':'*'},
   body
 }).finally(stop)
 message.textContent=res.ok?'Uploaded '+n+(stl?'.stl':'.scad and generated STL'):(res.status===422?'Source saved. Export failed. ':'')+await res.text()
 if(res.ok)await res.body?.cancel()
 $('search').value=$('kind').value=''
 await refresh()
})

function showActivity(element){
 activity.get(element)?.()
 const start=Date.now()
 const tick=()=>element.setAttribute('data-elapsed',Math.floor((Date.now()-start)/1000)+'s')
 tick()
 const interval=setInterval(tick,1000)
 function stop(){
   if(activity.get(element)!==stop)return
   clearInterval(interval)
   element.removeAttribute('data-elapsed')
   activity.delete(element)
 }
 activity.set(element,stop)
 return stop
}
function invalidate(){
 activity.get($('status'))?.()
 revision++
 clearTimeout(timer)
}
function showMesh(){
 URL.revokeObjectURL(liveURL)
 $('png').hidden=true
 view.classList.remove('showPNG')
 $('size').hidden=false
 for(const id of ['grid','fit','measure'])$(id).disabled=!mesh
}
function log(text){
 const output=$('log')
 output.textContent=(output.textContent+'\n'+text.trim()).slice(-16000)
 output.scrollTop=output.scrollHeight
}
function report(res){
 const time=res.headers.get('X-Render-Ms')
 if(!time){if(res.headers.get('X-STL-Reused'))$('timing').textContent='Saved STL';return}
 $('timing').textContent=time+' ms'
 const raw=atob(res.headers.get('X-Render-Log')||'')
 const text=new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0)))
 log(new Date().toLocaleTimeString()+' · '+time+' ms\n'+text)
}
async function run(format,auto=false){
 if(manual||code.readOnly)return
 invalidate()
 const ticket=revision
 if(format==='png'&&(wire||cut))format='preview'
 const label=(format==='png'||format==='preview')?'Preview':format.toUpperCase()
 if(!auto){
   manual=true
   lock(true)
 }
 notice.textContent=''
 const stop=showActivity($('status'))
 $('status').textContent=label+'…'
 try{
   let res
   const deadline=Date.now()+310_000
   for(;;){
     if(ticket!==revision)return
     res=await fetch(prefix()+'/render/'+format,renderRequest(format))
     if(res.status!==409||ticket!==revision||Date.now()>=deadline)break
     $('status').textContent='Waiting for renderer…'
     await new Promise(done=>setTimeout(done,350))
   }
   if(ticket!==revision)return
   report(res)
   if(!res.ok)throw Error(await res.text())
   const bytes=await res.arrayBuffer()
   if(ticket!==revision)return
   if(format==='png'){
     const image=new Image()
     const src=URL.createObjectURL(new Blob([bytes],{type:'image/png'}))
     image.src=src
     try{await image.decode()}catch{
       URL.revokeObjectURL(src)
       throw Error('OpenSCAD returned an unreadable preview image.')
     }
     if(ticket!==revision){URL.revokeObjectURL(src);return}
     if(wire||cut){URL.revokeObjectURL(src);return run('png',true)}
     resetMeasure()
     URL.revokeObjectURL(liveURL)
     liveURL=src
     $('png').src=liveURL
     $('png').hidden=false
     view.classList.add('showPNG')
     $('size').hidden=true
     for(const id of ['grid','fit','measure'])$(id).disabled=true
     $('status').textContent='OpenCSG preview · Render for interactive 3D'
   }else if(format==='stl'||format==='preview')await preview(bytes,format==='preview')
   else{
     const a=document.createElement('a')
     a.href=URL.createObjectURL(new Blob([bytes]))
     a.download=(name.value||'model')+'.'+format
     a.click()
     setTimeout(()=>URL.revokeObjectURL(a.href),10000)
     $('status').textContent=label+' exported'
   }
 }catch(e){
   if(ticket!==revision)return
   $('status').textContent=label+' failed'
   notice.textContent=e.message
   log(e.message)
 }finally{
   stop()
   if(!auto){manual=false;lock(false)}
 }
}
$('live').onchange=()=>{
 invalidate()
 if($('live').checked)run('png',true)
 else{
   showMesh()
   notice.textContent=''
   $('status').textContent=mesh?'Last 3D render':'Choose Render for 3D'
 }
}
$('preview').onclick=()=>run('png')
$('render').onclick=()=>run('stl')
$('export').onchange=e=>{
 const value=e.target.value.toLowerCase()
 e.target.value=''
 if(value)run(value)
}

function resetMeasure(){
 if(marker){scene.remove(marker);marker.geometry.dispose();marker.material.dispose();marker=null}
 point=null
 $('measure').setAttribute('aria-pressed','false')
 draw()
}
$('measure').onclick=()=>{
 if(flowObject||!mesh||!renderer)return
 if($('measure').getAttribute('aria-pressed')==='true'){
   resetMeasure()
   $('status').textContent='Measurement off'
   return
 }
 $('measure').setAttribute('aria-pressed','true')
 $('status').textContent='Pick two surface points'
}
view.addEventListener('click',event=>{
 if(!mesh||event.target!==renderer?.domElement||$('measure').getAttribute('aria-pressed')!=='true')return
 const rect=view.getBoundingClientRect()
 const ray=new T.Raycaster()
 ray.setFromCamera(new T.Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height),camera)
 const hit=ray.intersectObject(mesh).find(hit=>!cut||material.clippingPlanes[0].distanceToPoint(hit.point)>=0)
 if(!hit)return
 if(point){
   $('status').textContent=point.distanceTo(hit.point).toFixed(3)+' mm'
   resetMeasure()
 }else{
   point=hit.point
   marker=new T.Mesh(new T.SphereGeometry(mesh.geometry.boundingSphere.radius*.016),new T.MeshBasicMaterial({color:0xffac4c}))
   marker.position.copy(point)
   scene.add(marker)
   draw()
   $('status').textContent='Pick the second point'
 }
})

function tab(which){
 if(which!=='simulate')removeFlow()

 for(const id of ['source','params','versions','simulate']){
   $(id+'Tab').setAttribute('aria-pressed',String(id===which))
   $(id==='source'?'editor':id).hidden=id!==which
 }
 if(which==='simulate')savedFlows()
 if(which==='source')sync()
 if(which==='params')customize()
 if(which==='versions')historyList()
}
for(const id of ['source','params','versions','simulate'])$(id+'Tab').onclick=()=>tab(id)
function customize(){
 const panel=$('params')
 panel.replaceChildren()
 const lines=code.value.split('\n')
 let comment=false,depth=0
 lines.forEach((line,index)=>{
   if(line.includes('/*'))comment=true
   if(comment){if(line.includes('*/'))comment=false;return}
   const nested=depth>0
   const clean=line.replace(/"(?:\\.|[^"\\])*"/g,'').split('//')[0]
   depth+=clean.split('{').length-clean.split('}').length
   if(nested)return
   const m=/^([ \t]*[\w$]+\s*=\s*)(-?\d+(?:\.\d+)?|true|false|"(?:\\.|[^"\\])*")(\s*;\s*(?:\/\/\s*(?:\[([^\]]+)\])?.*)?)$/.exec(line)
   if(!m)return
   const label=document.createElement('label')
   const title=document.createElement('span')
   const key=m[1].split('=')[0].trim()
   title.textContent=key
   const value=m[2],spec=m[4]||'',range=spec.split(':').map(Number)
   const str=value.startsWith('"')
   let decoded=value
   if(str){
     try{decoded=JSON.parse(value)}catch{return}
   }
   const input=document.createElement(spec.includes(',')?'select':'input')
   if(input.tagName==='SELECT'){
     for(const item of spec.split(',')){
       let v=item.trim(),caption
       const quoted=str&&/^("(?:\\.|[^"\\])*")\s*(?::(.*))?$/.exec(v)
       if(quoted){
         try{v=JSON.parse(quoted[1])}catch{continue}
         caption=quoted[2]
       }else{
         const separator=v.indexOf(':')
         if(separator>=0){
           caption=v.slice(separator+1)
           v=v.slice(0,separator).trim()
         }
       }
       input.add(new Option(caption||v,v))
     }
     input.value=decoded
   }else if(['true','false'].includes(value)){
     input.type='checkbox'
     input.checked=value==='true'
   }else if(str){input.value=decoded}
   else{
     if([2,3].includes(range.length)&&range.every(Number.isFinite)){
       input.type='range'
       input.min=range[0]
       input.max=range.at(-1)
       input.step=range.length===3?range[1]:1
       title.textContent=key+' · '+value
     }else{input.type='number';input.step='any'}
     input.value=value
   }
   input.oninput=()=>{
     if(code.readOnly||(!str&&input.value===''))return
     const v=input.type==='checkbox'?String(input.checked):str?JSON.stringify(input.value):input.value
     if(input.type==='range')title.textContent=key+' · '+v
     lines[index]=m[1]+v+m[3]
     code.value=lines.join('\n')
     update(true)
   }
   label.append(title,input)
   panel.append(label)
 })
 if(!panel.children.length)panel.textContent='Add a literal assignment at the start of a line, such as width = 20; // [1:100]'
}
async function historyList(){
 const panel=$('versions'),file=current
 if(!file){panel.textContent='Save your design to begin tracking versions.';return}
 const base=prefix()+'/history/'+encodeURIComponent(file)
 panel.textContent='Loading…'
 try{
   const times=await (await request(base)).json()
   if(file!==current)return
   panel.textContent=times.length?'Restore a previous version as an unsaved draft.':'No previous versions yet.'
   for(const stamp of times){
     const button=document.createElement('button')
     button.textContent='Restore · '+new Date(Number(stamp)).toLocaleString()
     button.onclick=async()=>{
       if(dirty&&!confirm('Replace unsaved changes?'))return
       lock(true)
       try{
         code.value=await (await request(base+'/'+stamp)).text()
         name.value=file
         tab('source')
         update(true)
       }catch(e){panel.textContent=e.message}finally{lock(false)}
     }
     panel.append(button)
   }
 }catch(e){panel.textContent=e.message}
}
function saveDraft(){
 try{localStorage.setItem(draftKey(),JSON.stringify({name:name.value,code:code.value,current}))}
 catch{$('state').textContent='Draft storage unavailable'}
}
function dropDraft(){
 try{localStorage.removeItem(draftKey())}catch{}
}
function recover(){
 let draft
 try{draft=JSON.parse(localStorage.getItem(draftKey()))}catch{return}
 if(!draft)return
 if(!confirm('Recover unsaved changes to '+draft.name+'.scad?')){dropDraft();return}
 clear()
 files.value=current=draft.current
 name.value=draft.name
 code.value=draft.code
 update(true)
}
async function loadProjects(next){
 const select=$('project')
 const names=await (await request('/projects',next?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)}:{})).json()
 select.replaceChildren(new Option('Default',''),...names.map(n=>new Option(n,n)),new Option('+ New project…','+'))
 select.value=next||project
}
$('project').onchange=async e=>{
 let next=e.target.value
 e.target.value=project
 lock(true)
 try{
   if(next==='+'){
     next=prompt('Project folder name')
     if(!next)return
     await loadProjects(next)
   }
   project=next
   $('project').value=next
   dirty=false
   clear()
   current=''
   code.value=''
   name.value='untitled'
   tab('source')
   await list()
   await open('')
   recover()
 }catch(e){notice.textContent=e.message}finally{lock(false)}
}

let thumbRenderer,thumbMaterial,queue=Promise.resolve()
const thumbnails=typeof IntersectionObserver==='undefined'?{disconnect(){},observe(){}}:new IntersectionObserver(items=>{
 for(const item of items){
   if(!item.isIntersecting)continue
   const canvas=item.target
   thumbnails.unobserve(canvas)
   queue=queue.then(async()=>{
     if(!canvas.isConnected||!library.open)return
     await loadViewer()
     const bytes=await (await request(canvas.dataset.src)).arrayBuffer()
     if(!canvas.isConnected)return
     const geometry=new STLLoader().parse(bytes)
     geometry.center()
     geometry.computeBoundingSphere()
     const radius=geometry.boundingSphere.radius
     const world=new T.Scene()
     const sun=new T.DirectionalLight(0xffffff,2.6)
     sun.position.set(-2,-3,5)
     thumbMaterial??=new T.MeshStandardMaterial({color:0x44cbb4,roughness:material.roughness,metalness:material.metalness})
     world.add(new T.Mesh(geometry,thumbMaterial),new T.AmbientLight(0xffffff,1.2),sun)
     const eye=new T.PerspectiveCamera(36,2,radius/100,10*radius)
     eye.up.set(0,0,1)
     eye.position.set(1,-1.5,1.3).setLength(radius*3.4)
     eye.lookAt(0,0,0)
     thumbRenderer??=new T.WebGLRenderer({alpha:true,antialias:true})
     thumbRenderer.setSize(400,200)
     thumbRenderer.render(world,eye)
     canvas.width=400
     canvas.height=200
     canvas.getContext('2d').drawImage(thumbRenderer.domElement,0,0)
     geometry.dispose()
   }).catch(()=>{canvas.replaceWith('Thumbnail unavailable')})
 }
})
$('gallery').onclick=()=>{
 const enabled=$('rows').classList.toggle('gallery')
 $('gallery').textContent=enabled?'List':'Gallery'
 $('kind').value=enabled?'.stl':''
 renderRows()
}
lock(true)
try{await open('');recover();await loadProjects();await list()}
catch(e){notice.textContent=e.message;lock(false)}

function removeFlow(){
 if(!flowObject)return
 $('patchKey').hidden=true
 $('inspectAir').textContent='Inspect volume'
 scene.remove(flowObject)
 flowObject.geometry.dispose()
 flowObject.material.dispose()
 flowObject=null
 if(mesh)mesh.visible=true
 $('flowView').value='model'
 $('flowScale').hidden=true
 fit()
 draw()
}
function displayFlow(){
 const field=$('flowView').value
 removeFlow()
 $('flowView').value=field
 if(field==='model'||!flowData)return
 resetMeasure()
 showMesh()
 if(mesh)mesh.visible=false
 const geometry=new T.BufferGeometry()
 const scale=$('flowScale')
 scale.hidden=field==='lines'
 if(field==='lines'){
   const xyz=[]
   for(const line of flowData.lines){
     for(let i=1;i<line.length;i++)xyz.push(...line[i-1],...line[i])
   }
   if(!xyz.length){
     if(mesh)mesh.visible=true
     $('flowState').textContent='No inlet streamlines in this frame'
     draw()
     return
   }
   geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
   flowObject=new T.LineSegments(geometry,new T.LineBasicMaterial({color:0x68ffe3}))
 }else{
   const values=flowData[field]
   let lo=values.reduce((a,b)=>Math.min(a,b)),hi=values.reduce((a,b)=>Math.max(a,b))
   if(flowData.frames?.length){
     lo=field==='p'?Math.min(...flowData.frames.map(f=>f.pMin)):0
     hi=Math.max(...flowData.frames.map(f=>field==='p'?f.pMax:f.speedMax))
   }
   const colors=[],color=new T.Color()
   for(const v of values)colors.push(...color.setHSL((1-(v-lo)/(hi-lo||1))*2/3,1,.5).toArray())
   geometry.setAttribute('position',new T.Float32BufferAttribute(flowData.points,3))
   geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
   geometry.setIndex(flowData.index)
   flowObject=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
   scale.replaceChildren(...[lo,hi].map(v=>{
     const el=document.createElement('span')
     el.textContent=v.toFixed(2)
     return el
   }))
 }
 geometry.scale(1000,1000,1000)
 geometry.center()
 geometry.computeBoundingSphere()
 scene.add(flowObject)
 fit()
 if(field!=='lines'&&controls){
   camera.position.set(0,-camera.position.length(),0)
   controls.update()
 }
 draw()
}
let playback,frameRequest=0
function pausePulse(){
 clearTimeout(playback)
 playback=null
 frameRequest++
 $('playPulse').textContent='Play'
}
function drawHistory(i){
 const frames=flowData.frames,frame=frames[i]
 const ctx=$('curves').getContext('2d')
 ctx.clearRect(0,0,460,430)
 ctx.font='15px monospace'
 let y=17
 for(const [key,title] of [['velocity','Outlet max speed (m/s)'],['overpressure','Outlet mean gauge (Pa)'],
                           ['backpressure','Inlet cell max gauge (Pa)'],['wall','Internal wall max abs (Pa)']]){
   const values=frames.map(f=>f[key])
   const low=Math.min(...values),high=Math.max(...values)
   ctx.fillStyle='#c3ced9'
   ctx.fillText(title+'  '+frame[key].toPrecision(5),0,y)
   ctx.fillText(high.toPrecision(3),0,y+22)
   ctx.fillText(low.toPrecision(3),0,y+76)
   const dx=355/(frames.length-1)
   ctx.fillStyle='#f6be64'
   ctx.fillRect(100+i*dx,y+12,2,65)
   ctx.beginPath()
   ctx.strokeStyle='#64e2c2'
   ctx.lineWidth=2
   values.forEach((v,j)=>ctx.lineTo(100+j*dx,y+76-63*(v-low)/(high-low||1)))
   ctx.stroke()
   y+=100
 }
 ctx.fillText('0.1 ms',98,422)
 ctx.fillText((frames.at(-1).time*1000).toFixed(1)+' ms',385,422)
 $('frameTime').textContent=(frame.time*1000).toFixed(1)+' ms'
 $('frameIndex').value=i
 $('frameFile').href=flowData.path+'/'+frame.stem+'.vtp'
}
async function selectFrame(i,play){
 const ticket=++frameRequest
 const frames=flowData.frames
 try{
   const data=await (await request(flowData.path+'/'+frames[i].stem+'.json')).json()
   if(ticket!==frameRequest)return
   if($('simulate').hidden){pausePulse();return}
   Object.assign(flowData,data)
   if(!['speed','p'].includes($('flowView').value))$('flowView').value='p'
   displayFlow()
   drawHistory(i)
   if(play&&i+1<frames.length)playback=setTimeout(()=>selectFrame(i+1,true),125)
   else pausePulse()
 }catch(e){
   if(ticket===frameRequest){pausePulse();$('flowState').textContent=e.message}
 }
}
$('frameIndex').oninput=()=>{pausePulse();selectFrame(+$('frameIndex').value,false)}
$('playPulse').onclick=()=>{
 if(playback){pausePulse();return}
 $('playPulse').textContent='Pause'
 const slider=$('frameIndex')
 playback=setTimeout(()=>selectFrame(slider.value===slider.max?0:+slider.value,true),0)
}
$('flowView').onchange=()=>{pausePulse();displayFlow()}

function savedFlows(row,key='scadCloud:flows:'+project){
 let rows=sessionFlows.get(key)
 if(!rows){
   try{
     const stored=JSON.parse(localStorage.getItem(key)||'[]')
     if(Array.isArray(stored))rows=stored.filter(Array.isArray)
   }catch{}
   rows??=[]
 }
 if(row){
   rows.unshift(row)
   rows=rows.slice(0,100)
   try{
     localStorage.setItem(key,JSON.stringify(rows))
     sessionFlows.delete(key)
   }catch{
     sessionFlows.set(key,rows)
   }
 }
 if(key!=='scadCloud:flows:'+project)return
 $('flowRows').replaceChildren()
 for(const values of rows){
   const tr=document.createElement('tr')
   for(const v of values){
     const td=document.createElement('td')
     td.textContent=typeof v==='number'?v.toFixed(2):v
     tr.append(td)
   }
   $('flowRows').append(tr)
 }
}
function plotDuct(values){
 if(!values?.length)return
 $('ductPlot').hidden=false
 $('ductProgress').textContent='Iteration '+values.length+' / 500 · Pressure residual '+values.at(-1).toExponential(2)
 const canvas=$('residuals'),ctx=canvas.getContext('2d')
 ctx.clearRect(0,0,500,144)
 ctx.font='14px monospace'
 for(let i=0;i<=6;i++){
   const y=12+20*i
   ctx.fillStyle=i===3?'#f6be64':'#a4afbf'
   ctx.fillText('1e-'+i,0,y+5)
   ctx.fillRect(42,y,458,1)
 }
 ctx.strokeStyle='#64e2c2'
 ctx.lineWidth=2
 ctx.beginPath()
 values.forEach((v,i)=>ctx.lineTo(42+i*457/499,12-20*Math.log10(Math.min(1,Math.max(v,1e-6)))))
 ctx.stroke()
}
function showDuctReport(report,path){
 const box=$('ductReport')
 box.hidden=false
 box.replaceChildren()
 const summary=document.createElement('b')
 summary.textContent=report.passed?'Numerical checks passed':'Benchmark needs review'
 box.append(summary)
 for(const [title,passed] of Object.entries(report.checks)){
   const row=document.createElement('div')
   row.textContent=(passed?'Pass · ':'Fail · ')+title
   box.append(row)
 }
 const balance=document.createElement('p')
 balance.textContent='In / out (kg/s) · '+report.inletKgS.toPrecision(5)+' / '+report.outletKgS.toPrecision(5)+
   ' · Imbalance '+(report.imbalance==null?'unavailable':(report.imbalance*100).toFixed(3)+'%')+
   '. This checks repeatability only. High-pressure accuracy remains unverified.'
 box.append(balance)
 $('caseFile').href=path+'/case.zip'
 $('caseFile').hidden=false
}
async function simulate(mode){
 const benchmark=mode==='benchmark'
 const high=mode==='high'
 if(!benchmark&&code.readOnly)return
 const inputs=high?[...$('pulseInputs').querySelectorAll('input')]:[$('flowPressure')]
 if(high)$('endMs').setCustomValidity(+$('endMs').value < +$('pulseMs').value?'Total time must cover the pulse.':'')
 if(!benchmark&&mode!=='volume'&&inputs.some(input=>!input.reportValidity()))return
 pausePulse()
 $('pulseHistory').hidden=true
 const state=$('flowState'),log=$('flowLog'),cancel=$('cancelFlow')
 const grade=$('flowMesh').value,pressure=Number($('flowPressure').value)
 const [mpa,k,ms,total]=inputs.map(input=>Number(input.value))
 const modelType=$('pulseModel').value
 const endpoint=high?[Math.round(mpa*1e6),k,Math.round(ms*1000),Math.round(total*1000),modelType].join('/'):(mode==='volume'?21000:pressure)+'psia'
 const label=benchmark?'Duct benchmark · 102000 Pa · '+new Date().toLocaleString():[name.value,mode,grade,high?[mpa+' MPa',k+' K',ms+'/'+total+' ms',modelType].join(' '):pressure+' PSIA',new Date().toLocaleString()].join(' · ')
 const key='scadCloud:flows:'+project
 $('benchmark').disabled=$('volume').disabled=$('solve').disabled=true
 $('ductPlot').hidden=$('ductReport').hidden=$('caseFile').hidden=true
 $('inspectAir').hidden=$('airFile').hidden=$('flowFields').hidden=true
 removeFlow()
 log.textContent=''
 state.textContent=benchmark?'Starting duct benchmark…':'Rendering current design…'
 try{
   let job
   if(benchmark){
     job=await request('/cfd/benchmark',{method:'POST',headers:{'Content-Type':'application/json'}})
   }else{
     const stop=showActivity(state)
     const model=await request(prefix()+'/render/stl',renderRequest('stl')).finally(stop)
     job=await request('/cfd/'+mode+'/'+grade+'/'+endpoint,{
       method:'POST',headers:{'Content-Type':'model/stl'},body:await model.arrayBuffer()
     })
   }
   const path='/cfd/'+(await job.json()).id
   cancel.disabled=false
   cancel.onclick=async()=>{
     try{await request(path,{method:'DELETE'})}catch(e){state.textContent=e.message}
   }
   for(;;){
     const data=await (await request(path)).json()
     if(benchmark)plotDuct(data.residuals)
     log.textContent=data.log
     log.scrollTop=log.scrollHeight
     const step=data.log.match(/^(Stage: .*|Time = .*)$/gm)?.at(-1)
     state.textContent=data.state==='running'?step||'Starting worker…':data.state
     if(data.state==='failed'&&data.log.includes('Negative initial temperature T0:')){
       const iteration=data.log.match(/^Time = \S+/gm)?.at(-1)?.slice(7)
       const when=iteration?(mode!=='pulse'&&!high?' at iteration '+iteration:' at '+iteration+' s'):''
       state.textContent='Solver diverged'+when+'. OpenFOAM calculated a negative absolute temperature. No valid flow results were produced.'
       $('airFile').href=path+'/fluid.stl'
       $('inspectAir').hidden=$('airFile').hidden=false
       return
     }
     if(data.state==='complete')break
     if(data.state!=='running')return
     await new Promise(resolve=>setTimeout(resolve,1000))
   }
   $('airFile').href=path+'/fluid.stl'
   $('inspectAir').hidden=$('airFile').hidden=false
   if(mode==='volume')return
   flowData=await (await request(path+'/result.json')).json()
   if(high){
     flowData.path=path
     $('frameIndex').max=flowData.frames.length-1
     drawHistory(flowData.frames.findIndex(f=>f.time===flowData.time))
     $('pulseHistory').hidden=false
   }
   if(benchmark)showDuctReport(flowData.benchmark,path)
   if(!benchmark||flowData.benchmark.passed)savedFlows([label,...flowData.metrics],key)
   $('sliceFile').href=path+'/slice.vtp'
   $('lineFile').href=path+'/lines.vtp'
   $('flowFields').hidden=false
   state.textContent=label+' · '+(high?'Peak outlet speed at ':'')+(mode==='pulse'||high?(flowData.time*1000).toFixed(2)+' ms':'iteration '+flowData.time)
   await loadViewer()
   $('flowView').value='p'
   if(!$('simulate').hidden)displayFlow()
 }catch(e){state.textContent=e.message}
 finally{
   cancel.disabled=true
   $('benchmark').disabled=$('volume').disabled=$('solve').disabled=false
 }
}
$('benchmark').onclick=()=>simulate('benchmark')
$('solve').onclick=()=>simulate($('flowMode').value)
$('volume').onclick=()=>simulate('volume')
$('flowMode').onchange=()=>{
 $('legacyInputs').hidden=$('flowMode').value==='high'
 $('pulseInputs').hidden=!$('legacyInputs').hidden
 $('pressureKind').textContent=$('flowMode').value==='pulse'?'Peak static PSI (abs)':'Inlet total PSI (abs)'
}
$('inspectAir').onclick=async()=>{
 pausePulse()
 if(!$('patchKey').hidden){removeFlow();return}
 try{
   const href=$('airFile').href
   const bytes=await (await request(href)).arrayBuffer()
   await loadViewer()
   if($('simulate').hidden||$('airFile').hidden||href!==$('airFile').href)return
   const geometry=new STLLoader().parse(bytes)
   geometry.computeBoundingBox()
   const z=geometry.boundingBox.max.z
   const pos=geometry.attributes.position
   const colors=[]
   for(let i=0;i<pos.count;i+=3){
     const h=(pos.getZ(i)+pos.getZ(i+1)+pos.getZ(i+2))/3
     const rgba=h<1e-5?[.02,.4,1,1]:h>z-1e-5?[1,.3,.01,1]:[.65,.8,.9,.15]
     colors.push(...rgba,...rgba,...rgba)
   }
   geometry.setAttribute('color',new T.Float32BufferAttribute(colors,4))
   geometry.center()
   geometry.computeBoundingSphere()
   removeFlow()
   resetMeasure()
   showMesh()
   if(mesh)mesh.visible=false
   flowObject=new T.Mesh(geometry,new T.MeshBasicMaterial({
     vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false
   }))
   scene.add(flowObject)
   $('patchKey').hidden=false
   $('inspectAir').textContent='Return to model'
   fit()
 }catch(e){$('flowState').textContent=e.message}
}
