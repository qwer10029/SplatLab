// Reuse SplatLab verbatim. Each leg begins at the actual terminal state of the previous one.
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {prepare} from '../../SplatLab/src/simulation.mjs'
import {H,R,dist,add} from '../../SplatLab/src/planner.mjs'
import assert from 'node:assert/strict'

const [model='gs2',variant='strict',spec=model==='gs2'?'C':'A']=process.argv.slice(2)
if(!/^[a-z0-9]+$/i.test(model)||!/^[a-z0-9-]+$/i.test(variant))throw Error('Invalid paths')
const folder=fileURLToPath(new URL('../../work/classroom-loop/'+model+'/',import.meta.url))
const b=readFileSync(folder+'room.splat')
const lab=prepare(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),readFileSync(folder+'semantic-'+variant+'.bin'))
const map=lab.world
const plans={A:[[.08,.32],[-.04,-2.96],[5.10,-2.76],[5.10,.32]],
             B:[[.04,.32],[.04,-2.94],[5.10,-2.76],[5.10,.32]],
             C:[[.05,.32],[.06,-2.92],[5.28,-2.76],[5.15,.32]]}
const stops=plans[spec]??JSON.parse(spec)
assert.equal(stops.length,4)
stops.push(stops[0])
const route=[],legs=[],curves=[]
let car,prev,bodyFails=0,checks=0,bad=0,maxStep=0,turn=0,observations=0
const angle=([x,z])=>Math.atan2(z+1.18,x-2.65)
const angdiff=(a,b)=>Math.atan2(Math.sin(angle(b)-angle(a)),Math.cos(angle(b)-angle(a)))
const body=(p,yaw)=>[-.085,.085].map(t=>add(p,[Math.cos(yaw),Math.sin(yaw)],t))
function record(state){
  const {p,yaw,length}=state
  const ends=body(p,yaw)
  const before=prev?.p??p
  const ok=map.check(before,p)
  if(!ok)bad++
  maxStep=Math.max(maxStep,dist(before,p))
  turn+=angdiff(before,p)
  const clear=ends.every((q,k)=>map.check(prev?.ends[k]??q,q))
  if(!clear)bodyFails++
  route.push([...p,yaw,length]);prev={p,yaw,ends};checks++
}
for(let i=0;i<4;i++){
  const start=car?.p??stops[0],dest=stops[i+1]
  const r=lab.run(start,dest,car)
  if(car){assert(dist(car.p,r.log.drive[0].p)<1e-9);assert.equal(r.log.drive[0].yaw,car.yaw)}
  const first=route.length,totalBefore=car?.length??0,prevBodyFails=bodyFails
  for(const step of r.log.drive)record(step)
  car=r.log.drive.at(-1)
  const endError=dist(car.p,dest)
  const leg={id:i,first,last:route.length-1,start,end:car.p,goal:dest,stopError:endError,steps:r.log.drive.length,
       length:car.length-totalBefore,minK:r.minK,chords:r.points.length-1,bodyFails:bodyFails-prevBodyFails,
       line:r.path,expanded:r.count}
  legs.push(leg)
  curves.push(r.points)
  console.log('leg',i+1,'length',leg.length.toFixed(3),'error',endError.toFixed(4),'K',r.minK.toFixed(5),'steps',leg.steps,'dual failures',leg.bodyFails)
  assert(r.minK>1.00001&&endError<.018&&r.log.verify.length===leg.chords)
}
const gap=dist(car.p,stops[0])
const winding=(turn+angdiff(car.p,stops[0]))/(2*Math.PI)
const report={variant,stops,route,legs,curves,winding,gap,length:car.length,steps:checks,bad,bodyFails,maxStep,
     minK:Math.min(...legs.map(l=>l.minK)),radius:R,height:H,
     chords:legs.reduce((s,l)=>s+l.chords,0),floor:map.dots.length,obstacles:map.obs.length}
console.log('total',JSON.stringify({...report,curves:undefined,route:undefined,legs:undefined}))
assert(bad===0&&maxStep<=.0090001&&Math.abs(Math.abs(winding)-1)<1e-6&&gap<.018)
assert.equal(bodyFails,0,'dual-sphere comparison did not pass everywhere')
writeFileSync(folder+'loop-'+variant+'.json',JSON.stringify(report))
