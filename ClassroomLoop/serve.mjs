import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {pipeline} from 'node:stream/promises'

const scene='../local/video-204032-loop/'
const mime={html:'text/html;charset=utf-8',mjs:'text/javascript;charset=utf-8',js:'text/javascript;charset=utf-8',
            jpg:'image/jpeg',mp4:'video/mp4',json:'application/json;charset=utf-8',css:'text/css;charset=utf-8'}
function asset(path){
  if(path==='/')return 'index.html'
  if(path==='/nav/'||path==='/nav/index.html')return 'runtime/index.html'
  if(/^\/(index\.html|orbit\.html|orbit\.mjs|loop\.(css|js|mp4)|map\.js|overview\.jpg)$/.test(path))return path.slice(1)
  // Share the exact simulation, planner and renderer with the three-scene viewer.
  if(path==='/three.js'||path==='/splats.mjs')return '../demo'+path
  if(path==='/nav/dog.mjs')return '../demo/dog.mjs'
  if(/^\/nav\/(style\.css|(app|camera|draw|notes|planner|simulation|tour)\.mjs)$/.test(path))
    return '../SplatLab/src/'+path.slice(5)
  const nav=/^\/nav\/class\/(config\.json|room\.splat|semantic\.bin|poses\.json|depth\.bin|\d{4}\.jpg)$/.exec(path)
  if(nav)return scene+(/jpg$|^poses|^depth/.test(nav[1])?'replay/':'')+nav[1]
  const media=/^\/local\/video-204032-loop\/(preview\.js|top\.jpg|floor\.jpg|sequence\.json|room\.splat|ends\/(real|rendered)-(0|661)\.jpg|(replay|rendered)\/\d{4}\.jpg)$/.exec(path)
  if(media)return scene+media[1]
}
export function server(){
  return createServer(async(req,res)=>{
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
    const path=req.url.split('?')[0]
    if(path==='/tour.mjs')return res.writeHead(302,{Location:'/nav/tour.mjs'}).end()
    if(path==='/nav')return res.writeHead(302,{Location:'/nav/'}).end()
    if(path==='/nav/'||path==='/nav/index.html'){
      const scene=new URLSearchParams(req.url.slice(path.length)).get('scene')
      if(scene&&scene!=='class')return res.writeHead(302,{Location:'/nav/'}).end()
    }
    const file=asset(path)
    if(!file)return res.writeHead(404).end()
    try{
      const url=new URL(file,import.meta.url),{size}=await stat(url)
      const headers={'Content-Type':mime[file.split('.').pop()]||'application/octet-stream',
           'Cache-Control':'private, no-cache','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff',
           'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'}
      let start=0,end=size-1,status=200
      if(req.headers.range){
        const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
        if(!range||(!range[1]&&!range[2]))return res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
        start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]))
        if(range[1]&&range[2])end=Math.min(Number(range[2]),end)
        if(start>end||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
        headers['Content-Range']='bytes '+start+'-'+end+'/'+size
        status=206
      }
      headers['Content-Length']=end-start+1
      res.writeHead(status,headers)
      if(req.method==='HEAD')return res.end()
      await pipeline(createReadStream(url,{start,end}),res)
    }catch{
      if(!res.headersSent)res.writeHead(404).end()
      else res.destroy()
    }
  })
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const app=server()
  app.listen(0,'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+app.address().port+'/'
    console.log('Classroom Loop    '+url+'\nClose this window or press Ctrl+C to exit.')
    if(process.argv.includes('--open')&&process.platform==='win32'){
      execFile('explorer.exe',[url],{windowsHide:true},()=>{})
    }
  })
}
