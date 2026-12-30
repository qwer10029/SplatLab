import {Vector3,Matrix4} from 'three'
export function choose(data,cam,box){
 // Project into a local z-buffer, reject background through holes and select the central depth cluster.
 let m=new Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).elements
 let x0=Math.min(box.x0,box.x1),y0=Math.min(box.y0,box.y1),dx=Math.abs(box.x1-box.x0),dy=Math.abs(box.y1-box.y0)
 const n=18,bins=new Float32Array(n*n).fill(Infinity),f=new Float32Array(data),u=new Uint8Array(data)
 for(let i=0;i<f.length;i+=8){
  if(u[i*4+27]<50)continue
  const a=f[i],b=f[i+1],c=f[i+2],d=m[3]*a+m[7]*b+m[11]*c+m[15]
  if(d<Math.max(.25,cam.near))continue
  const x=((m[0]*a+m[4]*b+m[8]*c+m[12])/d-x0)/dx
  if(x<0||x>=1)continue
  const y=((m[1]*a+m[5]*b+m[9]*c+m[13])/d-y0)/dy
  if(y<0||y>=1)continue
  let j=Math.floor(x*n)+Math.floor(y*n)*n
  bins[j]=Math.min(d,bins[j])
 }
 let candidates=[]
 bins.forEach((d,k)=>{if(Number.isFinite(d))candidates.push({d,x:(k%n+.5)/n,y:(Math.floor(k/n)+.5)/n})})
 if(candidates.length<3)return
 for(let a of candidates)a.score=candidates.reduce((s,b)=>s+(Math.abs(a.d-b.d)<.16+.03*a.d?Math.exp(-10*((b.x-.5)**2+(b.y-.5)**2)):0),0)-Math.hypot(a.x-.5,a.y-.5)
 let {x,y,d}=candidates.sort((a,b)=>b.score-a.score)[0]
 const r=new Vector3(x0+x*dx,y0+y*dy,.5).unproject(cam).sub(cam.position)
 return cam.position.clone().addScaledVector(r,d/r.dot(cam.getWorldDirection(new Vector3())))
}
