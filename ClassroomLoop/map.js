// Shared drawing code for the interactive view and the full-length comparison film.
(function(root){
  'use strict'
  function prepareMap(g,background,data){
    const {width:w,height:h,res,extent:[[x0,z0]]}=data.ortho
    const px=([x,z])=>[(x-x0)*res,(z-z0)*res]
    const ground=data.track.map(px),drive=data.dog.map(px)
    const mint='#69f7cd',warm='#ffbd69',orange='#ff9261',dark='#0a2029'
    const point=(p,r,color,border=dark,line=4)=>{
      g.beginPath();g.arc(...p,r,0,2*Math.PI);g.fillStyle=color;g.fill()
      if(line){g.strokeStyle=border;g.lineWidth=line;g.stroke()}
    }
    const path=(points,color,size,dash=[])=>{
      if(points.length<2)return
      g.beginPath();g.setLineDash(dash)
      for(let i=0;i<points.length;i++)g.lineTo(...points[i])
      g.strokeStyle=color;g.lineWidth=size;g.stroke();g.setLineDash([])
    }
    const pointer=(pos,yaw,c)=>{
      g.save();g.translate(...pos);g.rotate(yaw)
      g.fillStyle=c+'48';g.strokeStyle=c+'92';g.lineWidth=2
      g.beginPath();g.moveTo(0,0);g.arc(0,0,98,-.52,.52);g.closePath();g.fill();g.stroke()
      g.fillStyle=c;g.strokeStyle=dark;g.lineWidth=6
      g.beginPath();g.moveTo(39,0);g.lineTo(-21,-22);g.lineTo(-11,0);g.lineTo(-21,22);g.closePath()
      g.fill();g.stroke()
      g.restore()
    }
    function base(access=false,scale=true){
      g.save()
      g.drawImage(background,0,0,w,h)
      if(access){
        const pitch=data.step*res
        g.fillStyle='#030f1b6b';g.fillRect(0,0,w,h)
        g.fillStyle='#39cef79a'
        for(const [i,j] of data.access){
          const [x,y]=px([i*data.step,j*data.step])
          g.fillRect(x-pitch/2+.6,y-pitch/2+.6,pitch-1.2,pitch-1.2)
        }
      }
      if(scale){
        g.font='500 29px "Segoe UI", Arial, sans-serif';g.textAlign='center';g.fillStyle='#d4dee6'
        g.fillText('1 m',w-146,193)
        g.lineWidth=4;g.strokeStyle='#d4dee6'
        g.beginPath();g.moveTo(w-246,206);g.lineTo(w-246,220);g.lineTo(w-46,220);g.lineTo(w-46,206);g.stroke()
      }
      g.restore()
    }
    function draw({dog=false,index=0,pose=null,line=true,small=false,staticView=false}={}){
      if(!line)return
      g.save();g.lineCap='round';g.lineJoin='round'
      const pts=dog?drive:ground,color=dog?warm:mint
      const p=pose?px(pose):pts[index]
      const width=small?12:9
      path(pts,'#032327b8',width+7)
      path(pts,staticView?color:'#f0fffb',width,staticView?[]:[10,19])
      if(!staticView)path(pts.slice(0,index+1).concat([p]),color,width+1)
      if(dog){
        g.font='bold 29px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle'
        data.stops.forEach((v,j)=>{
          const c=px(v)
          point(c,25,dark,warm,5);g.fillStyle=warm;g.fillText('ABCD'[j],c[0],c[1]+1)
        })
      }else{
        point(ground[0],15,mint,dark,6);point(ground.at(-1),15,orange,dark,6)
      }
      if(!staticView)pointer(p,pose?.[2]??data.dog[index][2],color)
      g.restore()
    }
    return {base,draw,px}
  }
  root.prepareMap=prepareMap
})(globalThis)
