import * as T from 'three'
import {createDog} from './dog.mjs'
import {choose} from './targets.mjs'
const $=id=>document.getElementById(id),video=document.querySelector('video'),photo=$('photo'),stage=$('stage'),btn=$('open')
const tmp=document.createElement('canvas'),ctx=photo.getContext('2d'),frame=tmp.getContext('2d')
const scene=new T.Scene(),cam=new T.PerspectiveCamera(),dog=createDog(),renderer=new T.WebGLRenderer({canvas:$('ar'),alpha:true,antialias:true})
const light=new T.DirectionalLight(0xffffff,2);light.position.set(2,4,2)
const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x62ffca}))
const ring=new T.Mesh(new T.RingGeometry(.055,.075,36),new T.MeshBasicMaterial({color:0xffc24d,side:T.DoubleSide}))
ring.rotation.x=-Math.PI/2
const dots=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({size:.012,color:0x56ffca,opacity:.55,transparent:true}))
dog.root.scale.setScalar(1/3)
scene.add(dog.root,light,new T.HemisphereLight(0xffffff,0x999999,2),line,ring,dots)
let run=null,runTime=0,snapshot=-1,replayPath=null
function clearRun(){
 run=null;runTime=0;snapshot=-1;replayPath=null;$('eye').hidden=true
}
function newRun(points){
 return {token:crypto.randomUUID(),points,frames:[],images:[],dt:.16,pending:false}
}
async function pump(r){
 if(r.pending||r.result||r.frames.length>Math.floor(runTime/r.dt+1e-7)+1)return
 const seq=r.frames.length
 r.pending=true
 try{
  const msg=await post('/tick',JSON.stringify({id:g.id,token:r.token,seq,points:seq?undefined:r.points}))
  if(run!==r)return
  if(msg.token!==r.token||msg.seq!==seq)throw Error('仿真序号不一致，请重新选点')
  r.frames.push(msg.frame)
  if(msg.image)r.images.push(msg.image)
  if(msg.result)Object.assign(r,{result:msg.result,gap:msg.gap,accepted:msg.accepted,attempts:msg.attempts})
  if(!seq&&playing)note('实时闭环仿真 · 手机可从侧面观察')
 }catch(e){
  if(run===r){playing=false;action('继续');note(e.message+'。可重试或重新选点。')}
 }finally{r.pending=false}
}
function simFrame(){
 const i=Math.min(run.frames.length-1,Math.floor(runTime/run.dt+1e-7))
 const a=run.frames[i],b=run.frames[Math.min(i+1,run.frames.length-1)]
 const u=Math.min(1,runTime/run.dt-i)
 const mix=k=>a[k]*(1-u)+b[k]*u
 const p=dog.root.position
 walk+=Math.hypot(mix(0)-p.x,mix(1)-p.z)
 p.set(mix(0),0,mix(1))
 dog.root.rotation.y=-a[2]-u*Math.atan2(Math.sin(b[2]-a[2]),Math.cos(b[2]-a[2]))
 const k=Math.min(run.images.length-1,Math.floor(i/3))
 if(k>=0&&snapshot!==k){
  snapshot=k;$('eyeFrame').src='data:image/jpeg;base64,'+run.images[k];$('eye').hidden=false
 }
 $('eyeLabel').textContent=a[6]?'视觉修正 · '+a[7]+' 内点':'里程计预测'
 if(run.result&&i===run.frames.length-1){
  playing=false;replayPath=path;path=[];preselected='';action('再走一次');dots.visible=true;line.visible=false
  note(run.result+' · 距停靠点 '+(run.gap*100).toFixed(1)+' 厘米 · 视觉更新 '+run.accepted+'/'+run.attempts+' 次')
 }
}
let mode='idle',g,splats,tracked=false,playing=false,path=[],walk=0,last=0,down,stamp=0
const note=t=>$('notice').textContent=t,status=t=>$('state').textContent=t
const action=t=>{btn.hidden=!t;btn.textContent=t||''}
const world=([x,z],y=0)=>new T.Vector3(g.x+x*g.cell,y,g.z+z*g.cell)
const cell=p=>[(p.x-g.x)/g.cell,(p.z-g.z)/g.cell]
const jpeg=c=>c.toDataURL('image/jpeg',.88).split(',')[1]
const post=async(url,body)=>{
 const resp=await fetch(url,{method:'POST',headers:{'X-GS':'1'},body,signal:AbortSignal.timeout(url==='/share'?3500:url==='/tick'?15000:120000)})
 const d=await resp.json()
 if(!resp.ok)throw Object.assign(Error(d.error||'建图服务忙，请稍后再试'),{gap:d.gap})
 return d
}
function size(){
 const ratio=photo.width/photo.height,w=Math.min(innerWidth,innerHeight*ratio)
 stage.style.width=w+'px';stage.style.height=w/ratio+'px'
}
addEventListener('resize',size)
let preselected=''
function setCamera(rows){
 const [a,b,c]=rows
 new T.Matrix4().set(...a,...b.map(x=>-x),...c.map(x=>-x),0,0,0,1).invert().decompose(cam.position,cam.quaternion,cam.scale)
 cam.updateMatrixWorld()
}
const params=new URLSearchParams(location.search),desk=params.has('desk'),demo=params.has('demo')
const source=crypto.randomUUID()
let remote=null,ack='',connected=false,viewId=0,views,frozen=false
if(desk||demo)document.body.classList.add('desk')
const mini=$('mini'),mc=mini.getContext('2d'),base=document.createElement('canvas')
let mapX,mapZ,span
function overview(){
 let x=g.w,z=g.h,X=0,Z=0
 g.clear.forEach((v,k)=>{if(v>0){const a=k%g.w,b=Math.floor(k/g.w);x=Math.min(a,x);X=Math.max(a,X);z=Math.min(b,z);Z=Math.max(b,Z)}})
 span=Math.max(X-x,Z-z)+16;mapX=(x+X-span)/2;mapZ=(z+Z-span)/2
 base.width=base.height=300
 const c=base.getContext('2d'),s=300/span
 g.clear.forEach((v,k)=>{if(v>0){c.fillStyle=v>=.28?'#458e83':'#304848';c.fillRect((k%g.w-mapX)*s,(Math.floor(k/g.w)-mapZ)*s,s+.6,s+.6)}})
 mini.hidden=false
}
function draw(){
 const uv=p=>{const [x,z]=cell(p);return [(x-mapX)*300/span,(z-mapZ)*300/span]}
 mc.clearRect(0,0,300,300);mc.drawImage(base,0,0)
 function dot(p,color){mc.beginPath();mc.fillStyle=color;mc.arc(...uv(p),10,0,7);mc.fill()}
 if(path.length){mc.beginPath();for(const p of path)mc.lineTo(...uv(p));mc.lineWidth=5;mc.strokeStyle='#63ffcf';mc.stroke();dot(path.at(-1),'orange')}
 dot(dog.root.position,'white')
 if(run?.frames.length){const a=run.frames[Math.min(run.frames.length-1,Math.floor(runTime/run.dt))];mc.beginPath();mc.strokeStyle='#fbbf56';mc.lineWidth=3;mc.arc(...uv(new T.Vector3(a[3],0,a[4])),13,0,7);mc.stroke()}
}
mini.onclick=e=>{
 if(mode!=='nav'||playing||desk&&!connected)return
 const r=mini.getBoundingClientRect(),p=[mapX+span*e.offsetX/r.width,mapZ+span*e.offsetY/r.height]
 route(world(p))
}

