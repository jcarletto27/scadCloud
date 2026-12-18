import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'

// Exercise the actual editor without any 3D modules or a graphics context.
test('tabs, history restore, live PNG and browser-safe preview shortcuts',async()=>{
 class Element{
   constructor(tag){
     this.tagName=tag.toUpperCase()
     this.value=this.textContent=''
     this.style={}
     this.children=[]
     this.classList={add(){},remove(){}}
   }
   append(...items){this.children.push(...items)}
   replaceChildren(...items){this.children=items}
   add(item){this.append(item)}
   setAttribute(key,value){this[key]=value}
   removeAttribute(key){delete this[key]}
   addEventListener(){}
   click(){if(!this.disabled)return this.onclick()}
 }
 const ui={},keys={},requests=[],meshRequests=[]
 const html=readFileSync('public/index.html','utf8')
 for(const [,tag,id] of html.matchAll(/<(\w+)[^>]+id="(\w+)"/g))ui[id]=new Element(tag)
 globalThis.document={
   getElementById:id=>ui[id],querySelectorAll:()=>[],createElement:t=>new Element(t),
   addEventListener:(type,handler)=>{keys[type]=handler}
 }
 globalThis.window=globalThis
 globalThis.Image=class{async decode(){assert.match(this.src,/^blob:/)}}
 globalThis.Option=class{constructor(text,value){this.text=text;this.value=value}}
 globalThis.localStorage={setItem(){},getItem(){},removeItem(){}}
 globalThis.fetch=async(uri,opts)=>{
   if(uri==='/render/stl'){
     meshRequests.push(opts)
     return new Response('mesh')
   }
   if(uri==='/render/png'){
     assert.equal(ui.status["data-elapsed"],"0s")
     requests.push(JSON.parse(opts.body))
     return new Response('PNG')
   }
   if(uri==='/example.scad')return new Response(readFileSync('public/example.scad'))
   if(uri==='/files/saved.scad')return new Response('cube(2);')
   if(uri==='/history/saved')return new Response('[ "1700000000000" ]')
   if(uri==='/history/saved/1700000000000')return new Response('cube(1);')
   return new Response('[]')
 }
 ui.live.checked=true
 const source=readFileSync('public/app.js').toString('base64')
 await import('data:text/javascript;base64,'+source)
 await wait(10)
 assert.equal(ui.png.hidden,false)
 assert.equal(ui.status["data-elapsed"],undefined)
 assert.equal(requests.length,1)
 const storage=globalThis.localStorage
 globalThis.localStorage={getItem(){throw Error('Storage disabled')}}
 ui.simulateTab.click()
 globalThis.localStorage=storage
 assert.equal(ui.simulate.hidden,false)
 ui.flowMode.value='pulse'
 ui.flowMode.onchange()
 assert.match(ui.pressureKind.textContent,/static/)
 ui.paramsTab.click()
 assert.equal(ui.simulate.hidden,true)
 assert.equal(ui.editor.hidden,true)
 assert.equal(ui.params.hidden,false)
 assert.equal(ui.params.children.length,5)
 const slider=ui.params.children[1].children[1]
 slider.value='75'
 slider.oninput()
 await wait(850)
 assert.match(requests.at(-1),/diameter = 75;/)
 assert.equal(ui.params.hidden,false)
 ui.versionsTab.click()
 assert.equal(ui.versions.hidden,false)
 assert.match(ui.versions.textContent,/Save your design/)
 ui.sourceTab.click()
 assert.equal(ui.editor.hidden,false)
 let prevented=false
 keys.keydown({key:'F5',preventDefault(){prevented=true}})
 assert.equal(prevented,false)
 keys.keydown({key:'Enter',ctrlKey:true,preventDefault(){prevented=true}})
 await wait(10)
 assert.ok(prevented)
 assert.equal(requests.length,3)
 globalThis.confirm=()=>true
 ui.live.checked=true
 ui.files.value='saved'
 await ui.files.onchange()
 assert.equal(meshRequests.length,1)
 assert.equal(meshRequests[0].headers['X-Design'],'saved')
 assert.equal(meshRequests[0].headers['X-Saved-Only'],'1')
 assert.equal(JSON.parse(meshRequests[0].body),'cube(2);')
 assert.equal(requests.length,3)
 ui.live.checked=false
 ui.versionsTab.click()
 await wait(10)
 await ui.versions.children[0].click()
 assert.equal(ui.code.value,'cube(1);')
 assert.equal(ui.editor.hidden,false)

 ui.simulateTab.click()
 ui.flowMode.value='steady'
 ui.flowPressure.value='21000'
 ui.flowPressure.reportValidity=()=>true
 ui.flowMesh.value='coarse'
 const calls=[]
 globalThis.fetch=async uri=>{
   calls.push(uri)
   if(uri.endsWith('/render/stl'))return new Response('geometry')
   if(uri.endsWith('psia'))return Response.json({id:'job'})
   return Response.json({state:'failed',log:'Mesh OK.\nTime = 1\nTime = 3\nNegative initial temperature T0: -3908720089'})
 }
 await ui.solve.click()
 assert.match(ui.flowState.textContent,/Solver diverged at iteration 3/)
 assert.equal(ui.flowFields.hidden,true)
 assert.equal(ui.airFile.href,'/cfd/job/fluid.stl')
 assert.equal(ui.solve.disabled,false)
 assert.equal(calls.length,3)

 calls.length=0
 ui.flowMode.value='high'
 ui.flowMode.onchange()
 assert.equal(ui.legacyInputs.hidden,true)
 const inputs=[ui.peakMPa,ui.peakK,ui.pulseMs,ui.endMs]
 ui.pulseInputs.querySelectorAll=()=>inputs
 ui.endMs.setCustomValidity=message=>{ui.endMs.error=message}
 inputs.forEach((input,i)=>{
   input.value=['1.5','800','0.75','2.5'][i]
   input.reportValidity=()=>!input.error
 })
 ui.pulseModel.value='laminar'
 await ui.solve.click()
 assert.equal(calls[1],'/cfd/high/coarse/1500000/800/750/2500/laminar')
 calls.length=0
 ui.pulseMs.value='3'
 await ui.solve.click()
 assert.equal(calls.length,0)
 ui.flowPressure.reportValidity=()=>false
 globalThis.fetch=async uri=>{
   calls.push(uri)
   if(uri==='/cfd/benchmark')return Response.json({id:'duct'})
   return Response.json({state:'cancelled',log:'cancelled'})
 }
 await ui.benchmark.click()
 assert.deepEqual(calls,['/cfd/benchmark','/cfd/duct'])
 assert.equal(ui.benchmark.disabled,false)
 assert.equal(ui.flowState.textContent,'cancelled')

 ui.live.checked=false
 ui.code.value='style = "plain"; // ["plain", "bold":Bold]\nlabel = "hello";'
 ui.paramsTab.click()
 const styles=ui.params.children[0].children[1]
 assert.equal(styles.children[1].value,'bold')
 styles.value=styles.children[1].value
 styles.oninput()
 const field=ui.params.children[1].children[1]
 field.value='A "quote" and \\path'
 field.oninput()
 const expected='style = "bold"; // ["plain", "bold":Bold]\nlabel = "A \\"quote\\" and \\\\path";'
 assert.equal(ui.code.value,expected)
 ui.sourceTab.click()
 ui.paramsTab.click()
 const reopened=ui.params.children[1].children[1]
 assert.equal(reopened.value,field.value)
 reopened.oninput()
 assert.equal(ui.code.value,expected)
})
