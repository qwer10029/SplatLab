import {ids,load,routes,dist,verify,len,stats,hash,rawPlanner,out} from './common.mjs'
import assert from 'node:assert/strict'
const results={planner:hash(rawPlanner),trials:[]}
for(const id of ids){
 const {lab,cfg}=load(id)
 const w=lab.world
 for(const {start,goal,route} of routes(cfg)){
  const original=lab.run(start,goal),g=original.log.drive
  const clean=w.obs.length
  for(let frac of [0,.25,.5,.75]){
   const i=g.findIndex(v=>v.length>=frac*g.at(-1).length),car=g[i]
   const p=g.find(v=>v.length>=car.length+.56)?.p
   const rec={id,route,frac,i,car,goal,point:p,original:g.at(-1).length}
   results.trials.push(rec)
   // Negative tests at the current position and destination must leave the active map untouched.
   for(const bad of [car.p,goal]){
    assert.throws(()=>lab.place(original,i,bad),/太近/)
    assert.equal(w.obs.length,clean)
    assert.equal(w.virtuals.length,0)
   }
   rec.invalidControls=2
   if(!p){rec.outcome='insufficient';continue}
   rec.guard=lab.obstacleError(original,i,p)||null
   const resumed=lab.run(car.p,goal,car)
   let result
   try{result=lab.place(original,i,p)}
   catch(e){
    rec.message=e.message
    assert.equal(w.virtuals.length,0);assert.equal(w.obs.length,clean)
    assert.deepEqual(lab.run(car.p,goal,car).points,resumed.points)
    rec.outcome=rec.guard?'guard':'unavailable';rec.rollback=true
    continue
   }
   assert.equal(rec.guard,null)
   const h=result.log.drive
   assert.equal(w.obs.length,clean+1)
   assert.equal(w.check(p,p),false)
   assert.deepEqual(h[0].p,car.p);assert.equal(h[0].yaw,car.yaw);assert.equal(h[0].length,car.length);assert.deepEqual(result.end,goal)
   assert(verify(result.points,w).loc.length===0)
   assert(verify(h.map(t=>t.p),w).loc.length===0)
   const end=h.at(-1),gap=dist(end.p,goal)*100
   assert(gap<1.8)
   Object.assign(rec,{outcome:'success',dual:result.compare().risks,states:h.length,stop:gap,after:end.length,continuous:true})
   const restored=lab.reset(car.p,goal,car,0)
   assert.deepEqual(restored.points,resumed.points)
   assert.equal(w.obs.length,clean);assert.equal(w.virtuals.length,0)
   assert.equal(w.check(p,p),true)
   rec.undo=true
  }
 }
 out(results,'interaction')
}
for(let id of ids.concat('all')){
 const r=results.trials.filter(q=>q.id===id||id==='all')
 console.log(id,'total / success / short / guard / no solution / dual OK',r.length,...['success','insufficient','guard','unavailable'].map(z=>r.filter(a=>a.outcome===z).length),r.filter(a=>a.dual===0).length)
}
const good=results.trials.filter(t=>t.undo)
console.log('gap',stats(good.map(v=>v.stop)))
