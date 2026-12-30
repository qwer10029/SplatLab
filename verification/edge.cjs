// Measure trusted target-button clicks in the existing offline application, not synthetic events.
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const dest=process.env.VERIFY_DIR||path.join(__dirname,'retest')
fs.mkdirSync(dest,{recursive:true})
const u='http://127.0.0.1:8791/'
let srv,browser
;(async()=>{
 if(!await fetch(u).then(r=>r.ok).catch(()=>false)){
  srv=spawn(process.execPath,['SplatLab/src/serve.mjs'],{windowsHide:true,stdio:'inherit'})
  await new Promise(r=>setTimeout(r,1100))
 }
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
 const result={engine:browser.version(),preheat:5,repeats:31,series:[]}
 for(const [key,counts] of [['room',[214,268,307]],['classic',[465,447,215]]]){
  const page=await browser.newPage({viewport:{width:1460,height:910},deviceScaleFactor:1})
  await page.route('**/*',r=>r.request().url().startsWith(u)?r.continue():r.abort())
  page.on('pageerror',e=>console.log('Browser error',String(e).slice(0,220)))
  await page.goto(u+'?scene='+key)
  await page.waitForFunction(()=>document.getElementById('num')?.textContent)
  await page.evaluate(()=>{
    window.taps=[];window.timing=[]
    window.perfObserver=new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.name==='click')window.timing.push({t:e.startTime,paint:e.duration,dispatch:e.processingEnd-e.processingStart})})
    window.perfObserver.observe({type:'event',buffered:false,durationThreshold:16})
    window.addEventListener('click',e=>{
      const target=e.target.closest('#goals button')
      if(!target)return
      window.taps.push({target:target.innerText,t:e.timeStamp,valid:e.isTrusted})
    },true)
    window.addEventListener('click',e=>{
      const target=e.target.closest('#goals button')
      if(!target)return
      const t=window.taps.at(-1)
      t.sync=performance.now()-t.t
      t.num=document.getElementById('num').innerText
      t.minK=document.getElementById('margin').innerText
      t.status=document.getElementById('status').innerText
    })
  })
  for(let n=0;n<36;n++)for(const i of [1,2,0]){
   await page.locator('#goals button').nth(i).click()
   await page.waitForTimeout(135)
   assert.equal(await page.locator('#num').innerText(),'1 / '+counts[i])
  }
  await page.waitForTimeout(450)
  const {taps,timing}=await page.evaluate(()=>({taps,timing}))
  assert(taps.length===108&&taps.every(v=>v.valid))
  for(const r of taps){const e=timing.find(v=>Math.abs(v.t-r.t)<1);if(e)Object.assign(r,e)}
  const rows=taps.map((x,i)=>({...x,round:1+Math.floor(i/3),warmup:i<15,scene:key}))
  result.series.push(...rows)
  console.log(key,taps.length,'unreported events',taps.filter(v=>!v.paint).length,'min/max sync',Math.min(...taps.map(x=>x.sync)),Math.max(...taps.map(x=>x.sync)))
  fs.writeFileSync(path.join(dest,'edge.json'),JSON.stringify(result,null,1))
  await page.close()
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(srv)srv.kill()})
