import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'

const bottle=process.argv.includes('--bottle'),port=bottle?8789:8791
const scenes={room:'162144',class:'204032-loop',classic:'204032'}
const mime={html:'text/html;charset=utf-8',mjs:'text/javascript',js:'text/javascript',jpg:'image/jpeg',json:'application/json',css:'text/css'}
function asset(path){
 if(['dog.mjs','three.js'].includes(path))return '../../demo/'+path
 if(['planner.mjs','simulation.mjs'].includes(path))return path
 if(bottle){
  if(['index.html','app.mjs'].includes(path))return '../legacy/'+path
  if(/^(room\.splat|semantic\.bin|demo-poses\.json|images\/\d{4}\.jpg)$/.test(path))return '../../local/video-174104-up/'+path
 }else{
  if(/^(index\.html|style\.css|(app|draw|camera|notes|tour)\.mjs)$/.test(path))return path
  const match=/^(room|class|classic)\/(config\.json|room\.splat|semantic\.bin|poses\.json|depth\.bin|\d{4}\.jpg)$/.exec(path)
  if(match){
   const [,key,file]=match
   return '../../local/video-'+scenes[key]+'/'+(/jpg$|^poses|^depth/.test(file)?'replay/':'')+file
  }
 }
}
http.createServer(async(req,res)=>{
 const file=asset(req.url.split('?')[0].slice(1)||'index.html')
 if(!file||req.method!=='GET')return res.writeHead(404).end()
 try{
  const data=await readFile(new URL(file,import.meta.url))
  res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]||'application/octet-stream','Cache-Control':'no-cache'}).end(data)
 }catch{res.writeHead(404).end()}
}).listen(port,'127.0.0.1',()=>{
 const url='http://127.0.0.1:'+port+'/'
 console.log(url)
 if(process.argv.includes('--open'))execFile('explorer.exe',[url])
})
