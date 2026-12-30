import {prepare} from '../../../SplatLab/src/simulation.mjs'
import {dist} from '../../../SplatLab/src/planner.mjs'
import fs from 'node:fs'
const load=(id)=>{
 let f=n=>fs.readFileSync('local/video-'+id+'/'+n)
 const lab=prepare(f('room.splat').buffer,f('semantic.bin'))
 return {...lab,cfg:JSON.parse(f('config.json'))}
}
const lab=load('204032-loop'), w=lab.world
const rnd=n=>+n.toFixed(4)

import assert from 'node:assert/strict'
import {cpus} from 'node:os'
const dest=new URL('./',import.meta.url)
const a=[.05,-2.60],e=[.05,-1.80],p=[.05,-2.20]
const q=(arr,t)=>{let x=[...arr].sort((a,b)=>a-b),i=(x.length-1)*t,k=Math.floor(i);return rnd(x[k]+(x[k+1]-x[k]||0)*(i-k))}
let out={cpu:cpus()[0].model,node:process.version,preheat:5,repeats:31,start:a,end:e,obstacle:p,scenarios:[],results:[]}
function describe(u){
 const g=u.log.drive, pu=u.points, cmp=u.compare()
 const first=g[0],last=g.at(-1),z=g.map(o=>o.p)
 const sum=x=>x.slice(1).reduce((l,p,i)=>l+dist(p,x[i]),0)
 const angle=p=>Math.atan2(p[1]+1.34,p[0]-2.6)
 const wind=z.concat([z[0]]).slice(1).reduce((t,r,i)=>{let d=angle(r)-angle(z[i]);return t+Math.atan2(Math.sin(d),Math.cos(d))},0)/(Math.PI*2)
 return {expanded:u.count,nodes:u.raw.length,short:u.path.length,shortChecks:u.log.shorten.length,chords:u.log.verify.length,states:g.length,driveLength:last.length,curveLength:sum(u.points),polyLength:sum(u.path),stopCm:dist(last.p,u.end)*100,minK:u.minK,critical:u.critical,dualFails:cmp.risks,unconstrainedFails:cmp.unsafe.length,closedWinding:wind,failedChords:pu.slice(1).filter((p,i)=>!w.check(pu[i],p)).length,failedDrives:z.slice(1).filter((p,i)=>!w.check(z[i],p)).length}
}
const base=lab.run(a,e)
out.base=describe(base);out.base.points=base.points
const main=lab.place(base,0,p)
assert(!main.lap&&!w.check(a,e))
out.long=describe(main);out.long.points=main.points;out.long.path=main.path;out.long.drive=main.log.drive.map(d=>d.p)
assert.equal(out.long.dualFails,0);assert.equal(out.long.failedChords,0)
w.clearVirtualObstacle()
for(let k=-5;k<31;k++){
 const row={trial:k+1}
 for(let b of (k%2?[true,false]:[false,true])){
  const key=b?'block':'clear'
  if(b)w.addVirtualObstacle(...p)
  let logs={search:[],shorten:[],clip:[],smooth:[],verify:[]}
  const start=performance.now();let plan=w.plan(a,e,(tag,m)=>logs[tag].push(m));const planMs=performance.now()-start
  assert.equal(plan.count,b?1809:9);assert.deepEqual(plan.points,b?main.points:base.points)
  w.clearVirtualObstacle()
  const t=performance.now();let r=b?lab.place(base,0,p):lab.run(a,e);const actionMs=performance.now()-t
  const tc=performance.now();let cmp=r.compare();const comparisonMs=performance.now()-tc
  assert.deepEqual(r.points,plan.points);assert.equal(cmp.risks,0)
  row[key]={...plan.times,planMs,actionMs,comparisonMs}
  w.clearVirtualObstacle()
 }
 if(k>=0)out.results.push(row)
}
out.summary={}
for(let v of ['clear','block']){
 const stats=out.summary[v]={}
 for(let key of Object.keys(out.results[0][v])){
   let x=out.results.map(j=>j[v][key])
   stats[key]=[0,.5,.95,1].map(t=>q(x,t))
 }
}
console.log(out.summary)
for(let [x,z] of [[.05,-2.20],[.05,-1.70],[0,-1.45],[.05,-.95],[.05,-.70]]){
 for(let d of [1,-1]){
  let start=[x,rnd(z-.4*d)],end=[x,rnd(z+.4*d)],mid=[x,z]
  w.clearVirtualObstacle()
  const c={start,end,mid,d}
  try{
   const short=lab.run(start,end);c.baseDual=short.compare().risks
   const long=lab.place(short,0,mid)
   Object.assign(c,describe(long));c.blocked=!w.check(start,end)
  }catch(err){c.error=err.message}
  out.scenarios.push(c)
 }
}
console.table(out.scenarios.map(c=>[c.mid.join(','),c.d,c.closedWinding,c.failedDrives,c.dualFails,c.states]))
fs.writeFileSync(new URL('node-results.json',dest),JSON.stringify(out,null,1))
