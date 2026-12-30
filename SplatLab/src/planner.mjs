export const R=.28/3,H=.115
export const add=(a,b,k=1)=>[a[0]+k*b[0],a[1]+k*b[1]],sub=(a,b)=>add(a,b,-1),
 dot=(a,b)=>a[0]*b[0]+a[1]*b[1],norm=a=>Math.hypot(...a),dist=(a,b)=>norm(sub(a,b)),
 mul=(a,k)=>[a[0]*k,a[1]*k],mix=(a,b,t)=>add(a,sub(b,a),t)
const clamp=t=>Math.min(1,Math.max(0,t))
const now=()=>performance.now()
function nearest(p,a,b){
 const d=sub(b,a)
 return add(a,d,clamp(dot(sub(p,a),d)/(dot(d,d)||1)))
}
// Halfspaces use n.x >= b. Clip before passing constraints to the QP.
function clip(poly,n,b){
 const out=[]
 poly.forEach((p,i)=>{
  const q=poly[(i+1)%poly.length],x=dot(n,p)-b,y=dot(n,q)-b
  if(x>=0)out.push(p)
  if((x>=0)!=(y>=0))out.push(mix(p,q,x/(x-y)))
 })
 return out
}
// Splat-Plan: maximize min_t K(s,t) in the principal frame.
// The gradient at the minimizing t supports the K=1 level set.
export function oracle(o,a,b,iterations){
 let {p,y,U,V}=o,d=sub(b,a),e=sub(a,p)
 const x=U.map(r=>r[0]*e[0]+r[1]*(H-y)+r[2]*e[1]),v=U.map(r=>r[0]*d[0]+r[2]*d[1])
 let lo=0,hi=1,k,t,g
 for(let j=0;j<18;j++){
  let s=(lo+hi)/2,w=V.map(z=>s*(1-s)/((1-s)*z+s*R*R))
  let A=0,B=0
  for(let i=0;i<3;i++){A+=w[i]*v[i]**2;B+=w[i]*x[i]*v[i]}
  t=clamp(-B/(A||1))
  let grad=0;k=0;g=[0,0]
  for(let i=0;i<3;i++){
   let u=x[i]+t*v[i],m=u*w[i]
   k+=u*m;g[0]+=m*U[i][0];g[1]+=m*U[i][2]
   grad+=m*m*(V[i]/(s*s)-R*R/(1-s)**2)
  }
  iterations?.push({lo,hi,s,t,k})
  if(grad>0)lo=s;else hi=s
 }
 return {k,g,t}
}
const step=.08,key=([x,z])=>Math.round(x/step)*10000+Math.round(z/step)
export function scene(buf,labels,emit){
 if(buf.byteLength!==32*labels.length)throw Error('高斯和标签数量不同')
 const f=new Float32Array(buf),bytes=new Uint8Array(buf),obs=[],floor=new Set(),bins=new Map(),dots=[]
 const virtuals=[]
 function index(o){
  const {p,r}=o
  obs.push(o)
  for(let a=Math.floor((p[0]-r)*4);a<=Math.floor((p[0]+r)*4);a++)
   for(let b=Math.floor((p[1]-r)*4);b<=Math.floor((p[1]+r)*4);b++){
    const id=a*10000+b
    if(!bins.has(id))bins.set(id,[])
    bins.get(id).push(o)
    if(o.virtual)o.slots.push(id)
   }
 }
 function addVirtualObstacle(x,z,rx=.1,rz=.1){
  if(![x,z].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000)||![rx,rz].every(v=>v>0&&v<=2&&Number.isFinite(v)))
   throw Error('虚拟障碍的位置或半径无效')
  const virtual={slots:[],p:[x,z],y:H,U:[[1,0,0],[0,1,0],[0,0,1]],V:[rx*rx,H*H,rz*rz],
   r:Math.max(rx,H,rz)+R,id:'虚拟',virtual:true}
  index(virtual);virtuals.push(virtual)
  return virtual
 }
 // Undo in insertion order, newest first, including overlapping buckets.
 function clearVirtualObstacle(keep=0){
  while(virtuals.length>Math.max(0,keep)){
   obs.pop()
   for(const id of virtuals.pop().slots){
    const bucket=bins.get(id);bucket.pop()
    if(!bucket.length)bins.delete(id)
   }
  }
 }
 for(let i=0;i<labels.length;i++){
  if(i%4096===0)emit?.('map',{read:i,floor:dots.length,obs:obs.length})
  const j=i*8,p=[f[j],f[j+2]],y=f[j+1]
  if(bytes[32*i+27]<64)continue
  if(labels[i]===1){
   dots.push(p)
   for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)floor.add(key(p)+a*10000+b)
  }
  if(labels[i]!==2||y<=.065)continue
  const V=[3,4,5].map(h=>7.814727903*f[j+h]**2),r=Math.sqrt(Math.max(...V))+R
  if(Math.abs(y-H)>r)continue
  let q=[28,29,30,31].map(h=>bytes[32*i+h]-128),l=Math.hypot(...q)
  const [w,x,u,z]=q.map(t=>t/l)
  const U=[[1-2*(u*u+z*z),2*(x*u+w*z),2*(x*z-w*u)],
   [2*(x*u-w*z),1-2*(x*x+z*z),2*(u*z+w*x)],
   [2*(x*z+w*u),2*(u*z-w*x),1-2*(x*x+u*u)]]
  index({p,y,U,V,r,id:i})
 }
 emit?.('map',{read:labels.length,floor:dots.length,obs:obs.length})
 function near(a,b,h){
  let set=new Set()
  for(let i=Math.floor((Math.min(a[0],b[0])-h)*4);i<=Math.floor((Math.max(a[0],b[0])+h)*4);i++)
   for(let j=Math.floor((Math.min(a[1],b[1])-h)*4);j<=Math.floor((Math.max(a[1],b[1])+h)*4);j++)
    for(let o of bins.get(i*10000+j)||[])set.add(o)
  return set
 }
 function check(a,b,build=false,info){
  const m=Math.ceil(dist(a,b)/.025)||1
  for(let i=0;i<=m;i++)if(!floor.has(key(mix(a,b,i/m)))){
   if(info)info.gap=mix(a,b,i/m)
   return false
  }
  let h=build ? .24 : 0,L=[0,1].map(i=>Math.min(a[i],b[i])-h),T=[0,1].map(i=>Math.max(a[i],b[i])+h)
  let poly=[L,[T[0],L[1]],T,[L[0],T[1]]]
  if(build)info?.cut?.({poly})
  for(let o of near(a,b,h)){
   let p=o.p
   if(!build&&dist(p,nearest(p,a,b))>o.r)continue

   if(build&&[0,1].some(i=>poly.every(q=>q[i]<p[i]-o.r)||poly.every(q=>q[i]>p[i]+o.r)))continue
   const {k,g,t}=oracle(o,a,b)
   if(info&&k<(info.k??Infinity))Object.assign(info,{k,o,t})
   if(!(k>1.00001))return false
   if(build&&norm(g)>1e-10){
    const limit=dot(g,mix(a,b,t))-k+Math.sqrt(k)
    if(poly.every(q=>dot(g,q)>=limit))continue
    const before=poly
    poly=clip(poly,g,limit)
    info?.cut?.({before,poly,g,limit,o,k,t})
    if(!poly.length)return false
   }
  }
  return build?poly:true
 }
 // K* >= d3² / r² for the enclosing sphere. Prune blocks, then individual chords.
 function closest(P){
  let best={k:Infinity},scale=Infinity
  for(let i=0;i<P.length-1;i+=20){
   const j=Math.min(i+20,P.length-1),c=P[(i+j)>>1]
   const reach=Math.max(...P.slice(i,j+1).map(p=>dist(p,c)))
   for(const o of obs){
    const [x,z]=o.p,h=(H-o.y)**2
    if((x-c[0])**2+(z-c[1])**2+h>(reach+o.r*scale)**2)continue
    for(let n=i+1;n<=j;n++){
     const a=P[n-1],b=P[n],dx=b[0]-a[0],dz=b[1]-a[1],u=a[0]-x,v=a[1]-z
     const t=clamp(-(dx*u+dz*v)/(dx*dx+dz*dz||1))
     if((u+t*dx)**2+(v+t*dz)**2+h>(o.r*scale)**2)continue
     const q=oracle(o,a,b)
     if(q.k<best.k){best={...q,o,i:n};scale=Math.sqrt(q.k)+1e-7}
    }
   }
  }
  return best
 }
 function plan(s,end,record){
  if(!check(s,s))throw Error('起点不可通行')
  if(!check(end,end))throw Error('目标缺少地面观测或与障碍相交，请重新选点')
  const times={search:0,clip:0,smooth:0}
  const open=[{p:s,c:0,f:dist(s,end)}],cost=new Map([[key(s),0]])
  let count=0
  const searchStart=now()
  while(open.length){
   open.sort((a,b)=>b.f-a.f)
   let n=open.pop(),p=n.p
   if(n.c>cost.get(key(p)))continue
   count++
   const edges=record?[]:null
   if(dist(p,end)<.18&&check(p,end)){
    record?.('search',{n,edges,finish:true,open:open.length})
    let raw=[end]
    for(;n;n=n.prev)raw.unshift(n.p)
    times.search=now()-searchStart
    let path=[s],cells=[]
    for(let i=0;i<raw.length-1;){
     let j=raw.length-1
     for(;j>i;j--){
      const test=record?{i,j,kept:path.length}:null
      const ok=check(raw[i],raw[j],false,test)
      if(test?.o){
       test.iterations=[]
       oracle(test.o,raw[i],raw[j],test.iterations)
      }
      record?.('shorten',{...test,ok})
      if(ok)break
     }
     if(i===j)throw Error('折线不可通行')
     path.push(raw[j]);i=j
    }
    const clipStart=now()
    for(let segment=0;segment<path.length-1;segment++){
     let cell=check(path[segment],path[segment+1],true,record?{
      cut:event=>record('clip',{segment,...event})
     }:null)
     if(!cell)throw Error('走廊构建失败')
     cells.push(cell)
    }
    times.clip=now()-clipStart
    const smoothStart=now()
    const curves=smooth(path,cells,record)
    times.smooth=now()-smoothStart
    function sample(C){
     const points=[]
     for(const c of C)for(let i=0;i<100;i++)points.push(bezier(c,i/100))
     points.push(end)
     return points
    }
    const points=sample(curves),nearest=record?closest(points):null
    for(let i=1;i<points.length;i++){
     const test=record?{i}:null
     if(!check(points[i-1],points[i],false,test))throw Error('轨迹复验失败，请换目标')
     record?.('verify',i===nearest.i?nearest:test)
    }
    function compare(){
     const points=sample(smooth(path,cells,null,false)),unsafe=[]
     for(let i=1;i<points.length;i++)if(!check(points[i-1],points[i]))unsafe.push(i)
     return {points,unsafe}
    }
    return {raw,path,cells,curves,points,count,times,compare,minK:nearest?.k,critical:nearest?.i}
   }
   for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
    let q=add(p,[i,j],step),c=n.c+dist(p,q)
    if(c>=(cost.get(key(q))??Infinity))continue
    const test=record?{q,c}:null
    const ok=check(p,q,false,test)
    edges?.push({...test,ok})
    if(!ok)continue
    cost.set(key(q),c);open.push({p:q,c,f:c+dist(q,end),prev:n})
   }
   record?.('search',{n,edges,open:open.length})
  }
  throw Error('没有找到可通行路线')
 }
 return {obs,dots,plan,check,addVirtualObstacle,clearVirtualObstacle,virtuals}
}
export function bezier([a,b,c,d],t){
 const e=mix(b,c,t)
 return mix(mix(mix(a,b,t),e,t),mix(e,mix(c,d,t),t),t)
}
// For each knot project its single shared handle onto both adjacent cells.
function project(p,poly){
 let best=null,D=Infinity,inside=true
 poly.forEach((a,i)=>{
  let b=poly[(i+1)%poly.length],d=sub(b,a)
  if(dot([-d[1],d[0]],sub(p,a))<0)inside=false
  let q=nearest(p,a,b),r=dist(p,q)
  if(r<D){best=q;D=r}
 })
 return inside?p:best
}
function smooth(P,C,record,projected=true){
 const feasible=projected&&P.map((p,i)=>{
  let F=[[-2,-2],[2,-2],[2,2],[-2,2]]
  for(let j of [i-1,i])if(C[j])C[j].forEach((a,k)=>{
   const d=sub(C[j][(k+1)%C[j].length],a),n=[-d[1],d[0]]
   F=clip(F,mul(n,j===i?1:-1),dot(n,sub(a,p)))
  })
  return F
 })
 // Integral of squared acceleration / 12 = 3(u²+u.v+v²)-3d.(u+v)+d²
 let V=P.map(()=>[0,0])
 const controls=()=>C.map((_,i)=>[P[i],add(P[i],V[i]),sub(P[i+1],V[i+1]),P[i+1]])
 record?.('smooth',controls())
 for(let k=0;k<80;k++){
  const prev=V
  V=V.map((v,i)=>{
   let target=[0,0],n=0
   for(let j of [i-1,i+1])if(P[j]){
    target=add(target,sub(mul(sub(P[j],P[i]),j-i),V[j]));n++
   }
   const next=mul(target,.5/n)
   return projected?project(next,feasible[i]):next
  })
  record?.('smooth',controls())
  if(V.every((v,i)=>dist(v,prev[i])<1e-6))break
 }
 return controls()
}
