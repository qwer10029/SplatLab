// Distinguish camera frames from polls. Repeated responses never extend freshness.
export class Gate {
 state='waiting'
 seen=-Infinity
 good=-Infinity
 streak=0
 update(now,stamp,ok){
  if(Number.isFinite(this.good)&&now-this.good>1200){
   this.state='lost'
   this.streak=0
  }
  if(!Number.isFinite(stamp)||stamp<=this.seen)return this.state
  this.seen=stamp
  if(!ok||now-stamp>1200||stamp-now>500){
   this.streak=0
   if(this.state==='ready')this.state='hold'
   return this.state
  }
  this.good=stamp
  if(this.state!=='lost'||++this.streak>=2)this.state='ready'
  return this.state
 }
}

const sceneName=s=>({room:'房间',class:'教室环线',classic:'旧教室'}[s]||s||'未知')
const mapName=s=>({room:'video-162144',class:'video-204032-loop',classic:'video-204032'}[s])

// Select the map once when live is activated; polling and mismatched tabs never reselect it.
export async function selectScene(scene){
 const res=await fetch('/scene?scene='+scene,{method:'POST',headers:{'X-Lab':'1'},signal:AbortSignal.timeout(8000)})
 if(!res.ok)throw Error('无法切换场景，请重试')
 const meta=await res.json()
 if(meta.scene!==scene||meta.map!==mapName(scene))throw Error('地图版本不一致，请重新启动教室服务')
}

// Only use the pose and depth belonging to the visible JPEG and the requested scene.
export function phoneFeed(width,redraw,scene='room'){
 const gate=new Gate(),image=document.createElement('canvas'),h=width*9/16
 image.width=width;image.height=h
 const ctx=image.getContext('2d')
 let closed=false,timer,previous,frame,at=0,turn=1,mismatch=false,problem='',sent=0,sending=false
 const drop=()=>{at=0;frame=null;ctx.resetTransform();ctx.clearRect(0,0,width,h)}
 const feed={
  get state(){return mismatch?'mismatch':gate.update(Date.now(),null,false)},
  get stale(){return Date.now()-at>1200},
  get frame(){return this.state==='ready'?frame:{image:at?image:null,stale:this.stale}},
  get notice(){return problem||(!at?'请用 USB 连接手机并保持 Chrome 相机页在前台。也可点「返回录像」开始演示。':'')},
  get label(){
   if(mismatch)return '地图已切换'
   if(problem)return '等待定位'
   if(!at)return '等待手机连接'
   if(this.stale)return '信号中断 · 等待重新定位'
   return {waiting:'正在定位 · 请对准'+sceneName(scene)+'地面',hold:'短时失配 · 仅显示实拍',lost:'等待重新定位 · 仅显示实拍'}[this.state]||frame.label
  },
  publish(r,s,e,moving,overlay,occlusion){
   if(closed||sending||!frame?.phoneClient||this.state!=='ready'||Date.now()-sent<85)return
   const msg={scene,map:mapName(scene),stamp:frame.stamp,show:overlay&&s===6}
   if(msg.show){
    const step=Math.max(1,Math.ceil(r.points.length/145))
    const points=r.points.filter((_,j)=>j%step===0||j===r.points.length-1)
    Object.assign(msg,{p:e.p,yaw:e.yaw,length:e.length,moving,occlusion,points})
   }
   sent=Date.now();sending=true
   fetch('/drive',{method:'POST',headers:{'X-Lab':'1','Content-Type':'application/json'},
      body:JSON.stringify(msg),signal:AbortSignal.timeout(850)}).catch(()=>{}).finally(()=>{sending=false})
  },
  stop(){closed=true;clearTimeout(timer)}
 }
 async function poll(){
  try{
   const res=await fetch('/live?since='+gate.seen/1000+'&map='+mapName(scene),{signal:AbortSignal.timeout(900)})
   if(!res.ok)throw Error('live')
   const data=await res.json()
   if(closed)return
   const {pose,stamp,jpg,depth,scene:reported}=data,ms=stamp*1000
   if(reported!==scene||data.map!==mapName(scene)){
    mismatch=true
    problem='实时地图已切换，请点本页的「重新连接」切回'+sceneName(scene)
    drop()
    if(Number.isFinite(ms)&&ms>gate.seen)gate.seen=ms
    gate.state='lost';gate.good=-Infinity;gate.streak=0
    return
   }
   mismatch=false
   if(!data.unchanged)problem=data.failed?'地图加载失败，请检查定位文件':!data.ready?'正在加载'+sceneName(scene)+'地图，手机画面可继续查看':''
   if(!(ms>gate.seen))return
   if(!jpg||Date.now()-ms>1200)return gate.update(Date.now(),ms,false)
   const img=new Image();img.src='data:image/jpeg;base64,'+jpg;await img.decode()
   if(closed)return
   if(pose?.turn)turn=pose.turn
   ctx.resetTransform()
   if(img.height>img.width){
    ctx.translate(width/2,h/2);ctx.rotate(turn*Math.PI/2);ctx.drawImage(img,-h/2,-width/2,h,width)
   }else ctx.drawImage(img,0,0,width,h)
   at=ms
   if(gate.update(Date.now(),ms,!!pose)==='ready'){
    frame={M:pose.M,image,stamp,phoneClient:data.phoneClient,f:width*pose.focal/Math.max(img.width,img.height),label:'USB 实时 · '+pose.inliers+' 内点 · '+pose.error+' px',
     depth:depth&&Uint8Array.from(atob(depth),c=>c.charCodeAt(0))}
   }
  }catch{
   if(!closed&&!mismatch)problem='实时服务连接异常，正在重试'
  }finally{
   if(!closed){
    timer=setTimeout(poll,75)
    const next=at+':'+feed.state+':'+feed.stale+':'+problem
    if(previous!==next){previous=next;redraw()}
   }
  }
 }
 poll()
 return feed
}
