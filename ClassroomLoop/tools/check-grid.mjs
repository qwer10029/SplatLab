// Use the unmodified SplatLab collision and floor checks on the new map.
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {scene} from '../../SplatLab/src/planner.mjs'

const [model='gs1',variant='original']=process.argv.slice(2)
if(!/^[a-z0-9]+$/i.test(model)||!/^[a-z0-9-]+$/i.test(variant))throw Error('Invalid names')
const root=fileURLToPath(new URL('../../work/classroom-loop/'+model+'/',import.meta.url))
const b=readFileSync(root+'room.splat')
const map=scene(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),readFileSync(root+'semantic-'+variant+'.bin'))
const center=[2.65,-1.18],step=.08,toPos=([i,j])=>[i*step,j*step]
const angle=([x,z])=>Math.atan2(z-center[1],x-center[0])
const delta=(a,b)=>{const d=angle(b)-angle(a);return Math.atan2(Math.sin(d),Math.cos(d))}
const free=new Set(),links=new Map(),slots=new Set(),blocked=new Set()
const key=(i,j)=>i*10000+j
const decode=k=>[Math.round(k/10000),k-10000*Math.round(k/10000)]
for(const [x,z] of map.dots){
  const i=Math.round(x/step),j=Math.round(z/step)
  for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++)slots.add(key(a,b))
}
for(const k of slots){
  const p=toPos(decode(k))
  if(map.check(p,p)){free.add(k);links.set(k,[])}else blocked.add(k)
}
for(const k of free){
  const [i,j]=decode(k)
  for(const [dx,dz] of [[0,1],[1,0],[1,1],[1,-1]]){
    const l=key(i+dx,j+dz)
    if(free.has(l)&&map.check(toPos([i,j]),toPos([i+dx,j+dz]))){
      links.get(k).push(l);links.get(l).push(k)
    }
  }
}
const seen=new Map(),groups=[]
for(const k of free){
  if(seen.has(k))continue
  const queue=[k];seen.set(k,0)
  let loop=false
  for(let i=0;i<queue.length;i++){
    const a=queue[i]
    for(const b of links.get(a)){
      const x=seen.get(a)+delta(toPos(decode(a)),toPos(decode(b)))
      if(!seen.has(b)){queue.push(b);seen.set(b,x)}
      else if(Math.abs(x-seen.get(b))>Math.PI)loop=true
    }
  }
  groups.push({loop,cells:queue})
}
groups.sort((a,b)=>b.cells.length-a.cells.length)
console.log(model,variant,'floor',map.dots.length,'obstacles',map.obs.length,'cells',slots.size,'valid',free.size,
            'components',groups.length,'largest',groups.slice(0,8).map(g=>[g.cells.length,g.loop]))
const cells=groups[0].cells,main=new Set(cells)
const report={variant,step,center,loop:groups[0].loop,free:free.size,grid:slots.size,counts:groups.map(g=>g.cells.length),
   component:cells.map(decode),other:[...free].filter(k=>!main.has(k)).map(decode),blocked:[...blocked].map(decode)}
writeFileSync(root+'grid-'+variant+'.json',JSON.stringify(report))
if(process.argv.includes('--show')){
 for(let j=-49;j<=17;j++){
    let row=''
    for(let i=-13;i<82;i++){
      const k=key(i,j)
      row+=main.has(k)?'X':free.has(k)?'o':slots.has(k)?'.':' '
    }
    console.log((j*step).toFixed(2).padStart(6),row)
 }
}
