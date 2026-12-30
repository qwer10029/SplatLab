import {dist} from './planner.mjs'

// Every leg starts at the preceding controller's measured stopping pose, including yaw.
function trace(lab,stops,centre,heading){
 const legs=[]
 let angle=0,prev
 let car=heading==null?undefined:{yaw:heading,length:0}
 for(let i=0;i<stops.length-1;i++){
  const leg=lab.run(car?.p??stops[0],stops[i+1],car)
  car=leg.log.drive.at(-1)
  if(dist(car.p,stops[i+1])>=.018||leg.minK<=1.00001||leg.compare().risks)
    throw Error('这组起点和转角未通过机身复验')
  // The driven path must circle the desks once, even if a waypoint detours.
  for(const {p} of leg.log.drive){
   const a=Math.atan2(p[1]-centre[1],p[0]-centre[0])
   if(prev!=null)angle+=Math.atan2(Math.sin(a-prev),Math.cos(a-prev))
   prev=a
  }
  leg.lap=legs;leg.leg=i
  legs.push(leg)
 }
 if(Math.abs(Math.abs(angle)-2*Math.PI)>.05)throw Error('路线未能绕过中央桌排一整圈')
 return legs[0]
}

export function corners(cfg){return [cfg.start,cfg.goals[1],cfg.goals[0],cfg.goals[2]]}

export function buildTour(lab,cfg,reference,view){
 const gates=corners(cfg),old=[...lab.world.virtuals]
 const centre=[0,1].map(i=>gates.reduce((n,p)=>n+p[i]/gates.length,0))
 lab.world.clearVirtualObstacle(0)
 try{
  if(!view)return trace(lab,[...gates,gates[0]],centre)
  const candidates=[]
  function add(p,leg,yaw,offset=0){
   const xy=view.project(p,.08),ground=view.project(p,0),head=view.project(p,.15)
   if(!xy||!head||!ground||[xy,head,ground].some(([u,v])=>u<75||u>885||v<55||v>485))return
   if(!lab.world.check(p,p))return
   candidates.push({p,leg,yaw,cost:Math.hypot(xy[0]-480,xy[1]-285)+offset})
  }
  for(const leg of reference.lap){
   for(let i=0;i<leg.log.drive.length;i+=9){
    const {p,yaw}=leg.log.drive[i]
    add(p,leg.leg,yaw)
   }
  }
  // A camera can be pointed at the edge of an aisle. Try visible, depth-checked
  // ground rays as well as positions already on the validated loop.
  for(const v of [.56,.42,.71,.29,.80,.86])for(const u of [.5,.44,.56,.38,.62,.25,.75,.14,.86]){
   const p=view.ground(u,v)
   if(!p)continue
   let min=Infinity,leg,yaw
   for(const l of reference.lap)for(let j=0;j<l.log.drive.length;j+=10){
    const e=l.log.drive[j],d=dist(p,e.p)
    if(d<min){min=d;leg=l.leg;yaw=e.yaw}
   }
   if(min<.92)add(p,leg,yaw,45+min*130)
  }
  const tried=[]
  for(const {p,leg,yaw} of candidates.sort((a,b)=>a.cost-b.cost)){
   if(tried.some(q=>dist(q,p)<.10))continue
   tried.push(p)
   const points=Array.from({length:4},(_,i)=>gates[(i+leg+1)%4])
   if(dist(points[0],p)<.22)points.shift()
   if(dist(points.at(-1),p)<.22)points.pop()
   try{
    const tour=trace(lab,[p,...points,p],centre,yaw)
    const length=tour.lap.at(-1).log.drive.at(-1).length
    if(length>13&&length<21)return tour
   }catch{}
   if(tried.length>=8)break
  }
  throw Error('未找到可见的环线起点，请对准过道中央后点「镜头内起跑」')
 }catch(error){
  for(const o of old)lab.world.addVirtualObstacle(...o.p,Math.sqrt(o.V[0]),Math.sqrt(o.V[2]))
  throw error
 }
}

export function drawTour(ctx,xy,r){
 if(!r.lap)return
 ctx.save()
 ctx.lineCap='round';ctx.lineJoin='round'
 for(const part of r.lap){
  if(part===r)continue
  ctx.beginPath()
  const upcoming=part.leg>r.leg
  for(const p of upcoming?part.points:part.log.drive.map(s=>s.p))ctx.lineTo(...xy(p))
  ctx.strokeStyle=upcoming?'#59f1c1d9':'#f5f9ffdf';ctx.lineWidth=5
  ctx.setLineDash(upcoming?[12,10]:[]);ctx.stroke()
 }
 ctx.restore()
}

export function updateTour(r,s,e,done,playing,$){
 const active=!!r.lap
 $('lap').classList.toggle('on',active)
 $('lap').setAttribute('aria-pressed',active)
 if(!active)return
 const more=r.leg+1<r.lap.length
 const total=r.lap.at(-1).log.drive.at(-1).length
 if(s===6){
  $('title').textContent='绕行一圈　'+(1+r.leg)+' / '+r.lap.length+' 段'
  if(done&&!more){
   $('detail').textContent='完成一圈，共行驶 '+e.length.toFixed(2)+' m。仿真停车位置距起点 '+(100*dist(e.p,r.end)).toFixed(2)+' cm。'
  }else{
   $('detail').textContent='已走 '+e.length.toFixed(2)+' / '+total.toFixed(2)+' m　距本段目标 '+dist(e.p,r.end).toFixed(2)+' m'
  }
  if(done&&more){
   $('detail').textContent='已到达本段目标，已走 '+e.length.toFixed(2)+' / '+total.toFixed(2)+' m。'
   $('play').textContent=playing?'Ⅱ 暂停':'▶ 下一段'
   $('next').disabled=false
  }
 }
}
