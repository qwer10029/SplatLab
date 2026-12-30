import {mkdirSync} from 'node:fs'
mkdirSync(new URL('checks/',import.meta.url),{recursive:true})
import {prepare} from '../../SplatLab/src/simulation.mjs'
import {dist} from '../../SplatLab/src/planner.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {cpus} from 'node:os'
import assert from 'node:assert/strict'
const cases=[],meta={}
for (let id of ['162144','204032']){
 const read=k=>readFileSync(new URL('../../local/video-'+id+'/'+k,import.meta.url))
 const lab=prepare(read('room.splat').buffer,read('semantic.bin')),cfg=JSON.parse(read('config.json')),grid=JSON.parse(read('grid.json'))
 const replay=JSON.parse(read('replay/poses.json'))
 meta[cfg.name]={frames:grid.frames,steps:grid.steps,points:grid.gaussians,floor:lab.world.dots.length,obstacles:lab.world.obs.length,replay:replay.info.length}
 for(let [j,goal] of cfg.goals.entries()){
  const run=()=>lab.run(cfg.start,goal),a=run(),x=a.compare()
  const bad=a.points.slice(1).filter((p,i)=>!lab.world.check(a.points[i],p)).length
  const error=dist(a.log.drive.at(-1).p,goal)*100
  const test={scene:cfg.name,route:cfg.labels[j],raw:a.raw.length,expanded:a.count,short:a.path.length,clips:a.log.clip.filter(e=>e.before).length,iter:a.log.smooth.length-1,seg:a.log.verify.length,bad,direct:x.unsafe.length,firstBad:x.unsafe[0],lastBad:x.unsafe.at(-1),minK:a.minK,critical:a.critical,stop_cm:error,m:a.log.drive.at(-1).length,dualBallFailed:x.risks,driveCount:a.log.drive.length,shortenFirst:a.log.shorten[0]?.k,bisect:a.log.shorten.findIndex(t=>t?.iterations?.length)}
  assert(error<1.8 && bad===0 && a.minK>1.00001)
  cases.push({run,test,times:[]})
 }
}
console.log(meta)
const median=arr=>{let a=[...arr].sort((a,b)=>a-b),i=a.length>>1;return a.length%2?a[i]:(a[i-1]+a[i])/2}
for(let k=-5;k<31;k++)for(let x of cases){let a=x.run();if(k>=0)x.times.push(a.times)}
let all=cases.flatMap(c=>c.times)
function metrics(t){return Object.fromEntries(['search','clip','smooth'].map(key=>[key,median(t.map(v=>v[key]))]))}
const totals={trials:31,preheat:5,cpu:cpus()[0].model,node:process.version,aggr:metrics(all),stopMin:Math.min(...cases.map(x=>x.test.stop_cm)),stopMax:Math.max(...cases.map(x=>x.test.stop_cm)),stopMedian:median(cases.map(x=>x.test.stop_cm)),sumSeg:cases.reduce((t,x)=>t+x.test.seg,0),sumBad:cases.reduce((t,x)=>t+x.test.direct,0)}
console.table(cases.map(({test,times})=>({...test,...metrics(times)})))
console.log(totals)
writeFileSync(new URL('checks/results.json',import.meta.url),JSON.stringify({meta,totals,cases:cases.map(({test,times})=>({...test,med:metrics(times),samples:times}))},null,2))
