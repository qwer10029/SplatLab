// USB bridge for the project tab only. No LAN listener or third-party origin.
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const local=fileURLToPath(new URL('../../work/usb/platform-tools/adb.exe',import.meta.url))
const adb=existsSync(local)?local:'adb'
const run=(...args)=>execFileSync(adb,['-d',...args],{encoding:'utf8',windowsHide:true,timeout:15000}).trim()
const replay=process.argv.includes('--replay'),legacy=process.argv.includes('--legacy')
const origin='http://127.0.0.1:'+(legacy?8770:replay?8791:8790),guard=legacy?'X-GS':'X-Lab'
const target=origin+(legacy?'/?usb=1':replay?'/':'/camera'),log=(...s)=>console.log(new Date().toISOString(),...s)
if(replay&&!await fetch(target).then(r=>r.ok).catch(()=>false))await import('./serve.mjs')
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let port
function close(){if(port)try{run('forward','--remove','tcp:'+port)}catch{};port=null}
process.on('exit',close)
process.on('SIGINT',()=>process.exit())
async function connect(){
 port=run('forward','tcp:0','localabstract:chrome_devtools_remote')
 const host='127.0.0.1:'+port
 const tabs=await(await fetch('http://'+host+'/json/list',{signal:AbortSignal.timeout(4000)})).json()
 const tab=tabs.find(t=>t.type==='page'&&t.url===target&&t.webSocketDebuggerUrl)
 if(!tab)throw Error('Open AR in Chrome')
 let focusProject=true
 const socket=new WebSocket(tab.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/,'ws://'+host))
 let seq=0
 const send=(method,params={})=>{if(socket.readyState===1)socket.send(JSON.stringify({id:++seq,method,params}))}
 const fulfill=(requestId,status,headers,body)=>send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:headers,body:body.toString('base64')})
 socket.onmessage=async ev=>{
    const msg=JSON.parse(ev.data)
    if(msg.error)log('CDP',msg.error.message)
    if(focusProject&&msg.method==='Page.loadEventFired'){
        focusProject=false
        if(tabs.filter(t=>t.type==='page'&&t.url.startsWith(origin+'/')).length>1)send('Page.bringToFront')
    }
    if(msg.method==='Page.frameNavigated'&&!msg.params.frame.parentId&&!msg.params.frame.url.startsWith(origin+'/')&&msg.params.frame.url!=='chrome-error://chromewebdata/')socket.close()
    if(msg.method!=='Fetch.requestPaused')return
    const {requestId,request}=msg.params
    const u=new URL(request.url)
    if(u.origin!==origin||!['GET','POST'].includes(request.method))return send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'})
    try{
      const options={method:request.method,redirect:'error'}
      if(request.method==='POST'){
        const h=new Headers(request.headers)
        if(h.get(guard)!=='1'||(h.has('Origin')&&h.get('Origin')!==origin))throw Error('unrecognized client')
        options.headers={[guard]:'1','Origin':origin}
        if(request.postDataEntries?.[0]?.bytes)options.body=Buffer.concat(request.postDataEntries.map(e=>Buffer.from(e.bytes,'base64')))
        else options.body=Buffer.from(request.postData||'')
      }
      const res=await fetch(origin+u.pathname+u.search,options)
      const data=Buffer.from(await res.arrayBuffer())
      const headers=[]
      for(const name of ['content-type','cache-control','content-security-policy','x-content-type-options'])if(res.headers.has(name))headers.push({name,value:res.headers.get(name)})
      fulfill(requestId,res.status,headers,data)
      if(!res.ok||u.href===target&&request.method==='GET')log(request.method,u.pathname,res.status,data.length)
    }catch(e){log('relay',u.pathname,e.message);send('Fetch.failRequest',{requestId,errorReason:'Failed'})}
 }
 await new Promise((done,reject)=>{
  socket.onopen=()=>{send('Page.enable');send('Fetch.enable',{patterns:[{urlPattern:origin+'/*',requestStage:'Request'}]});send('Page.navigate',{url:target})}
  socket.onclose=done;socket.onerror=()=>reject(Error('USB closed'))
 })
}
console.log('Unlock the phone, approve USB debugging and keep the project tab open in Chrome.')
execFileSync(adb,['-d','wait-for-device'],{windowsHide:true})
run('shell','am','start','-W','-a','android.intent.action.VIEW','-d',target,'com.android.chrome')
for(let retry=0;retry<200;retry++){
 try{await connect()}catch(e){log(e.message)}
 finally{close()}
 await wait(1800)
}