async function init(){
 g=await (await fetch('/status')).json()
 if(!desk&&!demo){
  note('训练地图 · '+g.frames+' 个视角。请对准已拍过的走道。')
  $('resume').hidden=false
  $('resume').onclick=async()=>{
   try{
    video.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}})
    await video.play()
   }catch{note('请允许后摄权限，关闭其他相机应用后重试');return}
   await build().catch(e=>note(e.message))
  }
 }else await build()
}
init().catch(e=>note(e.message))

btn.onclick=()=>{
 if(!tracked)return
 if(desk){frozen=false;return command(remote?.ui.playing?'pause':remote?.ui.again?'again':'start')}
 if(!run)return
 if(replayPath){
  path=replayPath;replayPath=null;walk=runTime=0;snapshot=-1
  run=newRun(run.points);$('eye').hidden=true;dog.root.position.copy(path[0])
  line.visible=true;dots.visible=false
 }
 playing=!playing
 action(playing?'暂停':'继续')
 note(playing?'实时闭环仿真 · 可从侧面观察':'已暂停，可重新点选或框选')
}
function replace(obj,points){
 obj.geometry.dispose();obj.geometry=new T.BufferGeometry().setFromPoints(points)
}

async function build(){
  $('intro').hidden=$('resume').hidden=true
  stage.hidden=false;photo.width=800;photo.height=450;renderer.setSize(800,450,false);size()
  status('载入地图');note('正在加载高斯场景…')
  const [buffer,data]=await Promise.all(['/clear.bin','/room.splat'].map(async url=>(await fetch(url)).arrayBuffer()))
  if(buffer.byteLength!==4*g.w*g.h||data.byteLength!==32*g.gaussians)throw Error('地图已变化，请重拍')
  g.clear=new Float32Array(buffer).map(v=>3*v);splats=data
  const [sx,sz]=g.start||[0,0]
  dog.root.position.set(sx,0,sz)
  const dots3=[]
  for(let i=0;i<g.h;i+=2)for(let j=0;j<g.w;j+=2)if(g.clear[i*g.w+j]>=.28)dots3.push(world([j,i],.006))
  replace(dots,dots3);dots.visible=true;line.visible=ring.visible=false

  cam.near=.035;cam.far=60
  overview();draw();mode='nav'
  if(desk)return mirrorLoop()
  if(demo)await initViews()
  else track()
  if(params.has('detour')&&g.detour)return route(new T.Vector3(...g.detour),'转弯路线')
  if(g.preset)await route(new T.Vector3(...g.preset.xyz),g.preset.name)
}
function lost(){
 tracked=playing=false;down=null;$('box').hidden=$('ar').hidden=true;action()
 status('定位暂停');note('请转向扫过的区域，也可点击右上角地图。')
}
async function track(){
 while(true){
  await new Promise(resolve=>setTimeout(resolve,55))
  if(down||!video.videoWidth)continue
  const h=Math.min(1424,2*Math.round(400*video.videoHeight/video.videoWidth))
  if(tmp.height!==h||tmp.width!==800){tmp.width=800;tmp.height=h}
  frame.drawImage(video,0,0,800,h)
  try{
   const d=await post('/share',JSON.stringify({id:g.id,source,ack,jpg:jpeg(tmp),ui:screenState()}))
   if(down)continue
   const wasTracked=tracked
   display(tmp,d.pose)
   if(!tracked)lost()
   else{
    stamp=performance.now()
    if(!wasTracked){
     status('3DGS · 观察视角 · 1∶3')
     note(preselected||'单击选点或拖框选择目标')
     if(path.length)action(runTime?'继续':'开始导航')
     else if(replayPath)action('再走一次')
    }
   }
   if(d.cmd)applyCommand(d.cmd)
  }catch(e){lost();note(e.message)}
 }
}
function xy(e){
 const r=stage.getBoundingClientRect()
 return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]
}
stage.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0||!(tracked&&!playing))return
 down=xy(e);stage.setPointerCapture(e.pointerId)
}
stage.onpointercancel=()=>{down=null;$('box').hidden=true}
stage.onpointermove=e=>{
 if(!down||!tracked||!e.isPrimary)return
 const [x,y]=xy(e),[a,b]=down
 $('box').hidden=false;Object.assign($('box').style,{left:100*Math.min(x,a)+'%',top:100*Math.min(y,b)+'%',width:100*Math.abs(x-a)+'%',height:100*Math.abs(y-b)+'%'})
}
stage.onpointerup=e=>{
 if(!down||!e.isPrimary)return
 const [x,y]=xy(e),[a,b]=down;down=null;$('box').hidden=true
 if(Math.min(x,y)<0||Math.max(x,y)>=1)return
 if(!tracked||playing)return
 const box=Math.hypot(a-x,b-y)>.035?{x0:a*2-1,y0:1-b*2,x1:x*2-1,y1:1-y*2}:null
 const u=x*2-1,v=1-y*2
 const target=choose(splats,cam,box&&Math.abs(box.x0-box.x1)>.006&&Math.abs(box.y0-box.y1)>.006?box:{x0:u-.033,x1:u+.033,y0:v-.033,y1:v+.033})
 route(target)
}
let request=0
async function route(target,name=''){
 if(desk){
  if(!target)return note('没有可靠深度，请框选物体或点击它底部的地面。')
  frozen=false
  return command('select',target.toArray())
 }

 if(!target)return note('此处没有足够的高斯，换个角度或框选物体。')
 clearRun();preselected=''
 const seq=++request
 path=[];line.visible=ring.visible=false;dots.visible=true;action();draw()
 note('在高斯地图上搜索路线，检查地面与碰撞…')
 try{
  const p=dog.root.position
  const result=await post('/direct',JSON.stringify({id:g.id,start:[p.x,p.z],target:target.toArray(),exact:walk>0}))
  if(seq!==request)return
  run=newRun(result.points)
  path=result.points.map(([x,z])=>new T.Vector3(x,0,z))
  if(path.length<2){path=[];return note('目标过近，请重新选点。')}
  dog.root.position.copy(path[0])
  replace(line,path.map(p=>p.clone().setY(.02)));ring.position.copy(path.at(-1)).setY(.025)
  line.visible=ring.visible=true;dots.visible=false;draw()

  preselected=(name||'目标')+' · '+result.length.toFixed(2)+' 米 · 点击开始实时闭环仿真'
  if(!tracked)return note('已选定路线。请对准录像中出现过的区域。')
  action('开始导航');note(preselected)
 }catch(e){
  if(seq===request)note(e.gap?'缺少地面支撑，请选更近的目标。':e.message)
 }
}
function animate(now){
 const dt=Math.max(0,Math.min(.08,(now-last)/1000));last=now
 if(moveViewer&&!down)moveViewer(dt)
 if(!desk&&!demo&&!down&&tracked&&now-stamp>900)lost()
 if(tracked){
  if(!desk&&playing&&run){
   pump(run)
   if(run.frames.length){
    runTime=Math.min(runTime+dt,(run.frames.length-1)*run.dt)
    simFrame()
   }
  }
  dog.update(walk*3,playing);renderer.render(scene,cam);draw()
 }
 requestAnimationFrame(animate)
}
requestAnimationFrame(animate)

