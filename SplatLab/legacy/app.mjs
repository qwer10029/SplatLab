import * as T from 'three'
import {createDog} from './dog.mjs'
import {scene,dist} from './planner.mjs'
import {controller} from './simulation.mjs'
const $=id=>document.getElementById(id),ctx=$('photo').getContext('2d'),m=$('map').getContext('2d')
const get=async f=>{let r=await fetch(f);if(!r.ok)throw Error('缺少 '+f);return r}
window.onunhandledrejection=e=>$('status').textContent=e.reason.message
const offline=location.hash==='#replay'&&/^\/(today|monday)\//.test(location.pathname)
const data=await (await get(offline?'replay.json':'demo-poses.json')).json()
const field=/^\/(today|monday)\//.test(location.pathname)
const cfg=field?await(await get('config.json')).json():{start:[.136,-.755],goals:[[0,-3.6],[.8,-3],[-.6,-3.9]],scale:158,center:[-20/158,-442/158]}
const {goals,start,scale:S,center:[cx,cz]}=cfg
let live,current=null
if(field){
 document.querySelector('header').insertAdjacentHTML('beforeend','<div><button id="phone">实时相机</button> <button onclick="location.href=\'/today/\'">房间</button> <button onclick="location.href=\'/monday/\'">教室</button></div>')
 const replay=document.createElement('button')
 replay.textContent=offline?'建图视角':'离线重定位'
 window.onhashchange=()=>location.reload()
 replay.onclick=()=>location.hash=offline?'':'replay'
 $('phone').parentNode.prepend(replay)
 if(offline){
  const buttons=$('phone').parentNode.children
  buttons[2].onclick=()=>location.href='/today/#replay'
  buttons[3].onclick=()=>location.href='/monday/#replay'
 }
 $('seek').max=data.views.length-1
 document.querySelector('h1').textContent+=' · '+cfg.name
 ;[...$('goals').children].forEach((b,i)=>b.textContent=cfg.labels[i])
 document.querySelector('main>small').textContent=(offline?'离线独立定位通过 '+data.views.length+'/'+data.total+' 帧 · 仅展示通过校验的帧　/　':'')+'Splat-Plan　/　估计尺度 · 已知机器人位姿 · 手机相机定位与运动仿真独立'
}
const map=scene(await (await get('room.splat')).arrayBuffer(),new Uint8Array(await (await get('semantic.bin')).arrayBuffer()))
const photos=await Promise.all(data.views.map(async(_,i)=>{
 let img=new Image();img.src=(offline?'replay/':'images/')+String(i).padStart(4,'0')+'.jpg';await img.decode();return img
}))
const world=new T.Scene(),cam=new T.PerspectiveCamera(360/Math.PI*Math.atan(225/data.K[0][0]),16/9,.01,30)
const web=new T.WebGLRenderer({alpha:true,antialias:true}),dog=createDog(),light=new T.DirectionalLight(0xffffff,2)
web.setSize(1200,675);dog.root.scale.setScalar(1/3);light.position.set(2,4,2)
const shadow=new T.Mesh(new T.CircleGeometry(.105,40),new T.MeshBasicMaterial({transparent:true,opacity:.35,color:0x13181c}))
shadow.rotation.x=-Math.PI/2
world.add(light,new T.HemisphereLight(0xffffff,0x999999,2),dog.root,shadow)
const xy=([x,z])=>[300+S*(x-cx),348+S*(z-cz)]
const bg=document.createElement('canvas');bg.width=600;bg.height=696
const g=bg.getContext('2d')
g.fillStyle='#08171c';g.fillRect(0,0,600,696)
g.fillStyle='#183138'
for(let i=4;i<600;i+=S/2)g.fillRect(i,0,1,696)
for(let i=0;i<696;i+=S/2)g.fillRect(0,i,600,1)
g.fillStyle='#648da36a'
for(let p of map.dots)g.fillRect(...xy(p),4,4)
g.fillStyle='#ff99585a'
for(let o of map.obs)g.fillRect(...xy(o.p),3,3)
g.fillStyle='#d6ecee';g.font='18px sans-serif';g.fillText('0.5 m',24,647);g.fillRect(24,658,S/2,3)
let route,car,stage=3,playing=false,goal,view=0
function line(c,P,col,width=3,fill=null){
 if(!P.length)return
 c.beginPath();for(let p of P)c.lineTo(...p)
 if(fill){c.closePath();c.fillStyle=fill;c.fill()}
 c.lineJoin='round';c.strokeStyle=col;c.lineWidth=width;c.stroke()
}
function ring(c,p,r,col){
 c.beginPath();c.arc(...p,r,0,7);c.strokeStyle=col;c.lineWidth=4;c.stroke()
}
function project(p,i){
 const [a,b,c]=(live&&current?current.M:data.views[i]).map(r=>r[0]*p[0]+r[2]*p[1]+r[3])
 return c>.05?[600+(live&&current?current.f:1.5*data.K[0][0])*a/c,337.5+(live&&current?current.f:1.5*data.K[1][1])*b/c]:[-9000,-9000]
}
function draw(){
 if(live){}else if($('auto').checked){
  let best=Infinity
  for(let i=0;i<photos.length;i++){
   const [x,y]=project(car.p,i),score=Math.abs(y-467)+.28*Math.abs(x-600)+Math.abs(i-view)*3
   if(score<best){best=score;view=i}
  }
  $('seek').value=view
 }else view=+$('seek').value
 $('frame').textContent='K60　/　'+(view+1)+' · '+photos.length
 if(live)$('frame').textContent=live.label
 if(offline&&!live){
  const i=data.info[view]
  $('frame').textContent='离线重定位 · 帧 '+i.frame+' · '+i.method+' · '+i.inliers+' 内点'
 }
 const [a,b,c]=live&&current?current.M:data.views[view]
 cam.fov=360/Math.PI*Math.atan(337.5/(live&&current?current.f:data.K[1][1]*1.5));cam.updateProjectionMatrix()
 new T.Matrix4().set(...a,...b.map(x=>-x),...c.map(x=>-x),0,0,0,1).invert().decompose(cam.position,cam.quaternion,cam.scale)
 dog.root.position.set(car.p[0],0,car.p[1]);shadow.position.copy(dog.root.position)
 dog.root.rotation.y=-car.yaw;dog.update(car.length*3,playing)
 web.render(world,cam)
 ctx.drawImage(live&&current?current.image:photos[view],0,0,1200,675);m.drawImage(bg,0,0)
 for(let [canvas,fn] of [[ctx,p=>project(p,view)],[m,xy]]){
  if(stage===1||stage===2)for(let cell of route.cells)line(canvas,cell.map(fn),'#69d9ff',2,'#32baff35')
  if(stage===0){
   if(!route.direct){
    canvas.setLineDash([9,8]);line(canvas,[fn(route.path[0]),fn(goal)],'#ff6767',4);canvas.setLineDash([])
   }
   line(canvas,route.raw.map(fn),'#fdcf7c',5)
  }
  if(stage===1)line(canvas,route.path.map(fn),'#ffcf76',4)
  if(stage===2)for(let curve of route.curves){
   line(canvas,curve.map(fn),'#ffc464',2)
   curve.forEach(p=>ring(canvas,fn(p),4,'#ffc464'))
  }
  if(stage>=2){
   line(canvas,route.points.map(fn),'#00252195',9)
   line(canvas,route.points.map(fn),'#63ffcf',5)
   line(canvas,car.trail.map(fn),'#eefcff',4)
  }
  ring(canvas,fn(goal),14,'#ffb644')
 }
 ring(m,xy(car.p),15,'#72ffdc')
 let [x,y]=xy(car.p);line(m,[[x,y],[x+26*Math.cos(car.yaw),y+26*Math.sin(car.yaw)]],'white',5)
 if(live&&live.state!=='ready'){
  ctx.clearRect(0,0,1200,675)
  if(live.frame.image)ctx.drawImage(live.frame.image,0,0)
 }else ctx.drawImage(web.domElement,0,0)
 $('left').textContent='距目标 '+dist(car.p,goal).toFixed(2)+' m'
 $('stats').textContent=map.obs.length.toLocaleString()+' 个障碍高斯　/　'+route.cells.length+' 段走廊　/　已行驶 '+car.length.toFixed(2)+' m'
}
function select(id,k){[...$(id).children].forEach((el,i)=>el.classList.toggle('on',k===i))}
function pause(msg){playing=false;$('run').textContent=car?.done?'重新演示':'开始导航';$('status').textContent=msg}
function show(k){
 stage=k;select('steps',k)
 $('note').textContent=[
 (route.direct?'直线可通行。':'红色虚线不可通行。')+'A* 展开 '+route.count+' 个节点。每条候选边都要通过地面观测和球体与三维高斯椭球的连续碰撞检查。',
 '将搜索路径缩短为 '+route.cells.length+' 段。用碰撞函数的切平面裁剪蓝色区域，机器人中心可在其中通过。',
 '橙点是三次 Bézier 控制点。约束它们留在各自走廊内，并优化接缝切向量，使曲线平滑连接。',
 '机器人根据当前位置和朝向追踪前方 8.5 cm 处的路径点，每步再次检查碰撞。白线记录实际行驶轨迹。'
 ][k];draw()
}
function plan(q,reset=false){
 pause('规划中')
 try{
  let a=map.plan(reset?start:car.p,q)
  a.direct=map.check(a.path[0],q);car=controller(map,a,reset?undefined:car.yaw);route=a;goal=q
  select('goals',goals.indexOf(goal));pause('路线就绪');show(stage)
 }catch(e){pause(e.message);if(!route)throw e}
}
$('map').onclick=e=>{
 const r=e.target.getBoundingClientRect()
 let scale=Math.min(r.width/600,r.height/696)
 plan([((e.clientX-r.left-r.width/2)/scale)/S+cx,((e.clientY-r.top-r.height/2)/scale)/S+cz])
}
;[...$('steps').children].forEach((b,i)=>b.onclick=()=>{pause('查看规划过程');show(i)})
;[...$('goals').children].forEach((b,i)=>b.onclick=()=>plan(goals[i],true))
$('reset').onclick=()=>plan(goal,true)
$('seek').oninput=()=>{$('auto').checked=false;draw()}
$('auto').onchange=draw
$('run').onclick=()=>{
 if(playing)return pause('已暂停')
 if(live&&(!current||live.state!=='ready'))return pause('请等待定位')
 if(car.done)plan(goal,true)
 show(3);playing=true;$('run').textContent='暂停';$('status').textContent='自主跟踪中'
}
function tick(){
 if(!playing)return
 if(live&&live.state!=='ready'){
  $('status').textContent='定位中断 · 已停住，恢复后继续'
  return
 }
 try{car.step();if(car.done)pause('已到达 · 误差 '+(dist(car.p,goal)*100).toFixed(1)+' cm')}
 catch(e){pause(e.message)}
}
plan(goals[0],true)
if(field){
 const {phoneFeed,selectScene}=await import('./live.mjs'),key=location.pathname.startsWith('/monday/')?'classic':'room'
 const button=$('phone')
 button.onclick=async()=>{
  if(!live)try{await selectScene(key)}catch{$('status').textContent='无法连接相机服务';return}
  live?.stop();current=null
  live=live?null:phoneFeed(1200,()=>{
   current=live.state==='ready'?live.frame:null
   if(playing&&live.state==='ready')$('status').textContent='自主跟踪中'
   draw()
  },key)
  button.classList.toggle('on',!!live);button.textContent=live?'返回录像':'实时相机'
  $('seek').disabled=$('auto').disabled=!!live
  if(playing)pause('已切换视角，点击开始导航')
  draw()
 }
 if(location.hash==='#live')button.click()
}
if(location.hash==='#record')window.advance=()=>{tick();tick();tick();draw()}
else setInterval(()=>{if(playing){tick();tick();draw()}},50)
