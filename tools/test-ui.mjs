// Requires Playwright and desktop Edge. This command owns only the server it starts.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
const root=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(import.meta.url)
try { require.resolve('playwright') } catch {
  throw Error('Install Playwright for this optional test. See docs/field.md.')
}
const server=spawn(process.execPath,['SplatLab/src/serve.mjs'],{
  cwd:root,stdio:['ignore','pipe','inherit'],windowsHide:true
})
const lines=createInterface({input:server.stdout})
async function run(path){
  const child=spawn(process.execPath,[path],{cwd:root,stdio:'inherit',windowsHide:true})
  const [code]=await once(child,'exit')
  if(code!==0)throw Error('Failed: '+path)
}
try{
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('No local server after 10 s')),10000)
    const ready=()=>{clearTimeout(timer);resolve()}
    server.once('error',err=>{clearTimeout(timer);reject(err)})
    server.once('exit',()=>{clearTimeout(timer);reject(Error('Check that port 8791 is free'))})
    lines.on('line',line=>{if(line.startsWith('http://127.0.0.1:8791/'))ready()})
  })
  await run('SplatLab/tools/interaction.cjs')
  await run('SplatLab/tools/field-test.cjs')
  await run('tools/test-loop-ui.mjs')
}finally{
  lines.close()
  if(server.exitCode===null)server.kill()
}
