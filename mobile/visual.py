"""RGB-only simulated eye, prior-render RGBD registration, SE(2) UKF and feedback.
World Y is up, heading is atan2(z,x). No simulator pose enters the observer.
"""
from pathlib import Path
import json, math, numpy as np, cv2, time, base64
from scipy.optimize import least_squares
from direct import Roadmap
cv2.setNumThreads(2)
W,H=384,240
K=np.array([[274.,0,W/2],[0,274.,H/2],[0,0,1.]])
def wrap(a):return (a+np.pi)%(2*np.pi)-np.pi
def view(p):
    x,z,yaw=p;c,s=np.cos(yaw),np.sin(yaw)
    # right cross down = forward
    R=np.array([[-s,0,c],[0,-1,0],[c,0,s]])
    T=np.eye(4);T[:3,:3]=R;T[:3,3]=-R@np.array([x,.164,z]);return T

class Renderer:
 def __init__(self,root):
    import torch,gsplat
    self.torch=torch;self.gs=gsplat
    raw=np.fromfile(root/'room.splat','u1').reshape(-1,32)
    f=raw.view('<f4')
    self.tensor=lambda a:torch.as_tensor(a,device='cuda',dtype=torch.float32)
    self.args=[self.tensor(a) for a in (f[:,:3],raw[:,28:].astype(float)-128,f[:,3:6],raw[:,27]/255.,raw[:,24:27]/255.)]
    self.K=self.tensor(K)[None]
 def render(self,p):
    out,alpha,_=self.gs.rasterization(*self.args,self.tensor(view(p))[None],self.K,W,H,render_mode='RGB+ED',near_plane=.055,far_plane=12.,packed=False)
    a=out[0].detach().cpu().numpy();depth=a[:,:,3].copy()
    depth[alpha[0,:,:,0].cpu().numpy()<.50]=0
    return (a[:,:,:3].clip(0,1)*255).astype('u1'),depth
 def sensor(self,p,rng):
    rgb,_=self.render(p)
    # Query has RGB only. Exposure and sensor noise are not present in the prior.
    return np.clip(rgb.astype(float)*1.02+rng.normal(0,1.7,rgb.shape),0,255).astype('u1')

def measure(renderer,prior,query):
    rgb,z=renderer.render(prior)
    ref=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY);im=cv2.cvtColor(query,cv2.COLOR_RGB2GRAY)
    a=cv2.goodFeaturesToTrack(ref,550,.004,6,mask=((z>.09)&(z<7)).astype('u1'))
    if a is None or len(a)<12:return None
    kwargs=dict(winSize=(17,17),maxLevel=3)
    b,ok,_=cv2.calcOpticalFlowPyrLK(ref,im,a,None,**kwargs)
    back,ok2,_=cv2.calcOpticalFlowPyrLK(im,ref,b,None,**kwargs)
    good=(ok&ok2).ravel().astype(bool)&(np.linalg.norm((a-back)[:,0],axis=1)<1.3)
    a,b=a[good,0],b[good,0]
    if len(a)<12 or np.ptp(a,axis=0).min()<32:return None
    T=view(prior);d=z[a[:,1].astype(int),a[:,0].astype(int)]
    X=((np.c_[a,np.ones(len(a))]@np.linalg.inv(K).T)*d[:,None]-T[:3,3])@T[:3,:3]
    ok,r,t,ids=cv2.solvePnPRansac(X,b,K,None,iterationsCount=120,reprojectionError=2.8,confidence=.998,flags=cv2.SOLVEPNP_EPNP)
    if not ok or ids is None or len(ids)<max(10,.30*len(a)):return None
    X=X[ids.ravel()];b=b[ids.ravel()]
    R=cv2.Rodrigues(r)[0];C=-R.T@t.ravel()
    init=np.array([C[0],C[2],np.arctan2(R[2,2],R[2,0])])
    if abs(C[1]-.164)>.18 or np.linalg.norm(init[:2]-prior[:2])>.24:return None
    def residual(p):
        T=view(p);q=(X@T[:3,:3].T+T[:3,3])@K.T
        return (q[:,:2]/q[:,2:].clip(.01)-b).ravel()
    fit=least_squares(residual,init,loss='soft_l1',f_scale=1.,max_nfev=12)
    err=float(np.median(np.linalg.norm(fit.fun.reshape(-1,2),axis=1)))
    if err>2.25 or not np.isfinite(fit.x).all():return None
    return fit.x,len(ids),err

def move(p,u):
    ds,da=u
    return p+np.array([ds*np.cos(p[2]+da/2),ds*np.sin(p[2]+da/2),da])

