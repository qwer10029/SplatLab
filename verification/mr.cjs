// Local replay, production camera module. Start the unmodified offline server if required.
// Purely geometric reference ignores the depth gate. Its two plane equations are solved directly.
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const dest=process.env.VERIFY_DIR||path.join(__dirname,'retest')
fs.mkdirSync(dest,{recursive:true})
const annotations=JSON.parse(fs.readFileSync(path.join(__dirname,'labels.json'),'utf8').replace(/^\uFEFF/,'')).rows
const u='http://127.0.0.1:8791/'
let srv,browser
;(async()=>{
 if(!await fetch(u).then(r=>r.ok).catch(()=>false)){
  srv=spawn(process.execPath,['SplatLab/src/serve.mjs'],{windowsHide:true,stdio:'inherit'})
  await new Promise(r=>setTimeout(r,1100))
 }
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
 const result={engine:browser.version(),total:[],spots:[]}
 for(const key of ['room','classic','class']){
  const page=await browser.newPage({viewport:{width:1460,height:910}})
  await page.route('**/*',r=>r.request().url().startsWith(u)?r.continue():r.abort())
  page.on('pageerror',e=>console.log('Browser error',String(e).slice(0,220)))
  await page.goto(u+'?scene='+key)
  await page.waitForFunction(()=>document.getElementById('num')?.textContent)
  const data=await page.evaluate(async ({key,pts})=>{
   const {camera}=await import('/camera.mjs'),{prepare}=await import('/simulation.mjs')
   const binary=async f=>(await fetch('/'+key+'/'+f)).arrayBuffer()
   const json=async f=>(await fetch('/'+key+'/'+f)).json()
   const [buf,labels,meta,cfg,dep]=await Promise.all([binary('room.splat'),binary('semantic.bin'),json('poses.json'),json('config.json'),binary('depth.bin')])
   const lab=prepare(buf,new Uint8Array(labels)),depth=new Uint8Array(dep),r=lab.run(cfg.start,cfg.goals[0]),ec=r.log.drive[0]
   const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540
   const c=canvas.getContext('2d'),seek={value:0},render=camera(key,meta,c,seek,{checked:false})
   await render.load()
   const {views,K}=meta,fx=K[0][0]*1.2,fy=K[1][1]*1.2,cx=K[0][2]*1.2,cy=K[1][2]*1.2
   const out={key,n:views.length,checked:0,eligible:0,missing:0,masked:0,kept:0,diff:0,err:[],spots:[],frames:[]}
   for(const [i,M] of views.entries()){
    seek.value=i
    render(r,6,0,ec,false,null,true,true)
    if(!render.occlusion)throw Error('WebGL/depth unavailable')
    const item={i,kept:0,masked:0,max:0}
    function test(u,v,manual=false){
     const [a,b,c]=M,L=a.map((q,j)=>q-c[j]*(u-cx)/fx),T=b.map((q,j)=>q-c[j]*(v-cy)/fy)
     const det=L[0]*T[2]-L[2]*T[0],x=(L[2]*T[3]-T[2]*L[3])/det,z=(L[3]*T[0]-T[3]*L[0])/det
     const Z=c[0]*x+c[2]*z+c[3],d=depth[i*320*180+Math.floor(v/3)*320+Math.floor(u/3)]
     const valid=Z>.1&&Z<20&&Number.isFinite(Z),mask=!!(valid&&d&&d*.025+.055<Z),p=render.ground(u/960,v/540)
     const proj=p?render.project(p,0,false):null,err=proj?Math.hypot(proj[0]-u,proj[1]-v):null
     if(manual)return {x:u,y:v,raw:valid,mask,pass:!!p,depth:d*.025,Z,err}
     out.checked++
     if((valid&&!mask)!==!!p)out.diff++
     if(valid)out.eligible++
     if(valid&&!d)out.missing++
     if(mask){out.masked++;item.masked++}
     if(p){
      out.kept++;item.kept++
      item.max=Math.max(item.max,err)
      if(!Number.isFinite(err)||Math.hypot(p[0]-x,p[1]-z)>1e-5)throw Error('Coordinate mismatch')
     }
    }
    for(let y=15;y<540;y+=30)for(let x=15;x<960;x+=30)test(x,y)
    out.frames.push(item)
    const labels=pts.find(a=>a[0]===key&&a[1]===i)
    if(labels){
     const dots=[]
     for(const tag of ['floor','foreground'])for(const [x,y] of labels[tag==='floor'?2:3]){
      const m={key,i,frame:meta.info[i].frame,tag,...test(x*2,y*2,true)};dots.push(m);out.spots.push(m)
     }
     // Export an inspection plot of the predefined coordinates on the original held-out RGB frame.
     const im=new Image();im.src='/'+key+'/'+String(i).padStart(4,'0')+'.jpg';await im.decode()
     c.drawImage(im,0,0,960,540)
     for(const p of dots){
      c.beginPath();c.arc(p.x,p.y,13,0,Math.PI*2)
      c.fillStyle=p.tag==='floor'?'#086ec4':'#bf4200';c.fill();c.strokeStyle='#fff';c.lineWidth=3;c.stroke()
      if(p.pass!==(p.tag==='floor')){c.beginPath();c.arc(p.x,p.y,21,0,Math.PI*2);c.lineWidth=5;c.strokeStyle='#191919';c.stroke();c.lineWidth=2.8;c.strokeStyle='#ffe74a';c.stroke()}
     }
     out['img'+i]=canvas.toDataURL('image/jpeg',.94)
    }
   }
   return out
  },{key,pts:annotations})
  assert.equal(data.diff,0)
  for(const f of Object.keys(data).filter(k=>k.startsWith('img'))){
   fs.writeFileSync(path.join(dest,key+'-'+f.slice(3)+'.jpg'),Buffer.from(data[f].split(',')[1],'base64'));delete data[f]
  }
  result.spots.push(...data.spots);delete data.spots
  result.total.push(data)
  console.log(key,data.n,data.checked,data.kept,data.masked,Math.max(...data.frames.map(x=>x.max)))
  fs.writeFileSync(path.join(dest,'mr.json'),JSON.stringify(result,null,1))
  await page.close()
 }
 assert.equal(result.spots.length,96)
 for(let tag of ['floor','foreground']){
  let p=result.spots.filter(x=>x.tag===tag);console.log(tag,'n, no-depth pass, actual pass, missing-depth',p.length,p.filter(v=>v.raw).length,p.filter(v=>v.pass).length,p.filter(v=>!v.depth).length)
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(srv)srv.kill()})
