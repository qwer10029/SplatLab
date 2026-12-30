// Reproducibility checks for the tracked inputs. Run from any working directory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, statSync} from 'node:fs'

const root=new URL('../',import.meta.url)
const read=path=>readFileSync(new URL(path,root))
const size=path=>statSync(new URL(path,root)).size
const json=path=>JSON.parse(read(path))
const inputs=read('verification/project-inputs.sha256').toString('utf8').trim().split(/\r?\n/)
for(const entry of inputs){
  const [,expected,path]=/^([a-f0-9]{64})  (.+)$/.exec(entry) ?? []
  assert(path && !path.includes('..') && !path.startsWith('/') && !path.includes(':'),entry)
  assert.equal(createHash('sha256').update(read(path)).digest('hex'),expected,path)
}
console.log(inputs.length,'project input checksums match the experiment archive')
const jpeg=path=>{
  const data=read(path)
  assert(data.length>4 && data.readUInt16BE(0)===0xffd8 &&
    data.readUInt16BE(data.length-2)===0xffd9,'Missing or invalid JPEG: '+path)
}
for(const [id,n] of [['162144',75],['204032',67],['204032-loop',186]]){
  const base='local/video-'+id+'/'
  const {views,info,excluded,total}=json(base+'replay/poses.json')
  const {gaussians}=json(base+'grid.json')
  assert.equal(json(base+'config.json').goals.length,3)
  assert.equal(views.length,n)
  assert.equal(info.length,n)
  assert.equal(n+excluded.length,total)
  assert.equal(size(base+'room.splat'),32*gaussians)
  assert.equal(size(base+'semantic.bin'),gaussians)
  assert.equal(size(base+'replay/depth.bin'),n*320*180)
  for(let i=0;i<n;i++){
    assert(views[i].flat().every(Number.isFinite))
    const file=String(i).padStart(4,'0')+'.jpg'
    jpeg(base+'replay/'+file)
    if(id==='204032-loop')jpeg(base+'rendered/'+file)
  }
  console.log(id,gaussians,'Gaussians,',n,'replay poses and image/depth pairs OK')
}
