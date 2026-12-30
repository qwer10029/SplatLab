import {ids,load,dist,hash,rawPlanner,out,stats,here,verify} from './common.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const dir=process.env.VERIFY_DIR||here+'retest'
const sets=JSON.parse(readFileSync(resolve(dir,'endpoints.json'))).datasets
const ans={planner:hash(rawPlanner),groups:[]}
const sub=(a,b)=>a.map((v,k)=>v-b[k]),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
function energy(C){
 let res=0
 for(const [p,u,v,q] of C){
  const a=sub(sub(v,u),sub(u,p)),b=sub(sub(q,v),sub(v,u))
  res+=12*(dot(a,a)+dot(a,b)+dot(b,b))
 }
 return res
}
for(const {id,pairs} of sets){
 const {lab}=load(id),w=lab.world
 const data=[]
 for(const {start,goal} of pairs){
  const r=lab.run(start,goal),C=r.curves
  assert.equal(r.cells.length,C.length)
  let maxOutside=0,jointGap=0,tangentGap=0,active=0
  for(const [i,seg] of C.entries()){
   const cell=r.cells[i]
   for(const [k,p] of cell.entries()){
    const d=sub(cell[(k+1)%cell.length],p),L=Math.hypot(...d)
    if(L<1e-12)continue
    for(const q of seg){
     const gap=dot([-d[1],d[0]],sub(q,p))/L
     maxOutside=Math.max(maxOutside,-gap)
     if(Math.abs(gap)<1e-8)active++
    }
   }
   if(i){
    const a=C[i-1]
    jointGap=Math.max(jointGap,dist(a[3],seg[0]))
    tangentGap=Math.max(tangentGap,3*dist(sub(a[3],a[2]),sub(seg[1],seg[0])))
   }
  }
  const E0=energy(r.log.smooth[0]),E=energy(C),cmp=r.compare()
  let prev,viol=[]
  for(const [i,v] of cmp.body.entries()){
   const why=[]
   for(const [j,q] of v.ends.entries()){
    const z={}
    if(!w.check(prev?.ends[j]??q,q,false,z))why.push({end:j?'front':'back',type:z.gap?'floor':'ellipsoid',obstacle:z.o?.id})
   }
   if(why.length>0)viol.push({i,why})
   prev=v;assert.equal(v.ok,why.length===0)
  }
  assert.equal(cmp.risks,viol.length)
  const rotate=viol.filter(({i})=>i===0||r.log.drive[i].length===0).length
  const rest=viol.filter(({i})=>r.log.drive[i].length>0).length
  const r0=viol.some(v=>v.i===0),r1=viol.some(v=>v.i===cmp.body.length-1)
  const staticStart=cmp.body[0].ends.some(q=>!w.check(q,q))
  const staticEnd=cmp.body.at(-1).ends.some(q=>!w.check(q,q))
  const reason=[...new Set(viol.flatMap(v=>v.why.map(c=>c.type)))]
  const t={curves:C.length,joints:C.length-1,chords:r.points.length-1,maxOutside,jointGap,tangentGap,active,iter:r.log.smooth.length-1,E0,E,drop:1-E/E0,dual:viol.length,freeBad:cmp.unsafe.length,rotate,rest,r0,r1,staticStart,staticEnd,reason,first:viol[0],last:viol.at(-1)}
  data.push(t)
 }
 ans.groups.push({id,data})
 out(ans,'solver')
}
for(const seq of ans.groups.map(g=>g.data).concat([ans.groups.flatMap(g=>g.data)])){
 const sum=k=>seq.reduce((v,q)=>v+Number(q[k]),0),N=f=>seq.filter(f).length
 console.log('curves,joints,chords,maxOutside,dt,improved,medDrop,iter80,freeBad,affected,starts,end,risk ell / gap / both',sum('curves'),sum('joints'),sum('chords'),Math.max(...seq.map(t=>t.maxOutside)), Math.max(...seq.map(t=>t.tangentGap)),N(v=>v.E<v.E0),stats(seq.map(t=>t.drop)).median,N(t=>t.iter===80),sum('freeBad'),N(x=>x.freeBad>0),sum('r0'),sum('r1'),N(v=>v.reason.includes('ellipsoid')),N(v=>v.reason.includes('floor')),N(v=>v.reason.length===2))
}
