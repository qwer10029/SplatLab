// Independent evaluation harness. Run Node.js from the original project root.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
export const here=fileURLToPath(new URL('./',import.meta.url))
export const original=await import(pathToFileURL(resolve('SplatLab/src/planner.mjs')))
export const sim=await import(pathToFileURL(resolve('SplatLab/src/simulation.mjs')))
export const {R,H,oracle,dist,scene}=original
const dest=process.env.VERIFY_DIR||here+'retest'
mkdirSync(dest,{recursive:true})
export const out=(q,name)=>writeFileSync(resolve(dest,name+'.json'),JSON.stringify(q,null,1))
export const ids=['162144','204032','204032-loop']
export function load(id){
 let file=f=>readFileSync('local/video-'+id+'/'+f)
 let f=file('room.splat'),b=f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength),labels=new Uint8Array(file('semantic.bin')),cfg=JSON.parse(file('config.json'))
 return {id,b,labels,cfg,lab:sim.prepare(b,labels),dir:'local/video-'+id+'/'}
}
export const hash=x=>createHash('sha256').update(x).digest('hex')
export const quant=(arr,alpha=.5)=>{if(!arr.length)return null;let s=[...arr].sort((a,b)=>a-b),i=(s.length-1)*alpha,a=Math.floor(i),u=i-a;return s[a]*(1-u)+s[Math.min(a+1,s.length-1)]*u}
export const avg=arr=>arr.reduce((a,v)=>a+v,0)/arr.length
export const stats=arr=>({n:arr.length,min:Math.min(...arr),median:quant(arr),mean:avg(arr),p95:quant(arr,.95),max:Math.max(...arr)})
export const len=p=>p.slice(1).reduce((v,t,i)=>v+dist(t,p[i]),0)
export const take=(a,m)=>Array.from({length:m},(_,i)=>a[Math.floor((i+.5)*a.length/m)])
export const routes=(cfg)=>cfg.goals.map((goal,j)=>({goal,start:cfg.start,route:cfg.labels[j]}))
export function verify(a,w){
 let noFloor=0,collision=0,loc=[]
 for(let i=1;i<a.length;i++){
  let detail={}
  if(!w.check(a[i-1],a[i],false,detail)){
   if(detail.gap)noFloor++;else collision++
   loc.push(i)
  }
 }
 return {noFloor,collision,loc}
}
export const rawPlanner=readFileSync('SplatLab/src/planner.mjs','utf8')
export const rawSim=readFileSync('SplatLab/src/simulation.mjs','utf8')
export const uri=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64')
export async function fork(edits){
 // Only in-memory copies change. Make sure each requested line is unambiguous.
 let p=rawPlanner
 for(const [a,b] of edits){
  if(p.split(a).length!==2)throw Error('Unexpected source version at '+a)
  p=p.replace(a,b)
 }
 const mod=uri(p),code=rawSim.replace("'./planner.mjs'",JSON.stringify(mod))
 return {planner:await import(mod),sim:await import(uri(code))}
}

