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
const dir=new URL('./',import.meta.url),d=JSON.parse(fs.readFileSync(new URL('node-results.json',dir)))
const ans=[]
for(let test of d.scenarios){
 w.clearVirtualObstacle()
 let init=lab.run(test.start,test.end),r=lab.place(init,0,test.mid),a=r.compare()
 let prev,n=0,failed=[],fault=new Set()
 for (const {ends,ok} of a.body){
   let why=[]
   for(let j=0;j<2;j++){
     let info={}
     if(!w.check(prev?.[j]??ends[j],ends[j],false,info))why.push({ball:j?'front':'rear',type:info.gap?'gap':info.o?.virtual?'virtual':'ellipsoid',id:info.o?.id,k:info.k})
   }
   if(why.length>0){failed.push({i:n,p:r.log.drive[n].p,why});why.forEach(a=>fault.add(a.type))}
   assert.equal(!!why.length,!ok);prev=ends;n++
 }
 assert.equal(failed.length,test.dualFails)
 let ang=0
 for(let i=1;i<r.log.drive.length;i++){
   let f=({p})=>Math.atan2(p[1]+1.34,p[0]-2.6),v=f(r.log.drive[i])-f(r.log.drive[i-1]);ang+=Math.atan2(Math.sin(v),Math.cos(v))
 }
 let row={start:test.start,mid:test.mid,d:test.d,angle:ang*180/Math.PI,failures:failed.length,fault:[...fault],gaps:failed.filter(x=>x.why.some(y=>y.type==='gap')).length,ellipsoids:failed.filter(x=>x.why.some(y=>y.type==='ellipsoid')).length,virtual:failed.filter(x=>x.why.some(y=>y.type==='virtual')).length}
 console.log(row.mid,row.d,rnd(row.angle),row.failures,row.gaps,row.ellipsoids,row.virtual)
 ans.push({...row,failed})
}
fs.writeFileSync(new URL('diagnostics.json',dir),JSON.stringify(ans))
w.clearVirtualObstacle()
const map=({cfg,world})=>{
 let pts=[cfg.start],visited=new Set(),q=[[0,0]],id=(i,j)=>i*10000+j
 visited.add(id(0,0))
 for(let j=0;j<q.length;j++){
  const [a,b]=q[j],p=pts[j]
  for(let m=-1;m<=1;m++)for(let n=-1;n<=1;n++){
   const l=a+m,h=b+n
   if(visited.has(id(l,h)))continue
   const x=[cfg.start[0]+l*.08,cfg.start[1]+h*.08]
   if(world.check(p,x)){pts.push(x);q.push([l,h]);visited.add(id(l,h))}
  }
 }
 console.log(cfg.name,pts.length)
 return {pts:pts.map(p=>p.map(rnd)),obstacles:world.obs.map(o=>o.p.map(rnd)),start:cfg.start}
}
fs.writeFileSync(new URL('maps.json',dir),JSON.stringify({old:map(load('204032')),ring:map(lab)}))

