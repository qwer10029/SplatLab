// Six preset routes are not used as the selection criterion. Sample directed pairs before executing any variant.
import {ids,load,original,sim,fork,hash,rawPlanner,dist,stats,len,verify,out} from './common.mjs'
import assert from 'node:assert/strict'
const variants={
 full:original,
 zero:(await fork([['f:dist(s,end)','f:0'],['f:c+dist(q,end)','f:c']])).planner,
 noSupport:(await fork([['if(!floor.has(key(mix(a,b,i/m))))','if(false)'],['while(open.length){','while(open.length){if(count>100000)throw Error("test guard")']])).planner,
 noVerticalCull:(await fork([['if(Math.abs(y-H)>r)continue','/* keep all above-threshold ellipsoids */']])).planner
}
let seed=20261229
const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const artifact={seed,source:hash(rawPlanner),datasets:[]}
let ds=artifact.datasets
// Use the start-anchored lattice to match the 8 cm planner. No eligibility check uses outcomes of smoothing or the controller.
function component(w,s){
 const seen=new Set(['0,0']),queue=[[0,0]],point=([x,z])=>[s[0]+x*.08,s[1]+z*.08]
 for(const [x,z] of queue)for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
  const n=[x+i,z+j],k=n.join(',')
  if(seen.has(k))continue
  if(w.check(point([x,z]),point(n))){seen.add(k);queue.push(n)}
 }
 return queue.map(point)
}
for(const id of ids){
 const {cfg,lab}=load(id),points=component(lab.world,cfg.start)
 const pairs=[],seen=new Set()
 while(pairs.length<40){
  const i=Math.floor(rnd()*points.length),j=Math.floor(rnd()*points.length)
  if(dist(points[i],points[j])<1||seen.has(i+'/'+j))continue
  seen.add(i+'/'+j);pairs.push({start:points[i],goal:points[j]})
 }
 ds.push({id,connected:points.length,pairs})
}
out(artifact,'endpoints')
function run(w,control,a,b){
 let n=0,r,phase='search',p={}
 try{
  r=w.plan(a,b,(key,v)=>{phase=key;if(key==='search')n++})
  Object.assign(p,{expanded:r.count,pointsHash:hash(JSON.stringify(r.points)),path:len(r.points),chords:r.points.length-1,rawLen:len(r.raw),route:r.path})
 }catch(e){return {error:e.message,phase,expanded:n,planned:false}}
 const ground=verify(r.points,control)
 Object.assign(p,{planned:true,gaps:ground.noFloor,hits:ground.collision,pass:!(ground.noFloor+ground.collision)})
 if(!p.pass)p.line=r.points
 return p
}
function track(lab,a,b){
 try{
  const route=lab.run(a,b),g=route.log.drive,last=g.at(-1),cmp=route.compare()
  const actual=verify(g.map(z=>z.p),lab.world)
  assert.equal(actual.collision+actual.noFloor,0)
  const stop=dist(last.p,b)*100
  assert(stop<1.8)
  return {ok:true,states:g.length,length:last.length,stop,dual:cmp.risks}
 }catch(e){return {ok:false,error:e.message}}
}
for(const item of ds){
 const {lab,b,labels}=load(item.id)
 const worlds=Object.fromEntries(Object.entries(variants).map(([k,v])=>[k,k==='full'?lab.world:v.scene(b,labels)]))
 item.counts=Object.fromEntries(Object.entries(worlds).map(([k,v])=>[k,v.obs.length]))
 for(let x of item.pairs){
  const a=x.start,c=x.goal
  x.truth=dist(a,c)
  for(const [k,w] of Object.entries(worlds))x[k]=run(w,lab.world,a,c)
  x.track=track(lab,a,c)
  x.same=x.full.planned===x.noVerticalCull.planned&&(x.full.planned?x.full.pointsHash===x.noVerticalCull.pointsHash:x.full.error===x.noVerticalCull.error)
 }
 out(artifact,'sample')
 const P=item.pairs,F=f=>P.filter(f).length
 console.log(item.id,item.connected,'planned',F(x=>x.full.planned),'tracked',F(x=>x.track.ok),'dual',F(x=>x.track.dual===0),'disabled',F(x=>x.noSupport.planned),'gap',F(x=>x.noSupport.gaps>0),'equivalent',F(x=>x.same),'A* / h0 / pass0',stats(P.map(x=>x.full.expanded)).median,stats(P.map(x=>x.zero.expanded)).median,F(x=>x.zero.planned))
}
