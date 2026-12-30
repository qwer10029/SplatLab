import {buildTour,drawTour,updateTour} from './tour.mjs'
import {prepare,Timeline} from './simulation.mjs'
import {viewport,paint} from './draw.mjs'
import {names,describe,stats} from './notes.mjs'
import {camera} from './camera.mjs'
const $=s=>document.getElementById(s)
const request=new URLSearchParams(location.search).get('scene')
const scenes=['room','class','classic']
const key=scenes.includes(request)?request:'class',isLoop=key==='class'
const load=async path=>{
 const res=await fetch(key+'/'+path)
 if(!res.ok)throw Error('无法加载 '+path)
 return path.endsWith('.json')?res.json():res.arrayBuffer()
}
window.onhashchange=()=>location.reload()
window.onunhandledrejection=e=>$('detail').textContent=e.reason.message
const [cfg,buf,labels,meta]=await Promise.all(['config.json','room.splat','semantic.bin','poses.json'].map(load))
const lab=prepare(buf,new Uint8Array(labels))
const field=location.pathname.startsWith('/studio/'),liveFirst=field&&location.hash==='#live'
const ctx=$('map').getContext('2d'),photo=camera(key,meta,$('photo').getContext('2d'),$('camera'),$('follow'))
if(!liveFirst)await photo.load()
const controls=(parent,list,click)=>list.map((label,j)=>{
 const button=document.createElement('button');button.innerHTML=label
 button.onclick=()=>click(j);$(parent).append(button);return button
})
const active=(buttons,k)=>buttons.forEach((b,j)=>b.classList.toggle('on',j===k))
active([...$('scenes').children],scenes.indexOf(key))
let r,stages,time,space,live,last=0,playing=false,full=isLoop,message=''
let autoAnchor=false,anchorBusy=false,anchorTry=0,reference
$('lap').hidden=!isLoop
$('fit').textContent=full?'特写':'全图'
document.querySelector('main').classList.toggle('loop',isLoop)
const tabs=controls('steps',names.map((name,i)=>'<em>0'+(i+1)+'</em><span>'+name.slice(0,-2)+'</span>'+name.slice(-2)),i=>seek(i,0))
let mode=1,hover,pressed
const modes=controls('modes',['设起点','设终点','放障碍'],setMode)
function setMode(k){
 mode=k;active(modes,k)
 modes.forEach((b,j)=>b.setAttribute('aria-pressed',j===k))
 message='';$('overlay').checked=true
 render()
}
const goals=controls('goals',cfg.labels,i=>{
 $('follow').checked=true
 autoAnchor=false
 plan(()=>lab.reset(cfg.start,cfg.goals[i]))
 setMode(1)
})
const blocked=()=>live&&live.state!=='ready'
function render(){
 const {stage:s,index:i}=time,events=stages[s]
 let e=events[i]
 $('inspect').hidden=!e.iterations
 if(e.iterations){
  const j=+$('bisect').value,b=e.iterations[j-1]
  $('kv').textContent=j+'/18　s = '+b.s.toFixed(5)+'　K = '+b.k.toFixed(5)
  e={...e,t:b.t}
 }else $('bisect').value=18
 active(tabs,s)
 $('num').textContent=(i+1)+' / '+events.length
 $('scrub').max=events.length-1;$('scrub').value=i
 $('play').textContent=playing?'Ⅱ 暂停':time.done?'↻ 重播':'▶ 播放'
 $('prev').disabled=!s&&!i;$('next').disabled=time.done
 space.paint(ctx,s===0?e:null)
 if(s===6&&!r.cmp)drawTour(ctx,space.xy,r)
 paint(ctx,space.xy,r,s,i,e,true)
 const info=photo(r,s,i,e,playing&&!blocked(),live?.frame,$('depth').checked,$('overlay').checked)
 const ready=live&&!blocked()
 $('anchor').hidden=!live||!isLoop
 $('anchor').disabled=!ready||anchorBusy
 if(ready){
  if(autoAnchor&&performance.now()>anchorTry&&!anchorBusy){
   anchorBusy=true
   queueMicrotask(()=>{
    try{if(live&&!blocked()&&autoAnchor)beginTour(false,true)}
    finally{anchorBusy=false;$('anchor').disabled=!!blocked()}
   })
  }
  if(!autoAnchor)live.publish(r,s,e,playing,$('overlay').checked,$('depth').checked)
 }
 if(live&&!$('phone').disabled)$('phone').textContent=live.state==='mismatch'?'重新连接':'返回录像'
 $('pose').textContent=live?.label??('帧 '+info.frame+' · '+info.inliers+' 内点')
 $('source').textContent=live?'手机实拍':'实拍回放'
 $('pose').classList.toggle('warn',!!blocked())
 $('camNo').textContent=live?'USB':(Number($('camera').value)+1)+' / '+meta.views.length
 $('depth').disabled=!photo.occlusion||!!live&&!$('overlay').checked
 $('example').hidden=!!live||!cfg.example||!photo.occlusion
 hint()
 const {input,output,detail,legend}=describe(r,s,i,e,i===events.length-1,r.cmp)
 $('title').textContent=names[s]+'　'+(s+1)+' / '+names.length
 $('io').innerHTML='<b>输入</b>'+input+'<br><b>输出</b>'+output
 $('detail').textContent=r.start===r.end?'已选起点，请点击地面选择终点。':detail;$('legend').innerHTML=legend
 const bad=r.cmp?.unsafe.length,summary=r.cmp?'无约束平滑 · '+bad+' / '+(r.points.length-1)+' 条弦未通过复验　·　前后双球 '+r.cmp.risks+' / '+r.cmp.body.length+' 步未通过':
  r.before?'已放置 '+r.obstacles.length+' 个虚拟障碍，灰色虚线为原路线。':cfg.name+' · '+(live?'USB 相机':'重定位通过 '+meta.views.length+'/'+meta.total+' 帧')+' · 估计尺度 · 仿真位姿'
 $('status').textContent=message||live?.notice||(blocked()?'等待手机定位，仿真已暂停。仍可在俯视图选点。':summary)
 $('status').classList.toggle('bad',!!message)
 $('status').classList.toggle('warn',!message&&(!!bad||!!r.cmp?.risks||!!blocked()))
 updateTour(r,s,e,time.done,playing,$)
 if(!message&&!blocked()&&s===6&&!r.cmp&&r.lap){
  const length=r.lap.at(-1).log.drive.at(-1).length
  $('status').textContent='教室环线 · '+length.toFixed(2)+' m · 第 '+(r.leg+1)+' / '+r.lap.length+' 段 · '+(live?'手机实拍 · 请跟随机器狗移动镜头':'仿真位姿 · 自动衔接下一段')
 }
 if(ready&&s===6&&$('overlay').checked&&!autoAnchor&&!message){
  const q=photo.project(e.p,.08,false)
  if(!q||q[0]<0||q[0]>960||q[1]<0||q[1]>540){
   const direction=!q?'后方':q[0]<0?'左侧':q[0]>960?'右侧':q[1]<0?'上方':'下方'
   $('status').textContent='机器狗在画面'+direction+'，请移动镜头跟随。'+(isLoop?'点「镜头内起跑」可从当前视野重新规划。':'')
   $('status').classList.add('warn')
  }
 }
}
function plan(compute,resume=false,edit=false){
 try{
  const next=compute()
  if(r?.cmp&&resume)next.cmp=next.compare()
  r=next;message='';playing=resume&&playing
  stages=Object.values(r.log);time=new Timeline(stages.map(a=>a.length)).seek(6,0)
  if(time.done)playing=false
  if(!edit||[...r.raw,...r.obstacles.map(o=>o.p)].some(p=>{
   const [x,y]=space.xy(p);return x<30||x>1170||y<30||y>714
  }))space=viewport(lab.world,r,full,cfg)
  active(goals,r.lap?-1:cfg.goals.indexOf(r.end))
  $('undo').disabled=$('clear').disabled=!r.obstacles.length
  $('clear').textContent='清空障碍'+(r.obstacles.length?' '+r.obstacles.length:'')
  $('overlay').checked=true
  $('compare').classList.toggle('on',!!r.cmp)
  $('stats').textContent=stats(r)
  $('margin').textContent='最小 K* '+r.minK.toFixed(4)
 }catch(err){
  if(!time)throw err
  playing=false;message=err.message+'，已保留原路线'
 }
 render();last=performance.now()
}
function position(obstacle=false){return time.stage===6&&!(obstacle&&time.done)?time.index:0}
$('virtual').onclick=()=>plan(()=>lab.place(r,position(true)),true,true)
$('undo').onclick=$('clear').onclick=ev=>{
 const car=r.log.drive[position(true)],keep=ev.target===$('undo')?r.obstacles.length-1:0
 plan(()=>lab.reset(car.p,r.end,car,keep),true,true)
}
$('compare').onclick=()=>{
 r.cmp=r.cmp?null:r.compare();message=''
 $('compare').classList.toggle('on',!!r.cmp)
 if(time.stage<4)time.seek(6,0)
 render()
}
$('margin').onclick=()=>seek(5,r.critical-1)
$('example').onclick=()=>{
 const {goal,frame,step}=cfg.example
 $('camera').value=meta.info.findIndex(e=>e.frame===frame)
 $('follow').checked=false;$('depth').checked=true
 plan(()=>lab.reset(cfg.start,cfg.goals[goal]))
 setMode(1);seek(6,step-1)
}
function seek(s,i){message='';playing=false;time.seek(s,i);render()}
function beginTour(play,fromCamera=false){
 if(fromCamera&&blocked())return
 const wasAuto=autoAnchor
 autoAnchor=false
 full=true;$('fit').textContent='特写';$('follow').checked=true
 plan(()=>buildTour(lab,cfg,reference,fromCamera?photo:null))
 if(message){
  if(wasAuto){autoAnchor=true;anchorTry=performance.now()+1500}
  return
 }
 if(!fromCamera)reference=r
 setMode(1);playing=play;last=performance.now();render()
}
function nextLeg(resume){
 const next=r.lap[r.leg+1]
 plan(()=>next)
 if(!message)playing=resume
 last=performance.now();render()
}
const moreLegs=()=>r.lap&&r.leg+1<r.lap.length
$('anchor').onclick=()=>beginTour(false,true)
$('lap').onclick=()=>{
 if(live&&blocked()){autoAnchor=true;anchorTry=0;playing=false;message='';render();return}
 beginTour(true,!!live)
}
function move(d){
 if(d===1&&time.done&&moreLegs())return nextLeg(false)
 message='';playing=false;time.move(d);render()}
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1)
$('scrub').oninput=()=>seek(time.stage,+$('scrub').value)
$('bisect').oninput=()=>{playing=false;render()}
$('fit').onclick=()=>{
 full=!full;space=viewport(lab.world,r,full,cfg)
 $('fit').textContent=full?'特写':'全图';render()
}
function point(ev){
 const box=ev.target.getBoundingClientRect(),u=(ev.clientX-box.left)/box.width,v=(ev.clientY-box.top)/box.height
 return ev.target===$('map')?space.inverse(u,v):blocked()?null:photo.ground(u,v)
}
function hint(){
 let label=['点击地图或实拍地面设置起点','点击地图或实拍地面设置终点','点击地面连续放置，可随时撤销'][mode]
 if(hover){
  const p=point(hover),err=!p?'请点选已定位的可见地面':mode===2?lab.obstacleError(r,position(true),p):!lab.world.check(p,p)&&'此处没有可通行地面'
  hover.target.style.cursor=err?'not-allowed':'crosshair'
  label=err||modes[mode].textContent+' · ('+p.map(v=>v.toFixed(2)).join(', ')+') m'
 }
 $('tip').textContent=label
}
for(const canvas of [$('map'),$('photo')]){
 canvas.onpointermove=e=>{if(e.pointerType==='mouse'){hover=e;hint()}}
 canvas.onpointerleave=()=>{hover=null;hint()}
 canvas.onpointerdown=e=>{pressed={canvas,p:point(e)}}
}
$('map').onclick=$('photo').onclick=ev=>{
 const target=pressed?.canvas===ev.target?pressed.p:point(ev)
 pressed=hover=null;autoAnchor=false
 plan(()=>{
  const image=ev.target===$('photo')
  if(image&&blocked())throw Error('请等待手机重新定位，或点击俯视图')
  if(!target)throw Error('请点选画面中可见的地面')
  if(image&&!live)$('follow').checked=false
  if(mode===2)return lab.place(r,position(true),target)
  if(mode===0){
   try{return lab.run(target,r.end)}
   catch{return lab.run(target,target)}
  }
  const car=r.log.drive[position()]
  return lab.run(car.p,target,car)
 },mode!==0,true)
 if(!message&&mode===0)setMode(1)
}
$('overlay').onchange=$('depth').onchange=$('follow').onchange=render
$('camera').oninput=()=>{$('follow').checked=false;render()}
$('play').onclick=()=>{
 message=''
 if(autoAnchor&&live&&!blocked())return beginTour(true,true)
 if(time.done&&r.lap){
  if(moreLegs())return nextLeg(true)
  return beginTour(true,!!live)
 }
 if(time.done)time.seek(6,0)
 playing=!playing;last=performance.now();$('bisect').value=18;render()
}
$('restart').onclick=()=>{seek(0,0);$('play').click()}
document.onkeydown=e=>{
 if(e.target.matches('select,input'))return
 if(['ArrowLeft','ArrowRight','Space'].includes(e.code)){
  e.preventDefault()
  if(e.code==='Space')$('play').click();else move(e.code==='ArrowLeft'?-1:1)
 }
}
function loop(now){
 if(playing&&!blocked()){
  const s=time.stage
  const step=Math.max(16,[2300,5500,3500,4500,3000,3400,8500][s]/stages[s].length)/Number($('speed').value)
  if(now-last>=step){
   const n=Math.min(8,Math.floor((now-last)/step),stages[s].length-time.index)
   time.move(n);last=Math.max(last+n*step,now-100)
   if(time.done&&moreLegs())nextLeg(true)
   else{
    if(time.done)playing=false
    render()
   }
  }
 }else last=now
 requestAnimationFrame(loop)
}
if(field){
 const {phoneFeed,selectScene}=await import('./live.mjs'),button=$('phone')
 button.hidden=false
 button.onclick=async()=>{
  const connect=!live||live.state==='mismatch'
  button.disabled=true;button.textContent=connect?'连接手机…':'加载录像…'
  message=''
  try{
   if(connect){
    await selectScene(key)
    autoAnchor=isLoop;anchorTry=0
    live?.stop();live=phoneFeed(960,render,key)
   }else{
    await photo.load()
    autoAnchor=false;live.stop();live=null
   }
  }catch(err){
   message=connect?(err.message.includes('地图版本')?err.message:'无法连接手机服务，请检查 Field.cmd 后重试'):'无法加载录像，请重试'
   if(!live)await photo.load()
  }finally{button.disabled=false}
  const hash=live?'#live':''
  history.replaceState(null,'',location.pathname+location.search+hash)
  for(const a of $('scenes').children)a.hash=hash
  document.querySelector('main').classList.toggle('live',!!live)
  $('overlay').checked=true
  $('camera').disabled=$('follow').disabled=!!live
  button.textContent=live?'返回录像':'手机实时';button.classList.toggle('on',!!live)
  playing=false
  if(time)live&&connect?setMode(isLoop?1:0):render()
 }
 if(liveFirst)await button.onclick()
}
if(cfg.example&&location.hash==='#occlusion')$('example').click()
else{
 if(isLoop){
  const needAnchor=autoAnchor
  beginTour(false)
  autoAnchor=needAnchor
 }else plan(()=>lab.run(cfg.start,cfg.goals[0]))
 setMode(liveFirst&&!isLoop?0:1)
}
requestAnimationFrame(loop)
