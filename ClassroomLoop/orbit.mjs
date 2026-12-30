import * as T from 'three'
import {createSplats} from '/splats.mjs'

const $=id=>document.getElementById(id)
const canvas=$('cloud'),progress=$('progress')
const root='/local/video-204032-loop/'
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x))
const hint=$('hint').textContent

async function mount(){
  const [model,sequence]=await Promise.all(['room.splat','sequence.json'].map(async file=>{
    const r=await fetch(root+file)
    if(!r.ok)throw Error('地图数据不完整')
    return file.endsWith('.json')?r.json():r.arrayBuffer()
  }))
  const {K,rows,fps}=sequence
  const web=new T.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance'})
  web.setClearColor(0x0b1218,1)
  web.autoClear=false
  const scene=new T.Scene(),mesh=createSplats(model)
  scene.add(mesh)
  const camera=new T.PerspectiveCamera(35,1,.02,60)
  const target=new T.Vector3(2.63,.27,-1.53),origin=target.clone()
  const nearlyVertical=Math.PI/2-.00001
  const rendererInfo=(model.byteLength/32).toLocaleString()+' 个三维高斯'
  let mode='free',zoom=1,yaw=.10,tilt=1.09,w=1,h=1,scheduled=false,running=false,frame=0,last=0
  const play=value=>{
    running=value;last=performance.now()
    $('action').textContent=running?'暂停浏览':'沿机位浏览'
  }
  function select(key){
    mode=key
    for(const m of ['free','above','camera'])$(m).setAttribute('aria-pressed',m===key)
    $('hint').textContent=key==='camera'?'按原片相机位姿实时渲染，拖动进度条可逐帧查看。':hint
    if(key!=='camera')play(false)
    schedule()
  }
  function top(key){
    target.copy(origin);zoom=1
    yaw=key==='above'?0:.10;tilt=key==='above'?nearlyVertical:1.09
    select(key)
  }
  function orbit(){
    camera.up.set(0,1,0)
    camera.fov=35;camera.aspect=w/h;camera.near=.02;camera.far=60;camera.updateProjectionMatrix()
    const outward=new T.Vector3(Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt))
    const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
    const up=outward.clone().cross(right)
    // Fit the observed volume, including the spur along the first aisle.
    const tan=Math.tan(T.MathUtils.degToRad(camera.fov/2))
    let distance=0
    for(const x of [-1.36,6.59])for(const y of [-.10,1.2])for(const z of [-4.85,1.70]){
      const delta=new T.Vector3(x,y,z).sub(origin)
      const required=Math.max(Math.abs(delta.dot(up))/tan,Math.abs(delta.dot(right))/(tan*camera.aspect))
      distance=Math.max(distance,delta.dot(outward)+required)
    }
    camera.position.copy(target).addScaledVector(outward,distance*1.018*zoom)
    camera.lookAt(target)
    web.setViewport(0,0,w,h)
  }
  function recorded(){
    const W=Math.min(w,h*16/9),H=W*9/16
    web.setViewport((w-W)/2,(h-H)/2,W,H)
    const [a,b,c]=rows[frame].M,neg=v=>-v
    new T.Matrix4().set(...a,...b.map(neg),...c.map(neg),0,0,0,1).invert()
      .decompose(camera.position,camera.quaternion,camera.scale)
    const n=camera.near
    camera.projectionMatrix.makePerspective(-K[0][2]*n/K[0][0],(960-K[0][2])*n/K[0][0],
        K[1][2]*n/K[1][1],-(540-K[1][2])*n/K[1][1],n,camera.far)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  function draw(now){
    scheduled=false
    if(running){
      const steps=Math.floor((now-last)*fps/1000)
      if(steps>0){
        frame=Math.min(rows.length-1,frame+steps);last+=steps*1000/fps
        if(frame===rows.length-1)play(false)
      }
    }
    web.clear()
    if(mode==='camera')recorded()
    else orbit()
    camera.updateMatrixWorld()
    mesh.userData.sort(camera);web.render(scene,camera)
    progress.value=frame;progress.style.setProperty('--pct',100*frame/(rows.length-1)+'%')
    $('counter').textContent='第 '+frame+' 帧'
    $('details').textContent=rendererInfo+(mode==='camera'?'　·　'+(frame/fps).toFixed(2)+' s':'')
    $('info').hidden=true
    canvas.dataset.view=mode;canvas.dataset.frame=frame
    if(running)schedule()
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(draw)}}
  const resize=()=>{
    w=Math.max(1,canvas.clientWidth);h=Math.max(1,canvas.clientHeight)
    web.setPixelRatio(Math.min(1.6,devicePixelRatio,Math.sqrt(2400000/(w*h))))
    web.setSize(w,h,false);schedule()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  progress.max=rows.length-1
  for(const k of ['free','above'])$(k).onclick=()=>top(k)
  $('reset').onclick=()=>top('free')
  $('camera').onclick=()=>{play(false);select('camera')}
  progress.oninput=()=>{play(false);frame=+progress.value;select('camera')}
  $('action').onclick=()=>{
    if(!running&&frame===rows.length-1)frame=0
    select('camera');play(!running)
  }
  const pointers=new Map()
  const delta=()=>{const [a,b]=[...pointers.values()];return b?Math.hypot(a.x-b.x,a.y-b.y):0}
  function release(e){pointers.delete(e.pointerId)}
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onpointerdown=e=>{
    if(mode==='camera')return
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release
  canvas.onpointermove=e=>{
    const p=pointers.get(e.pointerId)
    if(!p||mode==='camera')return
    const d=delta(),dx=e.clientX-p.x,dy=e.clientY-p.y
    p.x=e.clientX;p.y=e.clientY
    if(pointers.size>1){
      zoom=clamp(zoom*d/Math.max(1,delta()),.16,2.4)
    }else if(e.shiftKey||(e.buttons&2)){
      const s=zoom*9/Math.min(w,h)
      target.x=clamp(target.x-s*(dx*Math.cos(yaw)+dy*Math.sin(yaw)),-2,7.4)
      target.z=clamp(target.z-s*(-dx*Math.sin(yaw)+dy*Math.cos(yaw)),-5.7,2.5)
    }else{
      yaw-=dx*.0055;tilt=clamp(tilt+dy*.0055,.25,nearlyVertical)
      if(mode==='above')select('free')
    }
    schedule()
  }
  canvas.onwheel=e=>{
    if(mode==='camera')return
    e.preventDefault();zoom=clamp(zoom*Math.exp(clamp(e.deltaY,-150,150)*.0015),.16,2.4);schedule()
  }
  canvas.ondblclick=()=>top('free')
  canvas.addEventListener('webglcontextlost',()=>failed('显卡上下文已中断'))
  document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false)})
}
function failed(reason){
  $('info').hidden=false
  $('info').textContent=reason+'。请使用支持 WebGL 2 的浏览器，或'
  const link=document.createElement('a');link.href='/';link.textContent='返回环线回放'
  $('info').append(link)
  for(const el of document.querySelectorAll('button,input'))el.disabled=true
}
mount().catch(err=>{console.error(err);failed('三维地图加载失败')})
