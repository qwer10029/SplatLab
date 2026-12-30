import {bezier,add,mul,mix,sub,dot,norm,R} from './planner.mjs'
export const mint='#59f1c1',blue='#62c4ff',gold='#ffca6e',red='#ff756d',white='#f4f7ff',purple='#bf9bff'
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
export function viewport(world,r,full,cfg){
 const W=1200,H=744,grid=document.createElement('canvas')
 grid.width=W;grid.height=H
 let [x,z]=cfg.center,S=cfg.scale
 if(!full){
  const pts=[...r.raw,...r.obstacles.map(o=>o.p)],X=pts.map(p=>p[0]),Z=pts.map(p=>p[1])
  x=(Math.min(...X)+Math.max(...X))/2;z=(Math.min(...Z)+Math.max(...Z))/2
  S=Math.min(W/(Math.max(...X)-Math.min(...X)+1.18),H/(Math.max(...Z)-Math.min(...Z)+1.08))
 }else S*=1.04
 const xy=([a,b])=>[W/2+(a-x)*S,H/2+(b-z)*S]
 const inverse=(u,v)=>[x+(u-.5)*W/S,z+(v-.5)*H/S]
 const g=grid.getContext('2d')
 function base(floor,obs){
  g.fillStyle='#091420';g.fillRect(0,0,W,H)
  for(let i=-25;i<26;i++){
   g.fillStyle='#192d3e';g.fillRect(xy([i/2,0])[0],0,1,H);g.fillRect(0,xy([0,i/2])[1],W,1)
  }
  g.fillStyle='#6087ac77'
  for(let i=0;i<floor;i++)g.fillRect(...xy(world.dots[i]),4,4)
  g.fillStyle='#ef946a99'
  for(let i=0;i<obs;i++)g.fillRect(...xy(world.obs[i].p),4,4)
  g.fillStyle=white;g.fillRect(30,H-28,S/2,3);g.font='20px monospace';g.fillText('0.5 m',30,H-38)
 }
 let last=-1
 return {xy,inverse,paint(ctx,step){
  const n=step?.read??Infinity
  if(n!==last){base(step?.floor??world.dots.length,step?.obs??world.obs.length-world.virtuals.length);last=n}
  ctx.drawImage(grid,0,0)
 }}
}
export function focus(r,s,e){
 if(s===1)return e.n.p
 if(s===2)return mix(r.raw[e.i],r.raw[e.j],e.t??.5)
 if(s===3)return mix(r.path[e.segment],r.path[e.segment+1],e.t??.5)
 if(s===4)return r.path[Math.floor(r.path.length/2)]
 if(s===5)return r.points[e.i]
 return e.p||r.start
}
// Both panels consume the same world-space primitives. Only their projection differs.
export function paint(ctx,xy,r,s,i,e,top){
 const line=(P,color,width=4,fill=null,dash=[])=>{
  ctx.beginPath();let pen=false
  for(const p of P){
   const q=xy(p)
   if(!q){pen=false;if(fill)return;continue}
   if(pen)ctx.lineTo(...q);else ctx.moveTo(...q)
   pen=true
  }
  if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
  ctx.setLineDash(dash);ctx.lineWidth=width;ctx.lineJoin='round';ctx.strokeStyle=color;ctx.stroke();ctx.setLineDash([])
 }
 const dotAt=(p,c,size=6,ring=false)=>{
  const q=xy(p);if(!q)return
  ctx.beginPath();ctx.arc(...q,size,0,Math.PI*2)
  if(ring){ctx.strokeStyle=c;ctx.lineWidth=4;ctx.stroke()}else{ctx.fillStyle=c;ctx.fill()}
 }
 const circle=(p,r,c)=>line(series(49,j=>add(p,[Math.cos(j*Math.PI/24),Math.sin(j*Math.PI/24)],r)),c,3)
 function obstacle(o){
  // Orthographic projection of the actual 3D confidence ellipsoid.
  const cov=(a,b)=>o.U.reduce((v,u,k)=>v+u[a]*u[b]*o.V[k],0)
  const l=Math.sqrt(Math.max(0,cov(0,0)))||1e-9,b=cov(0,2)/l,d=Math.sqrt(Math.max(0,cov(2,2)-b*b))
  line(series(49,j=>{let t=j*Math.PI/24;return add(o.p,[l*Math.cos(t),b*Math.cos(t)+d*Math.sin(t)])}),red,4,'#ff705655')
  dotAt(o.p,red,11,true)

 }
 const cell=P=>line(P,blue,3,'#42b9ff25')
 if(s===1){
  const pending=new Map()
  for(let j=0;j<=i;j++){
   const a=r.log.search[j];pending.delete(a.n.p.map(x=>x.toFixed(4)).join())
   dotAt(a.n.p,'#5fa2ffac',top?7:4)
   for(const edge of a.edges)if(edge.ok)pending.set(edge.q.map(x=>x.toFixed(4)).join(),edge.q)
  }
  for(const q of pending.values())dotAt(q,purple,5)
  const P=[]
  for(let n=e.n;n;n=n.prev)P.unshift(n.p)
  line(e.finish?r.raw:P,mint,6)
  for(const edge of e.edges){
   line([e.n.p,edge.q],edge.ok?gold:red,4);dotAt(edge.q,edge.ok?gold:red)
  }
  dotAt(e.n.p,white,10,true)
 }
 if(s===2){
  line(r.raw,'#899bb7',3,null,[8,6]);line(r.path.slice(0,e.kept),mint,6)
  const a=r.raw[e.i],b=r.raw[e.j]
  line([a,b],e.ok?mint:red,5,null,e.ok?[]:[12,7])
  if(e.gap)dotAt(e.gap,red,13,true)
  if(e.o){obstacle(e.o);circle(mix(a,b,e.t),R,gold)}
  dotAt(b,white)
 }
 if(s===3){
  line(r.path,gold,4)
  r.cells.slice(0,e.segment).forEach(cell)
  if(e.before)line(e.before,red,2,'#fb755029')
  cell(e.poly)
  if(e.o){
   obstacle(e.o)
   const a=r.path[e.segment],b=r.path[e.segment+1],p=mix(a,b,e.t)
   circle(p,R,gold)
   const n=mul(e.g,1/norm(e.g)),u=add(p,n,e.limit/norm(e.g)-dot(n,p)),v=[-n[1],n[0]]
   line([add(u,v,-.54),add(u,v,.54)],red,4,null,[10,6])
   line([u,add(u,n,.1)],white,4)
  }
 }
 if(s===4){
  r.cells.forEach(cell)
  for(const c of e){
   line(c,gold,3,null,[7,5])
   line(series(61,j=>bezier(c,j/60)),mint,6)
   for(const p of c)dotAt(p,gold,6)
  }
 }
 if(s===5){
  line(r.points,'#768da7',4);line(r.points.slice(0,e.i+1),mint,6)
  const p=r.points[e.i];circle(p,R,gold);dotAt(p,white)
  if(e.o)obstacle(e.o)
 }
 if(s===6){
  if(r.before&&!r.cmp)line(r.before,'#c7cedcce',4,null,[10,8])
  line(r.points,'#102231b0',10);line(r.points,mint,6)
  line(r.log.drive.slice(0,i+1).map(a=>a.p),white,5)
  if(e.look)dotAt(e.look,gold,7)
  if(top){
   if(r.cmp){
    const {ends,ok}=r.cmp.body[i]
    for(const p of ends)circle(p,R,ok?purple:red)
   }
   circle(e.p,R,white)
   const u=[Math.cos(e.yaw),Math.sin(e.yaw)],v=[-u[1],u[0]]
   line([add(e.p,u,.085),add(add(e.p,u,-.05),v,.045),add(add(e.p,u,-.05),v,-.045)],white,2,white)
  }
 }
 if(r.cmp){
  const {points,unsafe}=r.cmp
  line(r.points,mint,6);line(points,gold,4,null,[10,7])
  for(const j of unsafe)line([points[j-1],points[j]],red,8)
 }
 if(top)r.obstacles.forEach(obstacle)
 dotAt(r.start,mint,11,true)
 if(r.start!==r.end){dotAt(r.end,gold,14,true);dotAt(r.end,gold,4)}
 if(top)for(const [p,name,c] of [[r.start,'起点',mint],[r.end,'终点',gold]]){
  if(p===r.start&&c===gold)continue
  const [x,y]=xy(p)
  ctx.font='bold 21px Microsoft YaHei';ctx.fillStyle='#081422e8';ctx.fillRect(x-29,y+19,58,32)
  ctx.fillStyle=c;ctx.fillText(name,x-21,y+43)
 }
}
