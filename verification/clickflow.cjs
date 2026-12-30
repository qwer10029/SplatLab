// Browser-level integration test. Use the annotations in labels.json verbatim.
// Click the production photo canvas with trusted pointer events. No application code is changed.
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const dest=process.env.VERIFY_DIR||path.join(__dirname,'retest')
fs.mkdirSync(dest,{recursive:true})
const atCenter=process.argv.includes('--centers'),shift=atCenter ? .5 : 0
const annotations=JSON.parse(fs.readFileSync(path.join(__dirname,'labels.json'),'utf8').replace(/^\uFEFF/,'')).rows
const u='http://127.0.0.1:8791/'
let srv,browser
;(async()=>{
 if(!await fetch(u).then(r=>r.ok).catch(()=>false)){
  srv=spawn(process.execPath,['SplatLab/src/serve.mjs'],{windowsHide:true,stdio:'inherit'})
  await new Promise(r=>setTimeout(r,1100))
 }
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
 const result={engine:browser.version(),shift,baseline:{},rows:[]}
 for(const key of ['room','classic']){
  const page=await browser.newPage({viewport:{width:1460,height:910},deviceScaleFactor:1})
  await page.route('**/*',r=>r.request().url().startsWith(u)?r.continue():r.abort())
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(u+'?scene='+key)
  await page.waitForFunction(()=>document.getElementById('num')?.textContent)
  await page.evaluate(()=>{
   const d=id=>document.getElementById(id)
   window.readout=()=>({status:d('status').innerText,bad:d('status').classList.contains('bad'),marker:d('margin').innerText,detail:d('detail').innerText,num:d('num').innerText,stats:d('stats').innerText,goal:d('goals').querySelector('.on')?.innerText||'',pose:d('pose').innerText,cam:d('camera').value,mode:d('modes').querySelector('.on')?.innerText})
   d('photo').addEventListener('pointerdown',e=>{
     const b=e.target.getBoundingClientRect()
     window.down={x:960*(e.clientX-b.left)/b.width,y:540*(e.clientY-b.top)/b.height,trusted:e.isTrusted}
   },true)
   d('photo').addEventListener('click',e=>{window.trusted=e.isTrusted},true)
  })
  await page.locator('#goals button').first().click()
  await page.locator('#scrub').press('End')
  const baseline=await page.evaluate(()=>window.readout())
  assert(baseline.detail.includes('已到达'))
  result.baseline[key]=baseline
  let shots=new Set()
  for(const [scene,i,floor,foreground] of annotations.filter(v=>v[0]===key)){
   for(const tag of ['floor','foreground'])for(const [a,b] of (tag==='floor'?floor:foreground)){
    const x=a*2,y=b*2
    await page.locator('#goals button').first().click()
    const before=await page.evaluate(i=>{
     const c=document.getElementById('camera')
     c.value=i;c.dispatchEvent(new Event('input',{bubbles:true}))
     window.down=window.trusted=null
     return window.readout()
    },i)
    assert(!before.bad && before.goal && before.cam==i && before.mode==='设终点')
    const box=await page.locator('#photo').boundingBox()
    await page.mouse.click(box.x+(x+shift)/960*box.width,box.y+(y+shift)/540*box.height)
    const {down,trusted,after}=await page.evaluate(()=>({down:window.down,trusted:window.trusted,after:window.readout()}))
    assert(down?.trusted&&trusted);assert(Math.hypot(down.x-x-shift,down.y-y-shift)<.001)
    let outcome=after.bad?(/可见的地面/.test(after.status)?'depth':/目标缺少地面/.test(after.status)?'geometry':/没有找到/.test(after.status)?'disconnected':'other'):'success'
    const row={key,i,tag,x,y,down,trusted,before,after,outcome}
    if(outcome!=='success'){
      row.preserved=['marker','detail','num','stats','goal','cam'].every(k=>before[k]===after[k])&&after.status.includes('保留原路线')
      assert(row.preserved)
    } else {
      assert(!after.goal && after.cam==i)
      await page.locator('#scrub').press('End')
      const last=await page.evaluate(()=>window.readout())
      assert(last.detail.includes('已到达')&&last.num.split(' / ')[0]===last.num.split(' / ')[1])
      row.last=last
      row.displayErrorCm=Number(last.detail.match(/距目标\s*([\d.]+)\s*cm/)[1])
      assert(row.displayErrorCm<=1.8)
    }
    const kind=tag+'-'+outcome
    if(!atCenter&&!shots.has(kind)){
      shots.add(kind);row.shot='click-'+key+'-'+kind+'.png'
      await page.screenshot({path:path.join(dest,row.shot)})
    }
    if(outcome!=='success'){
      await page.locator('#scrub').press('End')
      row.retainedFinal=await page.evaluate(()=>window.readout())
      assert(['num','goal','detail','marker'].every(k=>row.retainedFinal[k]===baseline[k]))
    }
    result.rows.push(row)
    fs.writeFileSync(path.join(dest,atCenter?'centerflow.json':'clickflow.json'),JSON.stringify(result,null,1))
   }
  }
  assert.deepEqual(errors,[])
  for(const tag of ['floor','foreground']){
    const s=result.rows.filter(v=>v.key===key&&v.tag===tag)
    console.log(key,tag,s.length,Object.fromEntries(['depth','geometry','disconnected','other','success'].map(t=>[t,s.filter(z=>z.outcome===t).length])))
  }
  await page.close()
 }
 assert.equal(result.rows.length,96)
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(srv)srv.kill()})

