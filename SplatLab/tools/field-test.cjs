// Headless, isolated field test. All requests are fulfilled in memory. No USB or field service.
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const read=(...args)=>fs.readFileSync(path.join(__dirname,'../..',...args))
const map='video-204032-loop',replay=(f)=>read('local',map,'replay',f)
const meta=JSON.parse(replay('poses.json')),depth=replay('depth.bin')
const scene={scene:'class',map,ready:true},origin='http://127.0.0.1:19342'
const N=320*180
function frame(j){
 const pose={M:meta.views[j],focal:meta.K[0][0],inliers:meta.info[j].inliers,error:meta.info[j].error}
 return {...scene,pose,jpg:replay(String(j).padStart(4,'0')+'.jpg').toString('base64'),
   depth:depth.subarray(j*N,(j+1)*N).toString('base64')}
}
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  let data=frame(63),valid=true,phoneClient=false,drive,stopped=false,stamp=0
  await p.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),file=u.pathname
   if(u.origin!==origin)return route.abort()
   const send=json=>route.fulfill({json})
   if(file==='/scene')return send(scene)
   if(file==='/drive'){drive=req.postDataJSON();return send({accepted:true})}
   if(file==='/live'){
    if(stopped)return send({...scene,stamp,unchanged:true})
    stamp=Date.now()/1000
    return send({...data,stamp,pose:valid?data.pose:null,phoneClient})
   }
   const name=file.split('/').at(-1)||'index.html'
   let body
   if(['three.js','dog.mjs'].includes(name))body=read('demo',name)
   else if(file.startsWith('/studio/class/'))body=name==='poses.json'?replay(name):read('local',map,name)
   else if(file.startsWith('/studio/'))body=read('SplatLab/src',name)
   else return route.abort()
   const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html;charset=utf-8','.json':'application/json'}
   return route.fulfill({body,contentType:mime[path.extname(name)]||'application/octet-stream'})
  })
  const wait=(sel,value)=>p.waitForFunction(([s,v])=>document.querySelector(s).innerText.includes(v),[sel,value],{timeout:20000})
  const progress=()=>p.innerText('#num')
  await p.goto(origin+'/studio/?scene=class#live')
  await wait('#pose','USB 实时');await wait('#title','1 / 5')
  assert.match(await p.innerText('#detail'),/16\.5\d m/)
  assert.equal(await p.isDisabled('#depth'),false)
  const pixels=()=>p.locator('#photo').evaluate(c=>{
   const a=c.getContext('2d').getImageData(330,160,300,220).data
   return a.reduce((n,x,i)=>(n+((i%31)+1)*x)%2147483647,0)
  })
  const overlay=await pixels()
  await p.uncheck('#overlay')
  assert.notEqual(overlay,await pixels())
  await p.check('#overlay')
  assert.equal(drive,undefined)
  await p.click('#play');await p.waitForFunction(()=>parseInt(document.getElementById('num').innerText)>12)
  valid=false;await wait('#pose','仅显示实拍')
  const held=await progress();await p.waitForTimeout(350);assert.equal(await progress(),held)
  stopped=true;await wait('#pose','信号中断');assert.equal(await progress(),held)
  valid=true;stopped=false;await wait('#pose','USB 实时')
  await p.waitForFunction(h=>document.getElementById('num').innerText!==h,held)
  await p.click('#play')
  const paused=await progress()
  data=frame(137);await p.waitForTimeout(450)
  assert.equal(await progress(),paused)
  await p.click('#anchor')
  assert.match(await p.innerText('#detail'),/已走 0\.00/)
  assert.match(await p.innerText('#play'),/播放/)
  assert.equal(drive,undefined)
  phoneClient=true
  await p.waitForFunction(()=>document.getElementById('pose').innerText.includes('USB 实时'))
  for(let i=0;i<30&&!drive;i++)await p.waitForTimeout(100)
  assert.ok(drive?.show&&drive.map===map&&drive.points.length<=180)
  assert.ok(drive.p[1]>.1)
  const rendered=await p.evaluate(async({data,drive})=>{
   const {phoneView}=await import('./phone.mjs')
   const sensor=new Image();sensor.src='data:image/jpeg;base64,'+data.jpg;await sensor.decode()
   const display=document.createElement('canvas'),show=phoneView(display)
   const shown=show(sensor,{...data,drive})
   const lost=show(sensor,{...data,drive,pose:null})
   return [shown,display.width,display.height,lost]
  },{data,drive})
  assert.deepEqual(rendered,[true,960,540,false])
  phoneClient=false
  await p.selectOption('#speed','3')
  await p.click('#play')
  await p.waitForFunction(()=>document.getElementById('detail').innerText.includes('完成一圈'),null,{timeout:90000})
  assert.match(await p.innerText('#title'),/5 \/ 5/)
  assert.match(await p.innerText('#detail'),/16\.5\d m/)
  assert.match(await p.innerText('#play'),/重播/)
  assert.deepEqual(errors,[])
  console.log('USB replay test passed: camera start, WebGL, pause, reconnect, re-anchor, phone opt-in, five legs')
  console.log(await p.innerText('#detail'))
 }finally{await browser.close()}
})()
