(async function(){
  'use strict'
  const $=s=>document.getElementById(s)
  const data=window.LOOP_DATA
  const root='../local/video-204032-loop/'
  const local=location.protocol==='file:'
  $('advanced').hidden=local
  $('localHint').hidden=!local
  function warn(msg){$('error').hidden=false;$('error').textContent=msg}
  if(!data){warn('缺少地图数据。请将 ClassroomLoop 与 local 文件夹放在同一个目录下。');return}
  const {cameras,dog:route,summary:s,sequence:seq}=data
  const timeline=$('progress'),canvas=$('map')
  const cache=new Map()
  function photo(url){
    const img=new Image()
    img.src=root+url
    return img.decode().then(()=>img)
  }
  function pair(i){
    if(!cache.has(i)){
      const {frame,index}=cameras[i],file=String(index).padStart(4,'0')+'.jpg'
      const urls=index==null?['ends/real-'+frame+'.jpg','ends/rendered-'+frame+'.jpg']:['replay/'+file,'rendered/'+file]
      cache.set(i,Promise.all(urls.map(photo)).catch(()=>null))
      if(cache.size>18)cache.delete(cache.keys().next().value)
    }
    return cache.get(i)
  }
  let base
  try{base=await photo('top.jpg')}catch{warn('未能读取俯视地图，请检查 local 文件夹。');return}
  const ctx=canvas.getContext('2d',{alpha:false})
  const map=prepareMap(ctx,base,data)
  const backgrounds=[false,true].map(access=>{
    const bg=document.createElement('canvas')
    bg.width=canvas.width;bg.height=canvas.height
    prepareMap(bg.getContext('2d'),base,data).base(access)
    return bg
  })
  let dog=false,visible=true,access=false,playing=false,step=0,elapsed=0,tick=0,lastFrame=-1,loaded=false
  const ss=n=>Number(n).toFixed(2)
  const max=()=>dog?route.length-1:cameras.length-1
  const duration=()=>dog?route.at(-1)[3]/.7:cameras.at(-1).frame/data.fps
  const timeAt=i=>dog?route[i][3]/.7:cameras[i].frame/data.fps
  const labels=values=>values.map(([l,v])=>'<span class="metric">'+l+'<b>'+v+'</b></span>').join('')
  function facts(){
    $('facts').innerHTML=labels(dog?
      [['绕行里程',ss(s.simulation.length)+' m'],['回到起点误差',ss(s.simulation.gap*100)+' cm'],['碰撞检查',s.simulation.steps+' 步通过']]:
      [['关键帧',s.registered+' 帧'],['其余帧定位',seq.passed+' / '+seq.heldOut],['首尾水平间距',ss(s.firstLastXZ)+' m']])
    const dots=dog?[['#ffbd69','A → B → C → D → A']]:[['#69f7cd','起点'],['#ff9261','终点']]
    if(access)dots.push(['#4ad4f4','连通网格'])
    $('legend').innerHTML=visible||access?dots.slice(visible?0:-1).map(([color,name])=>'<span><i style="background:'+color+'"></i>'+name+'</span>').join(''):''
    $('help').textContent=dog?'橙点标出机器狗的仿真位置，画面随位置切换。':'点击轨迹跳转，空格播放，方向键切换采样帧。'
    $('line').setAttribute('aria-pressed',visible)
    $('access').setAttribute('aria-pressed',access)
    $('film').setAttribute('aria-pressed',!dog)
    $('robot').setAttribute('aria-pressed',dog)
    document.body.classList.toggle('dog',dog)
  }
  function setPlaying(value){
    playing=value;tick=performance.now()
    $('play').setAttribute('aria-label',value?'暂停':'播放')
    $('glyph').setAttribute('d',value?'M6 4h4v16H6zM14 4h4v16h-4z':'M7 4v16l13-8Z')
  }
  function draw(){
    const pin=dog?data.pins[step]:null
    const at=dog?pin[0]+1:step,cam=cameras[at]
    ctx.drawImage(backgrounds[+access],0,0)
    map.draw({dog,index:dog?step:cam.base,pose:dog?null:cam.pose,line:visible,small:canvas.clientWidth<520})
    timeline.max=max();timeline.value=step
    timeline.style.setProperty('--pct',100*step/max()+'%')
    $('prev').disabled=!step;$('next').disabled=step===max()
    const readout=dog?[ss(route[step][3]),ss(s.simulation.length)+' m']:[ss(cam.frame/data.fps),ss(duration())+' s']
    $('counter').innerHTML='<b>'+readout[0]+'</b><span>/ '+readout[1]+'</span>'
    timeline.setAttribute('aria-valuetext',readout.join(' / '))
    const pins=()=>{
      const current=dog?data.pins[step]:null
      for(const p of document.querySelectorAll('.pin')){
        p.hidden=!dog||current?.[1]==null
        if(!p.hidden){p.style.left=current[1]/9.6+'%';p.style.top=current[2]/5.4+'%'}
      }
    }
    if(lastFrame!==at){
      lastFrame=at;loaded=false
      for(const p of document.querySelectorAll('.pin'))p.hidden=true
      pair(at).then(imgs=>{
        if(lastFrame!==at)return
        if(!imgs){setPlaying(false);warn('读取第 '+cam.frame+' 帧失败，请检查回放文件。');return}
        for(const [j,id] of ['real','synthetic'].entries()){
          const old=$(id),img=imgs[j]
          img.id=id;img.alt=old.alt
          if(old!==img)old.replaceWith(img)
        }
        $('frame').textContent='第 '+cam.frame+' 帧'+(cam.index==null?' · 关键帧':'')
        $('quality').textContent='PSNR '+cam.psnr.toFixed(1)+' dB'
        loaded=true
        if(!dog||data.pins[step][0]+1===at)pins()
      })
      for(let k=1;k<=4&&at+k<cameras.length;k++)pair(at+k)
    }else if(loaded)pins()
  }
  function seek(i){
    setPlaying(false);step=Math.max(0,Math.min(i,max()));elapsed=timeAt(step);draw()
  }
  function switchTo(robot){
    if(robot===dog)return
    dog=robot;visible=true;lastFrame=-1;facts();seek(0)
  }
  $('film').onclick=()=>switchTo(false)
  $('robot').onclick=()=>switchTo(true)
  $('line').onclick=()=>{visible=!visible;facts();draw()}
  $('access').onclick=()=>{access=!access;facts();draw()}
  $('prev').onclick=()=>seek(step-1)
  $('next').onclick=()=>seek(step+1)
  timeline.oninput=()=>seek(Number(timeline.value))
  $('play').onclick=()=>{
    if(!playing&&step===max())seek(0)
    setPlaying(!playing)
  }
  canvas.onclick=ev=>{
    const box=canvas.getBoundingClientRect()
    const x=(ev.clientX-box.left)/box.width*canvas.width,y=(ev.clientY-box.top)/box.height*canvas.height
    const samples=dog?route:cameras
    let j=0,err=Infinity
    for(let i=0;i<samples.length;i++){
      const [u,v]=map.px(dog?samples[i]:samples[i].pose)
      const e=(u-x)**2+(v-y)**2
      if(e<err){err=e;j=i}
    }
    if(err<(data.ortho.res*.85)**2)seek(j)
  }
  document.addEventListener('keydown',e=>{
    if(e.target.matches('select,input')||e.metaKey||e.ctrlKey||e.altKey)return
    if(e.code==='Space'&&e.target.matches('button'))return
    if(['Space','ArrowLeft','ArrowRight'].includes(e.code)){
      e.preventDefault()
      if(e.code==='Space')$('play').click()
      else seek(step+(e.code==='ArrowLeft'?-1:1))
    }
  })
  document.addEventListener('visibilitychange',()=>{if(document.hidden)setPlaying(false)})
  function loop(now){
    if(playing){
      elapsed+=Math.min(.15,Math.max(0,(now-tick)*.001))*Number($('speed').value)
      const last=step
      while(step<max()&&timeAt(step+1)<=elapsed)step++
      if(last!==step)draw()
      if(step===max())setPlaying(false)
    }
    tick=now;requestAnimationFrame(loop)
  }
  facts();seek(0);requestAnimationFrame(loop)
})()
