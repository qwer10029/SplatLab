"""Unstructured roadmap on observed ground splats; no grid or distance field input."""
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial.transform import Rotation
from ellipsoid import segment_k,RADIUS,HEIGHT,CHI2_3_95

class Roadmap:
 def __init__(self,root):
    self.r=RADIUS;self.h=HEIGHT;self.tested=0
    raw=np.memmap(Path(root)/'room.splat','u1','r').reshape(-1,32)
    v=raw.view('<f4')
    self.n=len(v)
    valid=(raw[:,27]>=64)&np.isfinite(v[:,:6]).all(1)&(v[:,3:6]>0).all(1)
    labels=np.fromfile(Path(root)/'semantic.bin','u1')
    if len(labels)!=len(v):raise ValueError('高斯地图与地面标注不匹配')
    f=v[valid&(labels==1)][:,[0,2,3,4,5]]
    if len(f)>190000:f=f[np.random.default_rng(35).choice(len(f),190000,replace=False)]
    radius=v[:,3:6].max(1)*np.sqrt(CHI2_3_95)+self.r
    obs=valid&(labels==2)&(v[:,1]>.065)&(abs(v[:,1]-self.h)<=radius)
    if not len(f):raise ValueError('缺少地面高斯，无法确定落脚区域。')
    self.floor=cKDTree(f[:,:2]);self.sigma=f[:,2:].max(1)
    self.raw=raw[obs]
    self.obs=self.raw.view('<f4')[:,:3].astype(float)
    self.tree=cKDTree(self.obs)
    self.bound=self.raw.view('<f4')[:,3:6].max(1)*np.sqrt(CHI2_3_95)+self.r
    self.maximum=float(self.bound.max(initial=0))
    self.seed=f[:,:2].astype(float)
    theta=np.arange(8)*np.pi/4
    self.probes=np.vstack(([0,0],np.c_[np.cos(theta),np.sin(theta)]*self.r*.88))
 def support(self,pts):
    # Test eight footprint offsets plus centre against nearby observed surfels.
    q=pts[:,None]+self.probes
    dist,idx=self.floor.query(q,k=1)
    rad=np.clip(3*self.sigma[idx],.07,.21)
    ok=dist<rad
    return ok[:,0]&(ok.sum(1)>=8)
 def free(self,a,b):
    line=np.linspace(a,b,max(2,int(np.ceil(np.linalg.norm(b-a)/.025))+1))
    if not self.support(line).all():return False
    if not len(self.obs):return True
    x=np.insert(a,1,self.h);v=np.insert(b-a,1,0.)
    # Exact closest point on the segment for broad-phase rejection.
    near=np.array(self.tree.query_ball_point(x+v/2,self.maximum+np.linalg.norm(v)/2),int)
    if not len(near):return True
    e=x-self.obs[near];t=np.clip(-(e@v)/max(1e-20,v@v),0,1)
    ids=near[np.linalg.norm(e+t[:,None]*v,axis=1)<=self.bound[near]+1e-6]
    if not len(ids):return True
    self.tested+=len(ids)
    # A segment containing an obstacle centre in the swept ball already intersects.
    if np.any(np.linalg.norm(e+t[:,None]*v,axis=1)<self.r):return False
    rot=Rotation.from_quat(self.raw[ids,28:].astype(float)[:,[1,2,3,0]]-128).as_matrix()
    offset=np.einsum('ni,nij->nj',x-self.obs[ids],rot)
    velocity=np.einsum('i,nij->nj',v,rot)
    var=CHI2_3_95*self.raw.view('<f4')[ids,3:6].astype(float)**2
    return bool((segment_k(offset,velocity,var,self.r)>1.00001).all())
 def plan(self,start,target,exact=False):
    start=np.array(start,float);target=np.array(target,float)
    if start.shape!=(2,) or target.shape!=(3,) or not np.isfinite(np.r_[start,target]).all():raise ValueError('坐标无效')
    goal=target[[0,2]]
    rng=np.random.default_rng(146)
    n=min(len(self.seed),9000)
    pts=self.seed[rng.choice(len(self.seed),n,replace=False)]
    pts=pts[self.support(pts)]
    xyz=np.insert(pts,1,self.h,axis=1)
    if len(self.obs):
        gap,nearest=self.tree.query(xyz,k=min(6,len(self.obs)))
        margin=gap-self.bound[nearest]
        pts=pts[(margin>0).all(axis=1) if margin.ndim==2 else margin>0]
    if not len(pts):raise ValueError('当前高斯地图缺少可用地面')
    if not self.free(start,start):
        if exact:raise ValueError('当前位置与高斯障碍重叠，请重新定位。')
        for i in np.argsort(np.linalg.norm(pts-start,axis=1))[:120]:
            if np.linalg.norm(pts[i]-start)>.85:break
            if self.free(pts[i],pts[i]):start=pts[i];break
        else:raise ValueError('相机附近未找到安全起点，请补拍脚边。')
    pts=np.vstack([start,pts])
    # k-nearest-neighbour graph. Only edges selected by lazy shortest path
    # search undergo the full continuous ellipsoid collision test.
    dist,idx=cKDTree(pts).query(pts,k=min(23,len(pts)))
    a=np.repeat(np.arange(len(pts)),idx.shape[1]-1);b=idx[:,1:].ravel()
    cost=dist[:,1:].ravel()
    keep=(cost<.46)&(cost>1e-6)
    a,b,cost=a[keep],b[keep],cost[keep]
    clearance=self.tree.query(np.insert(pts,1,self.h,axis=1))[0]-self.r
    cost*=1+.52*np.exp(-np.minimum(clearance[a],clearance[b])/.10)
    off=np.linalg.norm(pts-goal,axis=1)
    stop=.19 if target[1]>.07 else 0
    rank=abs(off-stop)+.15*np.maximum(0,.18-clearance)
    allowed=(off<(.62 if stop else .46))&(np.linalg.norm(pts-start,axis=1)>.06)
    checked=set();rejected=0
    for step in range(70):
        graph=csr_matrix((cost,(a,b)),shape=(len(pts),len(pts)))
        scores,prev=dijkstra(graph,directed=False,indices=0,return_predecessors=True)
        possible=np.where(allowed&np.isfinite(scores))[0]
        if not len(possible):
            # Suggest only a missing-support patch, never a way through a solid.
            connected=pts[np.isfinite(scores)]
            other=pts[~np.isfinite(scores)]
            other=other[np.linalg.norm(other-goal,axis=1)<.6]
            other=np.vstack((other,goal))
            gaps,ix=cKDTree(connected).query(other)
            for k in np.argsort(gaps)[:48]:
                a0,b0=connected[ix[k]],other[k]
                probe=np.linspace(a0,b0,36)
                unobserved=self.floor.query(probe)[0]>.075
                clearance=self.tree.query(np.insert(probe,1,self.h,axis=1))[0]
                candidates=probe[unobserved&(clearance>self.r+.04)]
                if len(candidates):
                    self.gap=candidates[0].tolist()
                    break
            break
        j=possible[np.argmin((rank+.006*scores)[possible])]
        route=[int(j)]
        while route[-1]!=0:route.append(int(prev[route[-1]]))
        route.reverse()
        bad=set()
        for i,j in zip(route,route[1:]):
            pair=(min(i,j),max(i,j))
            if pair in checked:continue
            if self.free(pts[i],pts[j]):checked.add(pair)
            else:bad.add(pair)
        if bad:
            rejected+=len(bad)
            mask=np.ones(len(a),bool)
            for i,j in bad:mask&=~(((a==i)&(b==j))|((a==j)&(b==i)))
            a,b,cost=a[mask],b[mask],cost[mask]
            continue
        # Shortcut only when the entire chord is supported and collision-free.
        way=[start];i=0
        while i<len(route)-1:
            j=min(i+14,len(route)-1)
            while j>i+1 and not self.free(way[-1],pts[route[j]]):j-=1
            way.append(pts[route[j]]);i=j
        return dict(points=np.asarray(way).tolist(),length=round(float(np.linalg.norm(np.diff(way,axis=0),axis=1).sum()),3),gaussians=self.n,nodes=len(pts),tested=self.tested,rejected=rejected,offset=round(float(off[route[-1]]),3))
    raise ValueError('高斯地面未接通或碰撞检查不通过，请补拍通道或重选目标。')
