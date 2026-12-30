// Independent control conditions. No edits to application files.
import {ids,load,original,fork,hash,rawPlanner,dist,len,out,routes,stats} from './common.mjs'
import {cpus} from 'node:os'
import assert from 'node:assert/strict'
const m={cpu:cpus()[0].model,node:process.version,warmups:5,repeats:31,planner:hash(rawPlanner),rows:[]}
const edits={full:[],noCull:[['if(Math.abs(y-H)>r)continue','/* do not cull at index creation */']],h0:[['f:dist(s,end)','f:0'],['f:c+dist(q,end)','f:c']]}
const forks=Object.fromEntries(await Promise.all(Object.entries(edits).map(async ([k,ed])=>[k,(await fork([...ed,['return {obs,dots,plan,check','return {bins,obs,dots,plan,check']])).planner])))
const tags=Object.keys(forks),all=[]
for(const id of ids.slice(0,2)){
 const {cfg,lab,b,labels}=load(id),ws={}
 for(const [k,v] of Object.entries(forks)){
  const w=v.scene(b,labels)
  ws[k]=w
  const records=[...w.bins.values()].reduce((s,y)=>s+y.length,0)
  if(k!=='h0')console.log(id,k,w.obs.length,records)
  ;(m.index??=[]).push({id,k,ellipsoids:w.obs.length,bins:w.bins.size,records})
 }
 for(const {start,goal,route} of routes(cfg)){
  const row={id,route,full:[],noCull:[],h0:[],extra:{}}
  all.push({row,ws,start,goal});m.rows.push(row)
  const ref=lab.run(start,goal)
  assert.deepEqual(ref.points,ws.full.plan(start,goal,()=>{}).points)
 }
}
for(let round=-m.warmups;round<m.repeats;round++)for(let ix=0;ix<all.length;ix++){
 const {row,ws,start,goal}=all[(ix+round+6)%6]
 for(let j=0;j<3;j++){
  const k=tags[(round+ix+j+6)%3]
  const events={search:[],shorten:[],clip:[],smooth:[],verify:[]},w=ws[k]
  const t0=performance.now()
  const route=w.plan(start,goal,(stage,event)=>events[stage].push(event))
  const elapsed=performance.now()-t0
  if(round===0)row.extra[k]={expanded:route.count,raw:route.raw.length,path:route.path,length:len(route.points),K:route.minK,checks:events.verify.length}
  if(round>=0)row[k].push({ms:elapsed,...route.times})
 }
}
for(const k of tags){
 const all=m.rows.flatMap(r=>r[k])
 let statsBy=col=>stats(all.map(x=>x[col]))
 m[k]={total:statsBy('ms'),search:statsBy('search'),clip:statsBy('clip'),smooth:statsBy('smooth')}
 console.log(k,m[k].total.median.toFixed(3),m[k].total.p95.toFixed(3),m[k].search.median.toFixed(3),m[k].search.p95.toFixed(3))
}
for(let r of m.rows)assert.deepEqual(r.extra.full.path,r.extra.noCull.path)
out(m,'timing')
