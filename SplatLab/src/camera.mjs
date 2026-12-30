import * as T from 'three'
import {createDog} from './dog.mjs'
import {paint,focus} from './draw.mjs'
import {dist} from './planner.mjs'

const W=960,H=540,N=320*180
// Write only depth, ahead of the virtual geometry. Leave holes and a small alignment tolerance.
function occluder(){
 const map=new T.DataTexture(null,320,180,T.RedFormat)
 const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:{depthMap:{value:map}},colorWrite:false,
  vertexShader:'varying vec2 p;void main(){p=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`uniform sampler2D depthMap;varying vec2 p;
   void main(){
    float z=texture2D(depthMap,p).r*6.375;
    if(z==0.) discard;
    gl_FragDepth=30./29.99*(1.-.01/(z+.055));
    gl_FragColor=vec4(0.);
   }`
 }))
 mesh.renderOrder=-1;mesh.frustumCulled=false
 mesh.update=data=>{
  mesh.visible=!!data
  if(data&&data!==map.image.data){map.image.data=data;map.needsUpdate=true}
 }
 return mesh
}
export function camera(key,meta,ctx,seek,follow){
 let photos,frames
 seek.max=meta.info.length-1
 render.load=async()=>{
  if(photos)return
  const depth=fetch(key+'/depth.bin').then(r=>r.ok?r.arrayBuffer():null).catch(()=>null)
  const list=await Promise.all(meta.info.map(async(_,i)=>{
   const img=new Image();img.src=key+'/'+String(i).padStart(4,'0')+'.jpg';await img.decode();return img
  }))
  const buf=await depth
  frames=buf?.byteLength===N*list.length?list.map((_,i)=>new Uint8Array(buf,i*N,N)):[]
  photos=list
 }
 const world=new T.Scene(),cam=new T.PerspectiveCamera(),mask=occluder()
 const dog=createDog(),light=new T.DirectionalLight(0xffffff,2)
 let web
 try{web=new T.WebGLRenderer({alpha:true,antialias:true});web.setSize(W,H)}catch{web=null}
 light.position.set(2,4,2);dog.root.scale.setScalar(1/3)
 const shadow=new T.Mesh(new T.CircleGeometry(.105,40),new T.MeshBasicMaterial({transparent:true,opacity:.35,color:0x13181c}))
 shadow.rotation.x=-Math.PI/2
 const balls=new T.Group(),ball=new T.Mesh(new T.SphereGeometry(1,32,20),new T.MeshStandardMaterial({color:0xff432a,roughness:.55}))
 world.add(light,new T.HemisphereLight(0xffffff,0x999999,2),dog.root,shadow,balls,mask)
 const inv=new T.Matrix3(),matrix=new T.Matrix4()
 let fx,fy,cx,cy,data,current,initial=true
 function hidden(u,v,z){
  if(!data||u<0||u>=W||v<0||v>=H)return false
  const d=data[Math.floor(v/3)*320+Math.floor(u/3)]
  return d&&d*.025+.055<z
 }
 function project(p,M,h=0,depth){
  const [x,y,z]=M.map(v=>v[0]*p[0]+v[1]*h+v[2]*p[1]+v[3])
  if(z<=.1)return null
  const u=cx+fx*x/z,v=cy+fy*y/z
  if(depth&&hidden(u,v,z))return null
  return [u,v]
 }
 function render(r,s,i,e,playing,live,occlude,overlay){
  if(live&&!live.M){
   current=null
   render.occlusion=false;data=null
   ctx.clearRect(0,0,W,H)
   if(live.image)ctx.drawImage(live.image,0,0,W,H)
   if(!live.image||live.stale){
    ctx.fillStyle='#061222b5';ctx.fillRect(0,0,W,H)
    ctx.fillStyle='#ffcf87';ctx.font='26px sans-serif';ctx.textAlign='center'
    ctx.fillText(live.image?'连接中断 · 最后一帧':'等待手机画面 · 请运行 Field.cmd 并允许相机',W/2,H/2)
    ctx.textAlign='start'
   }
   return
  }
  const K=meta.K,prev=+seek.value
  fx=live?.f??K[0][0]*1.2;fy=live?.f??K[1][1]*1.2
  cx=live?480:K[0][2]*1.2;cy=live?270:K[1][2]*1.2
  let view=prev
  if(!live&&follow.checked){
   const target=focus(r,s,e),o=r.obstacles.at(-1)
   const include=s===6&&o&&dist(target,o.p)<.95
   let best=Infinity
   for(let j=0;j<photos.length;j++){
    const q=project(target,meta.views[j]);if(!q)continue
    let cost=Math.hypot(q[0]-480,q[1]-315)+(initial||prev===j?0:65+Math.abs(prev-j)*2)
    if(include){
     const a=project(o.p,meta.views[j],o.y)
     cost+=a?2*Math.max(0,Math.abs(a[0]-480)-390,Math.abs(a[1]-270)-185):500
    }
    if(cost<best){best=cost;view=j}
   }
   seek.value=view;initial=false
  }
  const M=live?.M??meta.views[view],obs=r.obstacles,[a,b,c]=M
  current=M
  inv.set(a[0],a[2],a[3],b[0],b[2],b[3],c[0],c[2],c[3]).invert()
  ctx.drawImage(live?.image??photos[view],0,0,W,H)
  data=live?live.depth:frames[view]
  render.occlusion=!!(web&&data)
  if(live&&!overlay)return
  const visible=occlude&&render.occlusion&&data
  paint(ctx,p=>project(p,M,0,s===6&&visible),r,s,i,e,false)
  if(web&&(s===6||obs.length)){
   cam.projectionMatrix.makePerspective(-cx*.01/fx,(W-cx)*.01/fx,cy*.01/fy,(cy-H)*.01/fy,.01,30)
   matrix.set(...a,...b.map(x=>-x),...c.map(x=>-x),0,0,0,1).invert().decompose(cam.position,cam.quaternion,cam.scale)
   mask.update(visible)
   while(balls.children.length<obs.length)balls.add(ball.clone())
   balls.children.forEach((b,j)=>{
    const o=obs[j];b.visible=!!o
    if(o){b.position.set(o.p[0],o.y,o.p[1]);b.scale.set(...o.V.map(Math.sqrt))}
   })
   dog.root.visible=shadow.visible=s===6
   if(s===6){
    dog.root.position.set(e.p[0],0,e.p[1]);shadow.position.copy(dog.root.position)
    dog.root.rotation.y=-e.yaw;dog.update(e.length*3,playing)
   }
   web.render(world,cam);ctx.drawImage(web.domElement,0,0)
  }else if(!web){
   const mark=(p,col,h,size)=>{
    const q=project(p,M,h);if(!q)return
    ctx.fillStyle=col;ctx.beginPath();ctx.arc(...q,size,0,7);ctx.fill()
   }
   for(const o of obs)mark(o.p,'#ff5240',o.y,18)
   if(s===6)mark(e.p,'white',0,12)
  }
  return meta.info[view]
 }
 // Invert the y=0 homography of the frame actually shown (last component is 1/depth).
 render.ground=(u,v)=>{
  if(!current)return null
  const p=new T.Vector3((u*W-cx)/fx,(v*H-cy)/fy,1).applyMatrix3(inv)
  return p.z>.05&&p.z<10&&!hidden(u*W,v*H,1/p.z)?[p.x/p.z,p.y/p.z]:null
 }
 render.project=(p,height=0,checkDepth=true)=>current&&project(p,current,height,checkDepth)
 return render
}