function screenState(){
 return {path:path.map(p=>[p.x,p.z]),pos:dog.root.position.toArray(),yaw:dog.root.rotation.y,
  walk,playing,again:!!replayPath,notice:$('notice').textContent,
  button:btn.hidden?'':btn.textContent,eye:$('eye').hidden?'':$('eyeFrame').src,eyeText:$('eyeLabel').textContent}
}
function applyCommand(c){
 if(c.key===ack)return
 ack=c.key
 if(c.action==='select'&&!playing)route(new T.Vector3(...c.target))
 else if(c.action==='pause'&&playing||c.action==='start'&&!playing&&!replayPath&&path.length||c.action==='again'&&replayPath)btn.click()
}
async function command(action,target){
 if(!connected||!remote)return note('请先在手机进入实拍导航')
 try{
  const d=await post('/control',JSON.stringify({id:g.id,source:remote.source,action,target}))
  if(!d.sent)throw Error('手机连接已中断')
  if(target)note('目标已发给手机，正在规划…')
 }catch(e){note(e.message)}
}
function display(img,pose){
 if(photo.width!==img.width||photo.height!==img.height){
  photo.width=img.width;photo.height=img.height;size();renderer.setSize(img.width,img.height,false)
 }
 ctx.drawImage(img,0,0)
 tracked=!!pose;$('ar').hidden=!tracked
 if(!tracked)return
 cam.aspect=img.width/img.height
 cam.fov=360/Math.PI*Math.atan(img.height/(2*pose.focal))
 cam.updateProjectionMatrix();setCamera(pose.M)
}
function disconnected(){
 frozen=connected=tracked=playing=false;remote=null;action()
 $('ar').hidden=mini.hidden=$('eye').hidden=true;$('offline').hidden=false
 status('等待手机连接');note('在手机打开「观看 3DGS 导航」，或直接用录像选点。')
 ctx.fillStyle='#0c2023';ctx.fillRect(0,0,photo.width,photo.height)
 ctx.fillStyle='#8affdb';ctx.font='600 30px system-ui';ctx.textAlign='center'
 ctx.fillText('GS NAV  /  同步控制台',photo.width/2,photo.height/2-18)
 ctx.fillStyle='#cee2df';ctx.font='17px system-ui'
 ctx.fillText('连接后可单击选点、拖框选物体，或点击右上角地图',photo.width/2,photo.height/2+28)
}
async function mirrorLoop(){
 disconnected()
 while(mode==='nav'){
  await new Promise(resolve=>setTimeout(resolve,connected?55:350))
  if(down)continue
  try{
   const m=await post('/mirror',JSON.stringify({id:g.id,source:remote?.source,seq:remote?.seq}))
   if(down||m.same)continue
   if(m.offline){if(connected)disconnected();continue}
   if(frozen&&m.source===remote?.source&&!m.ui.playing)continue
   frozen=false
   const img=new Image();img.src='data:image/jpeg;base64,'+m.jpg;await img.decode()
   if(down||frozen)continue
   connected=true;remote=m
   display(img,m.pose)
   mini.hidden=false;$('offline').hidden=true
   const u=m.ui
   playing=u.playing;path=u.path.map(([x,z])=>new T.Vector3(x,0,z))
   dog.root.position.fromArray(u.pos);dog.root.rotation.y=u.yaw;walk=u.walk
   line.visible=!!path.length;ring.visible=!!path.length;dots.visible=!path.length
   if(path.length){
    replace(line,path.map(p=>p.clone().setY(.02)));ring.position.copy(path.at(-1)).setY(.025)
   }
   $('eye').hidden=!u.eye
   if(u.eye){$('eyeFrame').src=u.eye;$('eyeLabel').textContent=u.eyeText}
   status(tracked?'手机同步  ·  单击 / 拖框选目标  ·  空格定格':'手机同步  ·  等待定位，可点右上角地图')
   action(tracked?u.button:'');note(u.notice);draw()
  }catch(e){disconnected();note(e.message)}
 }
}
let moveViewer
async function initViews(){
 const get=async path=>{
  const r=await fetch('/observer'+path,{headers:{'X-GS':'1'}})
  if(!r.ok)throw Error('读取录像失败，请刷新页面')
  return r
 }
 const d=await (await get('')).json()
 if(d.id!==g.id)throw Error('录像地图已切换')
 views=d.views
 const slider=$('seek');slider.max=views.length-1;slider.hidden=false
 if(params.has('free'))slider.value=0
 const load=async()=>{
  const id=++viewId,i=Number(slider.value)
  const img=await createImageBitmap(await (await get('/'+i)).blob())
  if(id===viewId&&!down){
   display(img,{focal:g.K[0][0],M:views[i]});status('录像视角 '+(i+1)+' / '+views.length+' · 拖动滑块换位置')
  }
  img.close()
 }
 slider.oninput=()=>load().catch(e=>note(e.message))
 await load()
 if(params.has('free')){
  const {createSplats}=await import('./splats.mjs')
  const mesh=createSplats(splats)
  scene.add(mesh);photo.style.visibility='hidden'
  const keys=new Set()
  addEventListener('keydown',e=>keys.add(e.code))
  addEventListener('keyup',e=>keys.delete(e.code))
  addEventListener('blur',()=>keys.clear())
  stage.oncontextmenu=e=>e.preventDefault()
  stage.addEventListener('pointermove',e=>{
   if(!(e.buttons&2))return
   cam.rotateOnWorldAxis(new T.Vector3(0,1,0),-e.movementX*.003)
   cam.rotateX(-e.movementY*.003)
  })
  moveViewer=dt=>{
   const axis=(a,b)=>Number(keys.has('Key'+a))-Number(keys.has('Key'+b))
   cam.translateX(dt*axis('D','A'));cam.translateZ(dt*axis('S','W'))
   cam.position.y+=dt*axis('E','Q')
   cam.updateMatrixWorld();mesh.userData.sort(cam)
   status('WASD 移动 · Q/E 升降 · 右键转向 · 左键选点')
  }
 }
}
if(desk)addEventListener('keydown',e=>{
 if(e.code!=='Space'&&e.code!=='Escape'||e.repeat)return
 e.preventDefault()
 if(!connected||!tracked||down||playing)return
 frozen=e.code==='Space'&&!frozen
 if(frozen){
  status('画面已定格  ·  点击或拖框选目标')
  note('选完自动恢复同步，按空格或 Esc 取消')
 }else status('恢复手机同步')
})
