import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {prepare,Timeline,controller} from '../src/simulation.mjs'
import {dot,dist,sub,R,H,oracle,scene} from '../src/planner.mjs'
import {Gate} from '../src/live.mjs'
import {buildTour} from '../src/tour.mjs'

const g=new Gate()
for(const [now,stamp,valid,state] of [
 [2000,100,false,'waiting'],[2100,2100,true,'ready'],
 [2400,2350,false,'hold'],[2700,2650,true,'ready'],
 [3800,2650,true,'ready'],[3900,2650,true,'lost'],
 [4000,4000,true,'lost'],[4050,4000,true,'lost'],
 [4100,4100,false,'lost'],[4200,4200,true,'lost'],
 [4300,4300,true,'ready'],[6700,4400,true,'lost'],
 [6800,6800,true,'lost'],[6900,6900,true,'ready']
])assert.equal(g.update(now,stamp,valid),state,'time '+now)
console.log('freshness, duplicates, recovery OK')

for(const lengths of [[],[0],[-1],[1.5],['2'],null])assert.throws(()=>new Timeline(lengths),TypeError)
const sizes=[1,2,3],t=new Timeline(sizes)
sizes[0]=99
for(const [delta,stage,index] of [[-5,0,0],[1,1,0],[2,2,0],[9,2,2],[-3,1,1],[-3,0,0]]){
 t.move(delta)
 assert.deepEqual([t.stage,t.index,t.done],[stage,index,stage===2&&index===2])
}
assert(t.seek(9,9).done)
assert.equal(t.seek(-1,-1).index,0)

function mapWithFloor(){
 const dots=[]
 for(let x=-1.6;x<=1.601;x+=.16)for(let z=-1.6;z<=1.601;z+=.16)dots.push([x,z])
 const buf=new ArrayBuffer(dots.length*32),f=new Float32Array(buf),b=new Uint8Array(buf)
 dots.forEach(([x,z],i)=>{f[i*8]=x;f[i*8+2]=z;b[i*32+27]=255})
 return scene(buf,Uint8Array.from({length:dots.length},()=>1))
}
const w=mapWithFloor(),s=[-.96,0],goal=[.96,0]
const base=w.plan(s,goal)
for(const args of [[NaN,0],[0,Infinity],[0,0,0],[0,0,-1]])assert.throws(()=>w.addVirtualObstacle(...args))
for(const [x,z,risk] of [[0,0,false],[.52,0,true],[0,1.2,false]]){
 const o=w.addVirtualObstacle(x,z,.2,.2)
 assert.equal(o.y,H);assert.equal(o.r,R+.2)
 const extra=w.addVirtualObstacle(x+.05,z)
 assert.deepEqual(w.virtuals,[o,extra])
 w.clearVirtualObstacle(1)
 assert.deepEqual(w.virtuals,[o]);assert.deepEqual(w.obs,[o])
 assert(!w.check(o.p,o.p))
 assert.equal(w.check(s,goal),z>0)
 const route=w.plan(s,goal,()=>{}),cmp=route.compare()
 const k=Math.min(...route.points.slice(1).map((p,j)=>oracle(o,route.points[j],p).k))
 assert(k>1&&Math.abs(route.minK-k)<1e-7)
 assert.equal(cmp.unsafe.length>0,risk)
 assert(cmp.unsafe.every(j=>!w.check(cmp.points[j-1],cmp.points[j])))
 w.clearVirtualObstacle();w.clearVirtualObstacle()
 assert(!w.virtuals.length&&!w.obs.length&&w.check(s,goal))
 assert.deepEqual(w.plan(s,goal).path,base.path)
}
console.log('Virtual obstacle, exact minimum and unconstrained comparison OK')

