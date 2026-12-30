// Check the stand-alone classroom viewer and its shared navigation client.
import { once } from 'node:events'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { server } from '../ClassroomLoop/serve.mjs'

const {chromium} = createRequire(import.meta.url)('playwright')
const app = server()
app.listen(0, '127.0.0.1')
await once(app, 'listening')
let browser
try {
  browser = await chromium.launch({channel:'msedge', args:['--enable-unsafe-swiftshader']})
  const page = await browser.newPage({viewport:{width:1366, height:768}})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.url())
  })
  await page.goto('http://127.0.0.1:' + app.address().port + '/')
  await page.waitForFunction(() => ['real', 'synthetic'].every(id => document.getElementById(id).naturalWidth))
  await page.click('#robot')
  assert.equal(await page.getAttribute('#robot','aria-pressed'), 'true')
  await page.getByRole('link', {name:'三维浏览'}).click()
  await page.waitForSelector('#info[hidden]', {state:'attached'})
  await page.click('#camera')
  await page.getByRole('link', {name:'交互规划'}).click()
  await page.waitForSelector('#steps button')
  assert.equal(await page.innerText('#scenes .on'), '交互规划')
  assert.match(await page.innerText('#title'), /绕行一圈.*1 \/ 4/)
  await page.click('#virtual')
  assert.equal(await page.innerText('#clear'), '清空障碍 1')
  await page.click('#undo')
  assert(await page.isDisabled('#clear'))
  await page.getByRole('link', {name:'环线回放'}).click()
  await page.waitForSelector('#advanced')
  assert.deepEqual(errors, [])
  console.log('Classroom playback, orbit, shared planner, obstacle and undo OK')
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
}
