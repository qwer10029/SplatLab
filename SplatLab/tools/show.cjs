const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('child_process')
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
 const p=await browser.newPage({viewport:{width:1600,height:900}})
 const record=process.argv.includes('record')
 // Step the driver's animation only. Keep performance.now() real for the planner timings.
 if(record)await p.addInitScript(()=>{
  const raf=window.requestAnimationFrame.bind(window)
  let frame,now
  window.requestAnimationFrame=f=>f.name==='loop'?(frame=f):raf(f)
  window.advance=reset=>{if(reset)now=performance.now();frame(now+=1000/15)}
 })
 p.on('pageerror',e=>console.error('ERROR',e.message))
 p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())})
 for(const key of ['room','class']){
  await p.goto('http://127.0.0.1:8791/?scene='+key)
  await p.waitForFunction(()=>document.getElementById('num').textContent!=='',null,{timeout:9000})
  const snap=async name=>!record&&p.screenshot({path:'media/'+key+'-'+name+'.jpg',quality:90})
  await snap('studio')
  const first=await p.innerText('#num')
  await p.click('#next');assert.notEqual(await p.innerText('#num'),first)
  await p.click('#prev');assert.equal(await p.innerText('#num'),first)
  const tabs=p.locator('#steps button')
  const jump=async v=>p.locator('#scrub').evaluate((e,v)=>{e.value=Math.round(v*e.max);e.dispatchEvent(new Event('input'))},v)
  for(let j=0;j<7;j++){
   await tabs.nth(j).click();await jump(.48);await snap(j)
   console.log(key,j,await p.innerText('#num'),await p.innerText('#detail'))
  }
  await jump(1);assert.match(await p.innerText('#detail'),/已到达/)
  if(!record)continue
  const target='media/'+key+'.mp4',tmp='work/'+key+'.new.mp4'
  const proc=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','15','-vcodec','mjpeg','-i','-','-pix_fmt','yuv420p','-vcodec','libx264','-crf','18','-movflags','+faststart',tmp],{stdio:['pipe','inherit','inherit']})
  const exit=new Promise(resolve=>proc.on('exit',resolve))
  async function frame(n){
   const buf=await p.screenshot({type:'jpeg',quality:91})
   for(let t=0;t<n;t++)if(!proc.stdin.write(buf))await new Promise(r=>proc.stdin.once('drain',r))
  }
  await jump(0);await frame(24)
  for(let j=0;j<6;j++){
    await tabs.nth(j).click()
    let steps=[23,55,35,43,24,39][j]
    for(let k=0;k<=steps;k++){
     let t=k/steps
     if(j===4)t=t**3
     await jump(t);await frame(k===steps?15:k===0?9:1)
    }
  }
  await p.click('#margin');await frame(24)
  await tabs.last().click()
  if(key==='room'){
   await p.click('#example');await p.uncheck('#depth');await frame(27)
   await p.check('#depth');await frame(27)
  }
  await p.click('#compare');await frame(35)
  await p.locator('#goals button').first().click()
  await p.click('#play')
  for(let k=0;k<230;k++){
   await p.evaluate(k=>window.advance(k===0||k===31),k)
   if(k===30){
    await frame(10);await p.click('#virtual')
    assert.equal(await p.innerText('#clear'),'清空障碍 1')
    await frame(24)
   }
   await frame(1)
   if((await p.innerText('#detail')).includes('已到达'))break
  }
  assert.match(await p.innerText('#detail'),/已到达/)
  await frame(22);proc.stdin.end();assert.equal(await exit,0)
  require('node:fs').renameSync(tmp,target)
  console.log('Recorded',target)
 }
 }finally{await browser.close()}
})()