function checkTour(lab,cfg,meta,depths){
 const verify=first=>{
  const {lap}=first
  assert([4,5].includes(lap.length))
  let stop,steps=0
  for(const [j,leg] of lap.entries()){
   assert.equal(leg.leg,j)
   const {drive}=leg.log
   assert(leg.minK>1.00001)
   assert.equal(leg.compare().risks,0)
   if(stop)for(const k of ['p','yaw','length'])assert.deepEqual(drive[0][k],stop[k])
   for(let i=1;i<drive.length;i++)assert(lab.world.check(drive[i-1].p,drive[i].p))
   stop=drive.at(-1);steps+=drive.length
   assert(dist(stop.p,leg.end)<.018)
  }
  assert(dist(stop.p,first.start)<.018)
  assert(stop.length>13&&stop.length<21&&steps>1400)
  return stop.length
 }
 const ref=buildTour(lab,cfg)
 assert.equal(ref.lap.length,4)
 const len=verify(ref)
 assert(len>16.5&&len<16.7)
 assert.deepEqual(ref.lap.map(r=>r.end),[cfg.goals[1],cfg.goals[0],cfg.goals[2],cfg.start])
 // Use real replay cameras, including the measured depth mask. Independently
 // solve the two projection equations at y=0 to test off-route floor points.
 const {views,K}=meta,indices=process.argv.includes('--all-views')?views.map((_,j)=>j):[10,25,30,63,95,137,154]
 assert.equal(depths.length,views.length*320*180)
 for(const j of indices){
  const M=views[j],fx=1.2*K[0][0],fy=1.2*K[1][1],cx=1.2*K[0][2],cy=1.2*K[1][2]
  const project=([x,z],h=0)=>{
   const [a,b,d]=M.map(r=>r[0]*x+r[1]*h+r[2]*z+r[3])
   if(d<=.1)return null
   const u=cx+fx*a/d,v=cy+fy*b/d
   if(u<0||u>=960||v<0||v>=540)return null
   const depth=depths[j*320*180+Math.floor(v/3)*320+Math.floor(u/3)]
   return depth&&depth*.025+.055<d?null:[u,v]
  }
  const ground=(u,v)=>{
   const [a,b,c]=M,L=a.map((x,i)=>x-c[i]*(u*960-cx)/fx),T=b.map((x,i)=>x-c[i]*(v*540-cy)/fy)
   const d=L[0]*T[2]-L[2]*T[0]
   if(Math.abs(d)<1e-9)return null
   const p=[(L[2]*T[3]-T[2]*L[3])/d,(L[3]*T[0]-T[3]*L[0])/d]
   return project(p)?p:null
  }
  const tour=buildTour(lab,cfg,ref,{project,ground})
  verify(tour)
  for(const h of [0,.08,.15]){
   const [u,v]=project(tour.start,h)
   assert(u>=75&&u<=885&&v>=55&&v<=485)
  }
 }
 const obstacle=lab.world.addVirtualObstacle(...cfg.start)
 const blank={project:()=>null,ground:()=>null}
 assert.throws(()=>buildTour(lab,cfg,ref,blank),/未找到可见/)
 assert.deepEqual(lab.world.virtuals,[obstacle])
 lab.world.clearVirtualObstacle()
 console.log('Loop',len.toFixed(3),'m, connected turns and camera starts',indices.length,'OK')
}

