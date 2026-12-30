// Use the very same WebGL dog, camera extrinsics and obstacle depth as the desktop.
// The source canvas contains only sensor pixels. Never recapture the augmented canvas.
import {camera} from './camera.mjs'

export function phoneView(display){
 const surface=document.createElement('canvas')
 surface.width=960;surface.height=540
 const img=document.createElement('canvas')
 img.width=960;img.height=540
 const raw=img.getContext('2d'),out=display.getContext('2d')
 const paint=camera('class',{info:[{}]},surface.getContext('2d'),{value:0},{checked:false})
 return (sensor,{drive,pose,depth})=>{
  if(!pose||!drive)return false
  const {width:w,height:h}=sensor,turn=h>w?pose.turn:0
  if(h>w&&!turn)return false
  raw.setTransform(1,0,0,1,480,270)
  raw.rotate(turn*Math.PI/2)
  const W=turn?540:960,H=turn?960:540
  raw.drawImage(sensor,-W/2,-H/2,W,H)
  const e={p:drive.p,yaw:drive.yaw,length:drive.length}
  const r={points:drive.points,log:{drive:[e]},obstacles:[],start:drive.points[0],end:drive.points.at(-1)}
  const live={image:img,M:pose.M,f:960*pose.focal/Math.max(w,h),
      depth:depth?Uint8Array.from(atob(depth),x=>x.charCodeAt(0)):null}
  paint(r,6,0,e,drive.moving,live,drive.occlusion,true)
  if(display.width!==W||display.height!==H){display.width=W;display.height=H}
  out.setTransform(1,0,0,1,W/2,H/2)
  out.rotate(-turn*Math.PI/2)
  out.drawImage(surface,-480,-270)
  return true
 }
}
