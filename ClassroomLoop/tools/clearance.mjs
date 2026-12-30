// Measure minimum separation for the controller's actual centre and both body spheres.
import {prepare} from '../../SplatLab/src/simulation.mjs'
import {oracle,H,add,dist} from '../../SplatLab/src/planner.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const dir=new URL('../../local/video-204032-loop/',import.meta.url)
const read=name=>readFileSync(new URL(name,dir))
const bytes=read('room.splat')
const lab=prepare(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),read('semantic.bin'))
const saved=JSON.parse(read('navigation.json'))
const base=saved.stops.slice(0,4)
const tests=process.argv.length>2?process.argv.slice(2).map(s=>JSON.parse(s)):[base]
const index=new Map()
function nearby(p){
 const key=Math.floor(p[0]*6)*10000+Math.floor(p[1]*6)
 if(!index.has(key)){
   const x=(Math.floor(p[0]*6)+.5)/6,z=(Math.floor(p[1]*6)+.5)/6
   // Bound both the cell radius and the translational + rotational body step.
   index.set(key,lab.world.obs.filter(o=>(x-o.p[0])**2+(z-o.p[1])**2+(H-o.y)**2<=(o.r*2+.14)**2))
 }
 return index.get(key)
}
for(const stops of tests){
 let car,prev,count=0
 const min=[4,4,4],where=new Array(3)
 for(let i=0;i<stops.length;i++){
   const r=lab.run(car?.p??stops[i],stops[(i+1)%stops.length],car)
   car=r.log.drive.at(-1)
   for(const {p,yaw} of r.log.drive){
     const q=[-.085,0,.085].map(a=>add(p,[Math.cos(yaw),Math.sin(yaw)],a))
     for(let k=0;k<3;k++){
       const a=prev?.[k]??q[k],b=q[k]
       assert(dist(a,b)<.019)
       for(const o of nearby(a)){
         const limit=o.r*Math.sqrt(min[k])+.019
         if((a[0]-o.p[0])**2+(a[1]-o.p[1])**2+(H-o.y)**2>limit**2)continue
         const result=oracle(o,a,b)
         if(result.k<min[k]){min[k]=result.k;where[k]=[count,...b]}
       }
     }
     prev=q;count++
   }
 }
 assert(min.every(v=>v>1.00001))
 console.log(JSON.stringify({stops,steps:count,minK:min,at:where}))
}
