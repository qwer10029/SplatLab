import {dist} from './planner.mjs'
import {mint,blue,gold,red,purple,white} from './draw.mjs'
export const names=['高斯筛选','A* 搜索','折线简化','走廊裁剪','曲线优化','碰撞复验','运动跟踪']
const fmt=x=>x.toFixed(2)
const coord=p=>'('+p.map(fmt).join(', ')+')'
const obj=o=>o?.virtual?'虚拟椭球':'高斯 #'+o?.id
const legend=[
 [['地面中心','#6087ac'],['障碍中心','#ef946a']],
 [['已展开',blue],['待展开',purple],['新邻居',gold],['不可通行',red],['父节点路径',mint]],
 [['原始路径','#899bb7'],['可直达',mint],['被拒绝',red],['扫掠球',gold]],
 [['种子线段',gold],['已保留区域',blue],['约束边界及障碍',red],['保留方向',white]],
 [['走廊',blue],['控制点',gold],['三次曲线',mint]],
 [['已通过',mint],['球体半径',gold],['近邻高斯',red]],
 [['规划路线',mint],['实际轨迹',white],['前视点',gold]]
]
const explain=[
 ['高斯中心、尺度、方向、透明度及地面标签','地面支持网格与三维障碍椭球索引'],
 ['起终点、8 cm 八邻域网格及线段碰撞检查','按 f = 已走距离 g + 直线估计 h 选取下一点'],
 ['A* 折线，从最远节点起逐个尝试直连','保留最远可达点，作为下一段起点'],
 ['种子线段、附近椭球与机器人半径','按分离平面裁剪，只留下机器人中心可通行的一侧'],
 ['凸走廊和固定接点，首尾切向量连续','投影控制点，降低整条曲线的弯折程度'],
 ['每段曲线分成 100 条弦，逐条检查整条线段','所有弦都通过地面与椭球检查后才交给控制器'],
 ['当前仿真位置、朝向及约 8.5 cm 前视点','每步转向并检查下一步，距目标小于 1.8 cm 停车']
]
export function describe(r,s,i,e,end,cmp){
 const [input,output]=explain[s]
 const min=e.k==null?'无邻近候选':((r.critical===e.i?'全程最小 K* ≈ ':'候选 K* ≈ ')+e.k.toFixed(4))
 const detail=[
  ()=> '已处理 '+e.read.toLocaleString()+' 个高斯，保留 '+e.floor+' 个地面点和 '+e.obs+' 个障碍。每步读 4,096 个，末批按余量。',
  ()=> e.finish?'已连接目标，回溯得到 '+r.raw.length+' 个路径点。':'展开 '+coord(e.n.p)+'　g '+fmt(e.n.c)+' + h '+fmt(e.n.f-e.n.c)+' = '+fmt(e.n.f)+' m。新入队 '+e.edges.filter(a=>a.ok).length+'，拒绝 '+e.edges.filter(a=>!a.ok).length+'。',
  ()=> '节点 '+(e.i+1)+' → '+(e.j+1)+'，'+(e.ok?'通过，保留这段直线。':e.gap?'缺少地面观测，缩短试探距离。':obj(e.o)+'未通过，K* = '+e.k.toFixed(5)+'。'),
  ()=> '走廊 '+(e.segment+1)+' / '+r.cells.length+'　'+(e.o?obj(e.o)+'，K = '+e.k.toFixed(3)+'。裁剪后剩 '+e.poly.length+' 个顶点。':'从外扩 24 cm 的矩形开始，逐个应用有效约束。'),
  ()=>{const prev=r.log.smooth[Math.max(0,i-1)].flat()
   return '迭代 '+i+' / '+(r.log.smooth.length-1)+'　'+(i?'控制点最大位移 '+(1000*Math.max(...e.flat().map((p,j)=>dist(p,prev[j])))).toFixed(4)+' mm。':'初始化控制点，曲线仍贴合折线。')},
  ()=> '第 '+e.i+' 条弦通过。'+min+'。'+(end?'轨迹已通过全部复验。':'K > 1 表示与候选椭球分离。'),
  ()=> (end?'已到达':'位置 '+coord(e.p))+'　行驶 '+fmt(e.length)+' m，距目标 '+(dist(e.p,r.end)*100).toFixed(1)+' cm。'
 ][s]()
 const items=cmp?[['约束曲线',mint],['无约束虚线',gold],['未通过 '+cmp.unsafe.length+' 段',red]]:[...legend[s]]
 if(cmp&&s===6)items.push(['前后双球',cmp.body[i].ok?purple:red])
 if(r.obstacles.length)items.push(['虚拟障碍 × '+r.obstacles.length,red])
 return {input,output,detail,legend:items.map(([name,color])=>'<span><i style="background:'+color+'"></i>'+name+'</span>').join('')}
}
export function stats({times:t}){
 const ms=v=>v<.05?'<0.1':v.toFixed(1)
 return 'A* '+ms(t.search)+'　走廊 '+ms(t.clip)+'　Bézier '+ms(t.smooth)+' ms'
}
