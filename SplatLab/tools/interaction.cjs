const {chromium}=require('playwright'),assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const offline=process.argv[2]==='--portable'
const base=offline?pathToFileURL(process.argv[3]).href:'http://127.0.0.1:8791/'
;(async()=>{
 const b=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
 const p=await b.newPage({viewport:{width:1366,height:768}})
 const errors=[];p.on('pageerror',e=>errors.push(e.message))
 if(offline){
  await p.context().setOffline(true)
  p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('External request: '+req.url())})
  p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,250))})
 }
 for(const name of ['room','class','classic']){
  if(name==='room')await p.goto(base+'?scene=room')
  else await p.locator('#scenes a[href="?scene='+name+'"]').click()
  await p.waitForSelector('#steps button, #status.bad')
  assert.deepEqual(errors,[])
  assert.equal(await p.locator('#steps button').count(),7,await p.innerText('#status'))
  assert.equal(new URL(p.url()).searchParams.get('scene'),name)
  assert.equal(await p.isDisabled('#depth'),false)
  assert.equal(await p.isVisible('#lap'),name==='class')
  if(name==='class'){
   assert.match(await p.innerText('#title'),/绕行一圈.*1 \/ 4/)
   await p.selectOption('#speed','3')
   await p.click('#play')
   await p.waitForFunction(()=>document.getElementById('detail').innerText.includes('完成一圈'),null,{timeout:90000})
   assert.match(await p.innerText('#title'),/4 \/ 4/)
   assert.match(await p.innerText('#detail'),/16\.60 m/)
   console.log('Classroom tour',await p.innerText('#detail'))
  }
  if(name==='room'){
   const tool=i=>p.locator('#modes button').nth(i).click(),box=await p.locator('#map').boundingBox()
   const map=(u,v)=>p.mouse.click(box.x+u*box.width,box.y+v*box.height)
   await tool(0);await map(.27,.72)
   assert.equal(await p.innerText('#modes .on'),'设终点')
   await map(.74,.29);await tool(2);await map(.44,.72)
   assert.equal(await p.innerText('#clear'),'清空障碍 1')
   await map(.18,.72);assert.equal(await p.innerText('#clear'),'清空障碍 2')
   await p.click('#undo');assert.equal(await p.innerText('#clear'),'清空障碍 1')
   await p.click('#clear');assert(await p.isDisabled('#undo'))
   await p.click('#example')
   assert.match(await p.innerText('#pose'),/452/)
   const photo=p.locator('#photo'),pixels=()=>photo.evaluate(c=>c.toDataURL())
   const on=await pixels()
   await p.uncheck('#depth');assert.notEqual(await pixels(),on);await p.check('#depth')
   // The front of the cardboard box cannot be selected as ground.
   const view=await photo.boundingBox(),click=(u,v)=>p.mouse.click(view.x+u*view.width,view.y+v*view.height)
   const at=await p.innerText('#num')
   await click(.63,.62);assert.equal(await p.innerText('#num'),at)
   assert.match(await p.innerText('#status'),/保留原路线/)
   await click(.366,.77)
   assert.equal(await p.locator('#status.bad').count(),0)
   assert.equal(await p.locator('#goals .on').count(),0)
  }
  await p.click('#fit');await p.click('#fit')
  await p.locator('#goals button').nth(1).click()
  await p.locator('#goals button').first().click()
  await p.click('#virtual');assert.equal(await p.innerText('#clear'),'清空障碍 1')
  await p.click('#compare');assert.match(await p.innerText('#status'),/未通过复验/)
  await p.click('#margin');assert.match(await p.innerText('#detail'),/全程最小/)
  await p.click('#undo');assert.ok(await p.isDisabled('#clear'))
  await p.locator('#goals button').first().click()
  await p.locator('#steps button').nth(2).click()
  if(await p.isVisible('#bisect')){
    await p.locator('#bisect').press('Home')
    assert.match(await p.innerText('#kv'),/^1\/18/)
  }
  console.log(name,await p.locator('footer').boundingBox())
  await p.selectOption('#speed','3');await p.click('#restart')
  await p.waitForFunction(()=>document.getElementById('detail').innerText.includes('已到达'),null,{timeout:65000})
  console.log(await p.innerText('#detail'))
 }
 assert.deepEqual(errors,[])
 }finally{await b.close()}
})()
