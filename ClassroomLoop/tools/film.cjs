// Data visualisation of the actual, calibrated camera centres and quantised 3DGS renders.
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..','..'),dest=path.join(root,'ClassroomLoop')
const scene=path.join(root,'local','video-204032-loop'),work=path.join(root,'work','classroom-loop')
const source=path.join(work,'movie')
global.window=globalThis
require('../map.js')
require(path.join(scene,'preview.js'))
const data=window.LOOP_DATA,clip=JSON.parse(fs.readFileSync(path.join(source,'meta.json')))
const bright='#f4f8fa',dim='#aabbc5',mint='#69f7cd',orange='#ff9261',back='#0a1118'
function text(g,s,x,y,size,color=bright,weight=400,align='left'){
  g.save();g.font=weight+' '+size+'px "Microsoft YaHei","Noto Sans SC","Segoe UI",sans-serif'
  g.textAlign=align;g.textBaseline='middle';g.fillStyle=color;g.fillText(s,x,y);g.restore()
}
function box(g,x,y,w,h,color,r=0){
  g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()
}
function photo(g,img,x,y,w,h){
  g.save();g.beginPath();g.roundRect(x,y,w,h,14);g.clip()
  g.drawImage(img,x,y,w,h);g.restore()
  g.lineWidth=1;g.strokeStyle='#2a3d46';g.stroke()
}
function keys(g,x,y){
  for(const [j,c,label] of [[0,mint,'起点'],[1,orange,'终点']]){
    box(g,x+94*j,y-7,14,14,c,7);text(g,label,x+94*j+24,y,21)
  }
}
async function render(){
  const img=await loadImage(path.join(scene,'top.jpg'))
  const map=createCanvas(1650,1396),g=map.getContext('2d')
  const points=clip.rows.map(r=>[r.C[0],r.C[2],Math.atan2(r.M[2][2],r.M[2][0])])
  const full=prepareMap(g,img,{...data,track:points})
  const summary=clip.summary,metrics=data.summary
  full.base(false,false);full.draw({staticView:true})
  text(g,'观测不足',785,770,32,'#94a9b5',400,'center')
  box(g,1260,80,200,5,bright);box(g,1260,66,5,18,bright);box(g,1455,66,5,18,bright)
  text(g,'1 m',1360,42,31,bright,500,'center')
  const still=createCanvas(1420,1308),a=still.getContext('2d')
  box(a,0,0,1420,1308,back)
  text(a,'教室环线',39,52,39,bright,700)
  text(a,'3DGS 俯视图',239,56,24,dim,500)
  text(a,'相机轨迹',964,54,23,mint,600)
  keys(a,1128,54)
  photo(a,map,38,102,1344,1137)
  text(a,'首尾水平间距约 '+metrics.firstLastXZ.toFixed(2)+' m',40,1275,23)
  text(a,'首尾共享 '+metrics.firstLastTracks+' 个三维特征点',420,1275,23)
  text(a,'单目估算尺度 · 黑色区域缺少有效观测',1380,1275,22,dim,400,'right')
  fs.writeFileSync(path.join(dest,'overview.jpg'),still.encodeSync('jpeg',95))
  const movie=createCanvas(1920,1080),b=movie.getContext('2d')
  const show=async i=>{
    const row=clip.rows[i],file=String(i).padStart(4,'0')+'.jpg'
    const [real,synth]=await Promise.all(['real','rendered'].map(name=>loadImage(path.join(source,name,file))))
    full.base(false,false);full.draw({index:i,pose:points[i]})
    text(g,'观测不足',785,770,32,'#94a9b5',400,'center')
    box(b,0,0,1920,1080,back)
    text(b,'教室环线',48,52,41,bright,700)
    text(b,'实拍与重建对照',262,57,24,dim,500)
    text(b,'建图关键帧  '+summary.keyframes,925,56,23,dim)
    text(b,'其余帧定位  '+summary.passed+' / '+summary.heldOut,1170,56,23,dim)
    text(b,'首尾水平间距约 '+metrics.firstLastXZ.toFixed(2)+' m',1870,56,25,mint,600,'right')
    photo(b,map,48,105,1038,878)
    keys(b,869,151)
    box(b,65,912,232,52,'#0b141cf0',10)
    text(b,'相机轨迹',82,939,22,bright)
    box(b,197,936,75,5,mint,2);box(b,228,932,13,13,bright,7)
    for(const [y,pic,title] of [[105,real,'原片实拍'],[553,synth,'3DGS 重建']]){
      photo(b,pic,1108,y,764,430)
      box(b,1126,y+17,164,46,'#09111ae0',8)
      text(b,title,1208,y+40,23,bright,600,'center')
    }
    text(b,(i/clip.fps).toFixed(2)+' s',49,1031,24,bright,600)
    box(b,181,1028,1073,6,'#33444e',3);box(b,181,1028,Math.max(1,1073*i/(clip.rows.length-1)),6,mint,3)
    box(b,173+1073*i/(clip.rows.length-1),1022,18,18,bright,9)
    text(b,'第 '+String(i).padStart(3,'0')+' 帧',1302,1031,22,bright)
    text(b,'单目估算尺度  ·  黑色区域缺少有效观测',1872,1031,21,dim,400,'right')
  }
  if(!process.argv.includes('--encode')){
    await show(215)
    fs.writeFileSync(path.join(work,'proof.jpg'),movie.encodeSync('jpeg',94))
    return
  }
  const file=path.join(dest,'loop.mp4')
  const args=['-loglevel','error','-n','-f','rawvideo','-pix_fmt','rgba','-s','1920x1080','-r',String(clip.fps),
     '-i','pipe:0','-an','-vcodec','libx264','-threads','6','-preset','fast','-crf','17','-pix_fmt','yuv420p',
     '-movflags','+faststart',file]
  if(fs.existsSync(file))throw Error('Refusing to overwrite '+file)
  const encoder=spawn('ffmpeg',args,{stdio:['pipe','ignore','inherit'],windowsHide:true})
  const done=once(encoder,'close')
  try{
    for(let i=0;i<clip.rows.length;i++){
      await show(i)
      const frame=Buffer.from(movie.data())
      if(!encoder.stdin.write(frame))await once(encoder.stdin,'drain')
      if(i%150===0)console.log('frame',i)
    }
  }finally{encoder.stdin.end()}
  const [code]=await done
  if(code!==0)throw Error('ffmpeg exit code '+code)
  console.log(file,fs.statSync(file).size)
}
render().catch(e=>{console.error(e);process.exitCode=1})