for(const id of ['162144','204032','204032-loop']){
 const read=f=>readFileSync(new URL('../../local/video-'+id+'/'+f,import.meta.url))
 const lab=prepare(read('room.splat').buffer,read('semantic.bin'))
 const cfg=JSON.parse(read('config.json')),meta=JSON.parse(read('replay/poses.json'))
 const {start,goals}=cfg,{views,info,total,excluded}=meta
 if(id==='204032-loop')checkTour(lab,cfg,meta,read('replay/depth.bin'))
 assert.equal(views.length+excluded.length,total)
 assert.equal(views.length,info.length)
 assert.throws(()=>lab.run(start,[99,99]))
 for(const goal of goals){
  const r=lab.run(start,goal),{log,path,curves,cells}=r
  assert(r.minK>1.00001&&log.verify[r.critical-1].k===r.minK)
  assert(Object.values(r.times).every(t=>t>=0&&Number.isFinite(t)))
  const cmp=r.compare()
  assert.equal(cmp.points.length,r.points.length)
  assert.equal(cmp.body.length,log.drive.length)
  assert.equal(cmp.risks,cmp.body.filter(q=>!q.ok).length)
  cmp.body.forEach(({ends},i)=>assert(ends.every(p=>Math.abs(dist(p,log.drive[i].p)-.085)<1e-6)))
  assert.deepEqual(cmp.unsafe,cmp.points.flatMap((p,j)=>j&&!lab.world.check(cmp.points[j-1],p)?[j]:[]))
  assert.deepEqual(path,lab.world.plan(start,goal).path)
  assert(log.search.at(-1).finish)
  assert.equal(log.shorten.filter(a=>a.ok).length,path.length-1)
  assert.equal(log.verify.length,curves.length*100)
  for(const c of log.clip)if(c.before){
   assert(c.poly.every(p=>dot(c.g,p)>=c.limit-1e-7))
   assert(c.before.some(p=>dot(c.g,p)<c.limit))
  }
  for(const step of log.smooth)step.forEach((curve,i)=>{
   const C=cells[i]
   C.forEach((p,j)=>{
    const d=sub(C[(j+1)%C.length],p)
    assert(curve.every(q=>dot([-d[1],d[0]],sub(q,p))>=-1e-7))
   })
   if(i)assert(dist(sub(curve[1],path[i]),sub(path[i],step[i-1][2]))<1e-7)
  })
  const end=log.drive.at(-1)
  assert(dist(end.p,goal)<.018)
  const count=lab.world.obs.length
  assert.throws(()=>lab.place(r,log.drive.length-1))
  for(const i of [0,Math.floor(log.drive.length/4)]){
   const alt=lab.place(r,i),car=log.drive[i]
   assert(alt.minK>1.00001&&alt.obstacles.length===1&&lab.world.obs.length===count+1)
   assert.deepEqual(alt.start,car.p);assert.equal(alt.log.drive[0].yaw,car.yaw)
   assert(!lab.world.check(alt.obstacles[0].p,alt.obstacles[0].p))
   assert(dist(alt.log.drive.at(-1).p,goal)<.018)
   assert.equal(alt.log.drive[0].length,car.length)
   assert.throws(()=>lab.place(alt,0,car.p))
   assert.throws(()=>lab.reset(car.p,[99,99],car))
   assert.deepEqual(lab.world.virtuals,alt.obstacles)
   if(id==='162144'&&goal===goals[0]&&!i){
    const second=lab.place(alt,0)
    assert.equal(second.obstacles.length,2)
    assert(second.obstacles.every(o=>!lab.world.check(o.p,o.p)))
    const undo=lab.reset(car.p,goal,car,1)
    assert.deepEqual(undo.points,alt.points)
    assert.equal(undo.obstacles.length,1)
   }
   const restored=lab.reset(car.p,goal,car)
   assert(!restored.obstacles.length&&lab.world.obs.length===count)
   if(!i)assert.deepEqual(restored.points,r.points)
  }
  // A sharp detour used to trap the tracker at an earlier sample.
  if(id==='162144'&&goal===goals[1]){
   const turn=lab.place(r,0,r.points[Math.floor((r.points.length-1)*17/40)])
   assert(dist(turn.log.drive.at(-1).p,goal)<.018)
   lab.world.clearVirtualObstacle()
  }
  console.log(id,goal,'min K*',r.minK.toFixed(4),'baseline rejected',cmp.unsafe.length,'stop',dist(end.p,goal).toFixed(4))
 }
}

// The historical bottle scene is only present in the full project.
const bottle=new URL('../../local/video-174104-up/',import.meta.url)
if(existsSync(bottle)){
 const start=[.136,-.755],goals=[[0,-3.6],[.8,-3],[-.6,-3.9]]
 const read=f=>readFileSync(new URL(f,bottle))
 const m=scene(read('room.splat').buffer,read('semantic.bin'))
 const o={p:[0,0],y:H,U:[[1,0,0],[0,1,0],[0,0,1]],V:[.01,.01,.01]}
 for(const z of [.18,.21])assert(Math.abs(oracle(o,[-2,z],[2,z]).k-(z/(R+.1))**2)<1e-7)
 assert.throws(()=>m.plan(start,[99,99]))
 for(let goal of goals){
  const a=m.plan(start,goal),car=controller(m,a)
  assert(!m.check(start,goal))
  a.cells.forEach((c,i)=>{
   for(let j=0;j<c.length;j++){
    let d=sub(c[(j+1)%c.length],c[j])
    for(let p of a.curves[i])assert(dot([-d[1],d[0]],sub(p,c[j]))>=-1e-8)
   }
   if(i)assert(dist(sub(a.curves[i][1],a.path[i]),sub(a.path[i],a.curves[i-1][2]))<1e-8)
  })
  for(let i=0;i<1500&&!car.done;i++)car.step()
  assert(car.done)
  console.log('bottle',goal,'stop',dist(car.p,goal).toFixed(4))
 }
}
