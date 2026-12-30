import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {here,hash,load,ids,R,H,oracle,take,routes,rawPlanner} from './common.mjs'
import assert from 'node:assert/strict'
const file={radius:R,height:H,sourceHash:hash(rawPlanner),segments:[]}
const seen=new Set()
for(const id of ids.slice(0,2)){
 const {cfg,lab}=load(id)
 for (const {start,goal,route} of routes(cfg)){
  const r=lab.run(start,goal),edges=r.log.search.flatMap(s=>s.edges.map(e=>[s.n.p,e.q]))
  assert(edges.length>=64)
  for(const [a,b] of take(edges,64)){
   const dx=b[0]-a[0],dz=b[1]-a[1],den=dx*dx+dz*dz
   assert(den>0)
   const scores=lab.world.obs.map((o,i)=>{
    const x=o.p[0]-a[0],z=o.p[1]-a[1],u=Math.min(1,Math.max(0,(x*dx+z*dz)/den))
    return [Math.hypot(x-u*dx,z-u*dz,H-o.y)-o.r,i]
   })
   scores.sort((a,b)=>a[0]-b[0])
   const near=scores.slice(0,32).map(([_,i])=>{
    const o=lab.world.obs[i],{k,t}=oracle(o,a,b)
    seen.add(id+'/'+o.id)
    assert(Number.isFinite(k))
    return [o.id,[o.p[0],o.y,o.p[1]],o.U,o.V.map(Math.sqrt),k,t]
   })
   file.segments.push({id,route,a,b,near})
  }
 }
}
file.distinct=seen.size
const dest=process.env.VERIFY_DIR||here+'retest'
writeFileSync(resolve(dest,'pairs.json'),JSON.stringify(file))
console.log({segments:file.segments.length,pairs:file.segments.length*32,obs:file.distinct})
// Analytic near-contact cases. Equal radii and an interior perpendicular foot give K* = (d / (2 R))^2.
const a=[-.2,0],b=[.2,0],U=[[1,0,0],[0,1,0],[0,0,1]]
const targets=[.9999,1.000005,1.0001]
const near=targets.map((analytic,id)=>{
 const q=2*R*Math.sqrt(analytic)
 const {k,t}=oracle({p:[0,q],y:H,U,V:[R*R,R*R,R*R]},a,b)
 assert(Math.abs(analytic-k)<2e-10)
 return [id,[0,H,q],U,[R,R,R],k,t]
})
writeFileSync(resolve(dest,'near_contact.json'),JSON.stringify({a,b,near,targets,R,H}))