class UKF:
 def __init__(self,pose):
    self.x=pose.copy();self.P=np.diag([.02,.02,.025])**2
 def predict(self,delta):
    L=np.linalg.cholesky(self.P*3)
    cloud=np.vstack((self.x+L.T,self.x-L.T))
    X=np.array([move(p,delta) for p in cloud])
    self.x=X.mean(0)
    self.P=np.cov(X.T,bias=True)+np.diag([.004,.004,.009])**2
 def correct(self,obs):
    if obs is None:return False
    y,n,err=obs
    residual=y-self.x;residual[2]=wrap(residual[2])
    sigma=np.clip(.009*(err+.35)*np.sqrt(50/n),.004,.03)
    S=self.P+np.diag([sigma,sigma,sigma*.8])**2
    if residual@np.linalg.solve(S,residual)>16.27:return False
    gain=self.P@np.linalg.inv(S)
    self.x+=gain@residual
    self.P=(np.eye(3)-gain)@self.P
    self.P=(self.P+self.P.T)/2
    return True

def rollout(*args,**kwargs):
    steps=iterate(*args,**kwargs)
    while True:
        try:next(steps)
        except StopIteration as done:return done.value

def iterate(path,renderer,road,vision=True,seed=431,save=None):
    path=np.asarray(path,float)
    if len(path)<2:raise ValueError('缺少路径')
    yaw=math.atan2(*(path[1]-path[0])[::-1])
    start=np.r_[path[0],yaw]
    true=start.copy();filt=UKF(start);rng=np.random.default_rng(seed);camera_rng=np.random.default_rng(seed+2)
    dt=.16;idx=1;updates=attempts=lost=0;frames=[];errors=[];stop='超时';snapshots=[]
    for k in range(600):
        obs=None;used=False
        if vision:
            image=renderer.sensor(true,camera_rng)
            obs=measure(renderer,filt.x,image);used=filt.correct(obs)
            attempts+=1;updates+=int(used);lost=0 if used else lost+1
            if k%3==0:
                if save:cv2.imwrite(str(save/('%04d.jpg'%k)),image[:,:,::-1])
                _,jpg=cv2.imencode('.jpg',cv2.resize(image[:,:,::-1],(192,120)),[cv2.IMWRITE_JPEG_QUALITY,72])
                snapshots.append(base64.b64encode(jpg).decode())
        estimate=filt.x.copy()
        errors.append(np.linalg.norm(true[:2]-estimate[:2]))
        frames.append([*true,*estimate,int(used),obs[1] if obs else 0])
        if lost>=9:stop='视觉定位丢失';break
        rel=path[idx]-estimate[:2];dist=float(np.linalg.norm(rel))
        if idx==len(path)-1 and dist<.04:stop='到达';break
        if dist<.034 and idx<len(path)-1:
            idx+=1;rel=path[idx]-estimate[:2];dist=float(np.linalg.norm(rel))
        turn=wrap(np.arctan2(rel[1],rel[0])-estimate[2])
        ds=min(.22*dt,.76*dist)*max(0.,math.cos(turn))**5
        da=float(np.clip(turn*.65,-.19,.19))
        # Simulated velocity actuation and biased odometry. Same perturbations in ablation.
        noise=rng.normal(size=4)
        actual=move(true,[ds*.985+noise[0]*.0007,da*.98+.002+noise[1]*.001])
        # Ground truth used only for simulation, collision termination and metrics.
        if not road.free(true[:2],actual[:2]):stop='碰撞或支撑不足，已停止';break
        if k==599:break
        yield dict(frame=np.round(frames[-1],5).tolist(),image=snapshots[-1] if vision and k%3==0 else None,
                   accepted=updates,attempts=attempts,dt=dt)
        true=actual
        filt.predict([ds*1.023+noise[2]*.0007,da+noise[3]*.001])
    return dict(result=stop,dt=dt,frames=np.round(frames,5).tolist(),images=snapshots,accepted=updates,attempts=attempts,
        rmse=float(np.sqrt(np.mean(np.square(errors)))),gap=float(np.linalg.norm(true[:2]-path[-1])),duration=(len(frames)-1)*dt)

def simulate(root,points,compare=False,save=None):
    road=Roadmap(root)
    if not all(road.free(np.array(a),np.array(b)) for a,b in zip(points,points[1:])):raise ValueError('路线未通过高斯碰撞复查')
    renderer=Renderer(root)
    result=rollout(points,renderer,road,save=save)
    if compare:
        pure=rollout(points,None,road,False)
        result['odometry']={k:v for k,v in pure.items() if k not in ('frames','images')}
    return result
if __name__=='__main__':
    import sys
    root=Path(sys.argv[1]);out=root/'sim';out.mkdir(exist_ok=True)
    points=json.loads((root/'plan.json').read_text())['points']
    t=time.time();r=simulate(root,points,True,out)
    (root/'rollout.json').write_text(json.dumps(r))
    print('runtime',time.time()-t,{k:v for k,v in r.items() if k not in ('frames','images')})
