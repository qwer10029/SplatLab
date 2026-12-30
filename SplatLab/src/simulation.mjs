import {scene,dist,sub,add} from './planner.mjs'
export function controller(map,route,yaw=-Math.PI/2){
 const P=route.points
 let car={p:P[0],yaw,i:0,length:0,trail:[P[0]],done:false}
 let stalled=0,last=0
 car.step=()=>{
  if(car.i>last){last=car.i;stalled=0}
  if(++stalled>220)throw Error('跟踪停滞，请在地图上重新选点')
  let {p,i}=car
  if(dist(p,P.at(-1))<.018){car.done=true;return}
  while(i+1<P.length&&dist(p,P[i+1])<=dist(p,P[i]))i++
  // A tight bend can leave the nearest sample in a local minimum after a turn.
  if(stalled>36)for(let k=i+2;k<P.length;k++){
   if(dist(p,P[k])<dist(p,P[i])&&map.check(p,P[k]))i=k
  }
  car.i=i
  let j=i
  while(j<P.length-1&&dist(p,P[j])<.085)j++
  if(j===i&&i<P.length-1)j++
  while(j>i+1&&!map.check(p,P[j]))j--
  car.look=P[j]
  let d=sub(P[j],p),e=Math.atan2(d[1],d[0])-car.yaw
  e=Math.atan2(Math.sin(e),Math.cos(e))
  car.yaw+=Math.max(-.09,Math.min(.09,e))
  if(Math.abs(e)>.35)return
  const q=add(p,[Math.cos(car.yaw),Math.sin(car.yaw)],.009)
  if(!map.check(p,q))throw Error('安全停车，请重新选择目标')
  car.length+=dist(p,q);car.p=q;car.trail.push(q)
 }
 return car
}

export function prepare(buffer,labels){
 const map=[]
 const world=scene(buffer,labels,(_,step)=>map.push(step))
 function run(start,end,car){
  const log={map,search:[],shorten:[],clip:[],smooth:[],verify:[],drive:[]}
  const route=world.plan(start,end,(stage,event)=>log[stage].push(event))
  const c=controller(world,route,car?.yaw)
  c.length=car?.length??0
  // Save only the controller state, not copies of the growing trail.
  while(!c.done){
   log.drive.push({p:c.p,yaw:c.yaw,length:c.length,look:c.look})
   c.step()
  }
  function compare(){
   let prev,risks=0
   const body=log.drive.map(({p,yaw})=>{
    const ends=[-.085,.085].map(d=>add(p,[Math.cos(yaw),Math.sin(yaw)],d))
    const ok=ends.every((q,j)=>world.check(prev?.[j]??q,q))
    if(!ok)risks++
    prev=ends
    return {ends,ok}
   })
   return {...route.compare(),body,risks}
  }
  return {...route,compare,obstacles:world.virtuals.slice(),log,start,end}
 }
 function reset(start,end,car,keep=0){
  const removed=world.virtuals.slice(keep)
  world.clearVirtualObstacle(keep)
  try{return run(start,end,car)}catch(err){
   for(const o of removed)world.addVirtualObstacle(...o.p,Math.sqrt(o.V[0]),Math.sqrt(o.V[2]))
   throw err
  }
 }
 function obstacleError(r,i,p){
  if(!world.check(p,p))return '请在空旷的地面上放置障碍'
  if(dist(p,r.end)<.21||dist(p,r.log.drive[i].p)<.21)return '障碍离机器狗或终点太近'
 }
 // Accept a clicked obstacle only if the whole replacement drive succeeds.
 function place(r,i,target){
  const car=r.log.drive[i],ahead=d=>r.log.drive.find(e=>e.length>=car.length+d)?.p
  const points=target?[target]:[.56,.78,.4,1.08,.28].map(ahead)
  for(const p of points){
   if(!p)continue
   const error=obstacleError(r,i,p)
   if(error){if(target)throw Error(error);continue}
   world.addVirtualObstacle(...p)
   try{return {...run(car.p,r.end,car),before:r.log.drive.slice(i).map(e=>e.p)}}
   catch{world.clearVirtualObstacle(r.obstacles.length)}
  }
  throw Error(target?'此处放障后无法通行，未放置':'前方没有合适的绕行空间，请回退几步或换条路线')
 }
 return {world,run,place,reset,obstacleError}
}

const clamp=(v,n)=>Math.max(0,Math.min(n-1,Math.trunc(v)))
export class Timeline {
 constructor(lengths){
  if(!lengths?.length||!lengths.every(n=>Number.isInteger(n)&&n>0))throw new TypeError('每个阶段至少需要一步')
  this.sizes=[...lengths]
  this.seek(0,0)
 }
 get done(){return this.stage===this.sizes.length-1&&this.index===this.sizes.at(-1)-1}
 seek(stage,index){
  this.stage=clamp(stage,this.sizes.length)
  this.index=clamp(index,this.sizes[this.stage])
  return this
 }
 move(delta){
  let s=this.stage,i=this.index+Math.trunc(delta)
  while(i<0&&s>0)i+=this.sizes[--s]
  while(s<this.sizes.length-1&&i>=this.sizes[s])i-=this.sizes[s++]
  return this.seek(s,i)
 }
}
