const {chromium}=require("playwright"),fs=require('fs'),{spawn}=require('child_process')
let srv,browser
;(async()=>{
 const u="http://127.0.0.1:8791/"
 if(!await fetch(u).then(r=>r.ok).catch(()=>false)) {
  srv=spawn(process.execPath,['SplatLab/src/serve.mjs'],{windowsHide:true,stdio:'inherit'})
  await new Promise(r=>setTimeout(r,750))
 }
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1460,height:910},deviceScaleFactor:1})
 await page.route('**/*',r=>r.request().url().startsWith(u)?r.continue():r.abort())
 page.on('pageerror',e=>console.log(e))
 const jump=async t=>page.locator('#scrub').evaluate((e,k)=>{e.value=Math.round(k*e.max);e.dispatchEvent(new Event('input'))},t)
 const save=async name=>{await page.mouse.move(1,1);await page.waitForTimeout(175);console.log(name,await page.locator('#detail').innerText());await page.locator("main").screenshot({path:require('path').join(__dirname,'/')+name+'.png'})}
 const dest=require('path').join(__dirname,'/'),assert=require('node:assert/strict')
 const go=async name=>{await page.goto(u+'?scene='+name);await page.waitForFunction(()=>document.getElementById('num')?.textContent);await page.waitForTimeout(200)}
 const map=page.locator('#map')
 const canvas=async name=>fs.writeFileSync(dest+name+'.png',Buffer.from(await map.evaluate(e=>e.toDataURL().split(',')[1]),'base64'))
 await go('classic')
 if(await page.locator('#fit').innerText()==='全图')await page.locator('#fit').click()
 await canvas('old')
 await go('class')
 const click=async (x,z)=>{
  const b=await map.boundingBox()
  return page.mouse.click(b.x+b.width*(.5+(x-2.65)*106.08/1200),b.y+b.height*(.5+(z+1.58)*106.08/744))
 }
 const mode=i=>page.locator('#modes button').nth(i).click()
 const snap=async()=>page.evaluate(()=>Object.fromEntries(['num','detail','stats','margin','status','clear'].map(i=>[i,document.getElementById(i).innerText])))
 await mode(0);await click(.05,-2.6);await mode(1);await click(.05,-1.8)
 console.log('base',await snap())
 await canvas('short')
 await mode(2)
 await page.evaluate(()=>{
  window.samples=[];window.events=[];
  const obs=new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.name==='click')window.events.push({start:e.startTime,duration:e.duration,processing:e.processingEnd-e.processingStart,id:e.interactionId})})
  obs.observe({type:'event',buffered:false,durationThreshold:16})
  window.addEventListener('click',e=>{
   if(!['map','undo'].includes(e.target.id))return
   const s={target:e.target.id,start:e.timeStamp,handler:performance.now(),trusted:e.isTrusted}
   window.samples.push(s)
   requestAnimationFrame(()=>{s.frame=performance.now()-s.start;requestAnimationFrame(()=>s.two=performance.now()-s.start)})
  },true)
  window.addEventListener('click',e=>{if(['map','undo'].includes(e.target.id)){const s=window.samples.at(-1);s.sync=performance.now()-s.handler}})
 })
 const N=Number(process.argv[2]||1)
 for(let i=0;i<N;i++){
  if(i>0){await page.locator('#undo').click();await page.waitForTimeout(155);const c=await snap();assert.equal(c.num,'1 / 120');await page.evaluate(c=>Object.assign(window.samples.at(-1),c),c)}
  await click(.05,-2.2)
  await page.waitForTimeout(160)
  const b=await snap()
  if(i===0)console.log('block',b)
  assert.equal(b.clear,'清空障碍 1')
  assert.equal(b.num,'1 / 1460');assert.equal(b.margin,'最小 K* 1.0396');if(i===0){await canvas('long');await save('long-ui')}
  await page.evaluate(b=>{Object.assign(window.samples.at(-1),b)},b)
 }
 await page.locator('#undo').click();await page.waitForTimeout(160);const d=await snap();assert.equal(d.num,'1 / 120');await page.evaluate(d=>Object.assign(window.samples.at(-1),d),d);const result=await page.evaluate(()=>({events:window.events,samples:window.samples,navigator:navigator.userAgent}))
 result.edge=browser.version()
 for(const s of result.samples){
  const evt=result.events.find(e=>Math.abs(e.start-s.start)<1)
  if(evt)s.paint=evt.duration
 }
 console.log('measured',result.samples.length,result.samples.filter(r=>r.paint).length,result.samples[0])
 fs.writeFileSync(dest+'edge-'+N+'.json',JSON.stringify(result,null,1))
 await click(.05,-2.20);await page.waitForTimeout(200);await jump(1);console.log('end',await snap());await canvas('finish')
 await page.locator('#compare').click();console.log('compare',await snap())
 await page.locator('#compare').click();await page.locator('#steps button').nth(1).click();await jump(1);await canvas('search-full')
 await page.locator('#margin').click();console.log('margin',await snap())
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(srv)srv.kill()})
