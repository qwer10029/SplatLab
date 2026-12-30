// Standalone acceptance checks for both the working copy and a freshly extracted archive.
import {server} from './serve.mjs'
import {buildTour} from './tour.mjs'
import {prepare} from './runtime/simulation.mjs'
import {dist,add} from './runtime/planner.mjs'
import {readFileSync,statSync} from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const file=p=>new URL(p,import.meta.url)
const asset=p=>file('../local/video-204032-loop/'+p)
const read=p=>readFileSync(asset(p))
const json=p=>JSON.parse(read(p))
const preview=JSON.parse(read('preview.js').toString('utf8').trim().replace(/^window\.LOOP_DATA=/,'').replace(/;$/,''))
const config=json('config.json'),plan=json('navigation.json'),score=json('metrics.json')
const sequence=json('sequence.json'),replay=json('replay/poses.json'),grid=json('access.json')
const raw=read('room.splat'),labels=read('semantic.bin')
assert.equal(raw.length,32*score.gaussians)
assert.equal(labels.length,score.gaussians)
assert.equal(grid.loop,true)
assert.deepEqual(preview.access,grid.component)
assert.deepEqual(preview.summary,score)
assert.deepEqual(preview.sequence,sequence.summary)
assert.equal(sequence.rows.length,score.inputFrames)
assert.equal(preview.track.length,score.registered)
assert.equal(sequence.summary.passed,sequence.summary.heldOut)
assert.equal(sequence.summary.keyframes+sequence.summary.passed,sequence.rows.length)
assert.equal(replay.views.length,replay.info.length)
assert.equal(replay.total,replay.views.length)
assert.equal(statSync(asset('replay/depth.bin')).size,replay.total*320*180)
let maxJump=0
const train=new Set(preview.keyframes)
for(const [i,row] of sequence.rows.entries()){
  assert.equal(i,row.frame)
  assert.equal(row.train,train.has(i))
  assert.equal(row.method,row.train?'bundle':'PnP')
  assert(row.train||(row.delta<=.15&&row.degrees<=6))
  assert(Number.isFinite(row.psnr))
  if(i)maxJump=Math.max(maxJump,Math.hypot(...row.C.map((v,k)=>v-sequence.rows[i-1].C[k])))
}
const a=sequence.rows[0].C,b=sequence.rows.at(-1).C
assert(Math.abs(Math.hypot(a[0]-b[0],a[2]-b[2])-score.firstLastXZ)<1e-8)
for(const [j,info] of replay.info.entries()){
  assert.equal(preview.cameras[j+1].frame,info.frame)
  assert.equal(train.has(info.frame),false)
  const id=String(j).padStart(4,'0')
  for(const dir of ['rendered','replay']){
    const img=read(dir+'/'+id+'.jpg')
    assert.equal(img.readUInt16BE(0),0xffd8)
    assert.equal(img.readUInt16BE(img.length-2),0xffd9)
  }
}
const lab=prepare(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),labels)
const legs=buildTour(lab,config).lap
assert.equal(legs.length,4)
const actual=legs.flatMap(p=>p.log.drive)
assert.equal(actual.length,plan.steps)
assert.equal(preview.pins.length,plan.steps)
let previous
for(const [i,car] of actual.entries()){
  const {p,yaw,length}=car
  const sample=[...p,yaw,length]
  assert(sample.every((n,k)=>Math.abs(n-plan.route[i][k])<1e-7))
  assert(sample.every((n,k)=>Math.abs(n-preview.dog[i][k])<.000001))
  const [j,u,v]=preview.pins[i]
  assert(Number.isFinite(u)&&Number.isFinite(v)&&u>0&&v>0&&u<960&&v<540)
  const ray=replay.views[j].map(r=>r[0]*p[0]+r[2]*p[1]+r[3])
  const project=i=>1.2*(replay.K[i][i]*ray[i]/ray[2]+replay.K[i][2])
  assert(ray[2]>.1&&Math.abs(project(0)-u)<.51&&Math.abs(project(1)-v)<.51)
  const parts=[-.085,0,.085].map(offset=>add(p,[Math.cos(yaw),Math.sin(yaw)],offset))
  for(const [k,point] of parts.entries())assert(lab.world.check(previous?.[k]??point,point))
  previous=parts
}
assert(dist(actual.at(-1).p,config.start)<.018)
assert(Math.abs(actual.at(-1).length-plan.length)<1e-5)
for(const goal of config.goals){
  const route=lab.reset(config.start,goal)
  assert(route.minK>1.00001)
  const detour=lab.place(route,0)
  assert.equal(detour.obstacles.length,1)
  lab.world.clearVirtualObstacle(0)
}
const app=server()
try{
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const url='http://127.0.0.1:'+app.address().port
  for(const entry of ['/','/index.html','/loop.css','/loop.js','/map.js','/orbit.html','/orbit.mjs','/splats.mjs',
            '/three.js','/loop.mp4','/tour.mjs','/nav/','/nav/app.mjs','/nav/style.css','/nav/camera.mjs',
            '/nav/dog.mjs','/nav/notes.mjs','/nav/simulation.mjs','/nav/planner.mjs','/nav/draw.mjs',
            '/nav/class/config.json','/nav/class/semantic.bin','/nav/class/depth.bin','/nav/class/poses.json',
            '/nav/class/0185.jpg',...['preview.js','top.jpg','ends/real-0.jpg','ends/rendered-661.jpg','sequence.json',
            'room.splat','replay/0000.jpg','rendered/0185.jpg'].map(n=>'/local/video-204032-loop/'+n)]){
    const response=await fetch(url+entry,{method:'HEAD'})
    assert.equal(response.status,200,entry)
    assert(+response.headers.get('content-length')>0,entry)
  }
  const model=await fetch(url+'/nav/class/room.splat')
  assert(raw.equals(Buffer.from(await model.arrayBuffer())))
  const partial=await fetch(url+'/loop.mp4',{headers:{Range:'bytes=0-31'}})
  assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,32)
  for(const path of ['/local/video-204032/room.splat','/nav/room/room.splat','/local/video-current','/SplatLab/src/app.mjs','/local/VID_20261221_204032.mp4']){
    assert.equal((await fetch(url+path)).status,404,path)
  }
}finally{app.closeAllConnections();app.close()}
console.log(JSON.stringify({registered:train.size,heldOut:sequence.summary.passed,firstLastXZ:score.firstLastXZ,
  largestFrameStep:maxJump,simulationSteps:actual.length,loop:plan.winding,distance:plan.length,gap:plan.gap,
  minK:plan.minK,connectedCells:grid.component.length,presets:config.goals.length,server:'passed'},null,2))
