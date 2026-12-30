"""COLMAP registration + gsplat DefaultStrategy on an offline phone recording."""
from pathlib import Path
import json,sys,cv2,numpy as np,time
from scipy.spatial import cKDTree
def extract(video,root,n=104):
 cap=cv2.VideoCapture(str(video));fps=cap.get(cv2.CAP_PROP_FPS)
 cap.set(cv2.CAP_PROP_ORIENTATION_AUTO,0)
 rotation=int(sys.argv[5])%360 if len(sys.argv)>5 else int(cap.get(cv2.CAP_PROP_ORIENTATION_META))%360
 total=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
 if total<25 or not fps:raise ValueError('无法解码录像')
 n=min(n,int(total/fps*3.5),total//3)
 if n<12:raise ValueError('录像过短')
 folder=root/'images';folder.mkdir(parents=True,exist_ok=True)
 print('source',total,fps,'frames',n,flush=True)
 best=None;index=0;timestamps=[]
 for i in range(total):
    if not cap.grab():break
    if i%3 and i!=total-1:continue
    ok,frame=cap.retrieve()
    if not ok:continue
    if rotation==180:frame=cv2.rotate(frame,cv2.ROTATE_180)
    elif rotation==90:frame=cv2.rotate(frame,cv2.ROTATE_90_CLOCKWISE)
    elif rotation==270:frame=cv2.rotate(frame,cv2.ROTATE_90_COUNTERCLOCKWISE)
    h,w=frame.shape[:2];image=cv2.resize(frame,(800,round(400*h/w)*2),interpolation=cv2.INTER_AREA)
    gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
    score=cv2.Laplacian(gray,cv2.CV_32F).var()
    if best is None or score>best[0]:best=(score,image,i)
    if i>=(index+1)*total/n-1:
        cv2.imwrite(str(folder/('%04d.jpg'%index)),best[1],[cv2.IMWRITE_JPEG_QUALITY,95])
        timestamps.append(round(best[2]/fps,3));best=None;index+=1
 cap.release()
 (root/'video.json').write_text(json.dumps(dict(fps=fps,times=timestamps)))
def align(root,K,M,C,ims,raw,ids,height):
 from overhead import infer
 from build import normalize
 lookup={k:i for i,k in enumerate(ids)}
 ground=[];ratios=[]
 for j in np.linspace(0,len(ims)-1,min(12,len(ims)),dtype=int):
    im=ims[j];image=cv2.imread(str(root/'images'/im.name))
    depth,prob=infer(image)
    obs=[(p.xy,lookup[p.point3D_id]) for p in im.points2D if p.has_point3D() and p.point3D_id in lookup]
    if not obs:continue
    px=np.array([p for p,_ in obs]).astype(int);x,y=px.T
    x=x.clip(0,image.shape[1]-1);y=y.clip(0,image.shape[0]-1)
    xyz=raw[[i for _,i in obs]]
    z=(xyz-C[j])@M[j,2,:3];ok=(prob[y,x]>.52)&(z>0)
    ground.extend(xyz[ok])
    if ok.sum()>=8:ratios.append(np.median(depth[y[ok],x[ok]]/z[ok]))
 if len(ground)<30 or not ratios:raise ValueError('无法可靠估计地面')
 pts=np.array(ground);scale=float(np.median(ratios))
 rng=np.random.default_rng(5);best=0
 for _ in range(300):
    a,b,c=pts[rng.choice(len(pts),3,replace=False)];n=normalize(np.cross(b-a,c-a))
    if np.linalg.norm(n)<.9:continue
    mask=abs((pts-a)@n)*scale<.045
    if mask.sum()>best:good=mask;best=mask.sum()
 if best<.35*len(pts):raise ValueError('地面观测不一致')
 p=pts[good];o=p.mean(0);n=np.linalg.svd(p-o,full_matrices=False)[2][-1]
 n*=np.sign(np.median((C-o)@n));hc=(C-o)@n
 if height:scale=height/np.median(hc)
 origin=C[0]-hc[0]*n
 x=normalize(M[0,0,:3]-n*(M[0,0,:3]@n))
 print('ground inliers',best,len(pts),'heights',np.percentile(hc*scale,[5,50,95]),'K',K,flush=True)
 if not .35<np.median(hc)*scale<3.3:raise ValueError('尺度异常')
 return np.stack([x,n,np.cross(x,n)]),origin,scale
def optimize(root,xyz,rgb,views,frames,K,steps):
 import torch,gsplat
 from overhead import __dict__ as od
 od['nets']=None
 torch.cuda.empty_cache();torch.manual_seed(41)
 t=lambda a:torch.as_tensor(a,dtype=torch.float32,device='cuda')
 gap=cKDTree(xyz).query(xyz,4)[0][:,1:].mean(1).clip(.005,.12)
 params=dict(means=xyz,scales=np.log(gap[:,None]*np.ones((1,3))*.6),quats=np.tile([1.,0,0,0],(len(xyz),1)),opacities=np.full(len(xyz),-1.),colors=np.log((rgb+.01)/(1.01-rgb)))
 params={k:torch.nn.Parameter(t(v)) for k,v in params.items()}
 opts={k:torch.optim.Adam([params[k]],lr=lr,eps=1e-12) for k,lr in zip(params,[.00045,.005,.002,.04,.012])}
 strategy=gsplat.DefaultStrategy(refine_start_iter=150,refine_stop_iter=int(.78*steps),refine_every=100,reset_every=steps+10,grow_grad2d=.00035)
 strategy.check_sanity(params,opts);state=strategy.initialize_state(scene_scale=2.5)
 cam=t(K);cam[:2]*=.5;frames=t(frames)/255;views=t(views)
 h,w=frames.shape[1:3];rng=np.random.default_rng(1)
 def render(j):
    return gsplat.rasterization(params['means'],params['quats'],params['scales'].exp().clamp(.001,.3),params['opacities'].sigmoid(),params['colors'].sigmoid(),views[j:j+1],cam[None],w,h,near_plane=.12,packed=False)
 for i in range(steps):
    if len(params['means'])>=220000:strategy.refine_stop_iter=i
    j=int(rng.integers(len(views)))
    out,_,info=render(j)
    strategy.step_pre_backward(params,opts,state,i,info)
    loss=(out[0]-frames[j]).abs().mean()
    if not torch.isfinite(loss):raise ValueError('nonfinite loss')
    loss.backward()
    for opt in opts.values():opt.step();opt.zero_grad(set_to_none=True)
    strategy.step_post_backward(params,opts,state,i,info)
    if i%250==0 or i==steps-1:print('step',i,'gaussians',len(params['means']),'L1',round(float(loss),5),flush=True)
 with torch.no_grad():
    for j in [0,len(views)//2,len(views)-1]:
        out,_,_=render(j)
        cv2.imwrite(str(root/('render-%03d.jpg'%j)),(out[0].clamp(0,1).cpu().numpy()[:,:,::-1]*255).astype('u1'))
    arr=lambda a:a.detach().cpu().numpy()
    p=arr(params['means']);s=arr(params['scales'].exp().clamp(.001,.3));q=arr(torch.nn.functional.normalize(params['quats']));a=arr(params['opacities'].sigmoid());color=arr(params['colors'].sigmoid())
    buf=np.zeros((len(p),32),'u1');buf[:,:12]=p.view('u1');buf[:,12:24]=s.view('u1');buf[:,24:27]=np.rint(color*255);buf[:,27]=np.rint(a*255);buf[:,28:]=np.rint(q*127+128).clip(0,255)
    buf.tofile(root/'room.splat')
    return p
if __name__=='__main__':
 import sys
 from build import setup
 root=Path(sys.argv[1])
 if len(sys.argv)>2 and sys.argv[2]!='-':extract(sys.argv[2],root,int(sys.argv[4]) if len(sys.argv)>4 else 104)
 p,r,v,f,K,c=setup(root,0)
 steps=int(sys.argv[3]) if len(sys.argv)>3 else 4500
 positions=optimize(root,p,r,v,f,K,steps)
 cell=.05
 x,z=np.floor((c[:,[0,2]].min(0)-5)/cell)*cell
 w,h=np.ceil((c[:,[0,2]].max(0)+5-[x,z])/cell).astype(int)
 if max(w,h)>1000:raise ValueError('轨迹范围异常，请重扫')
 m=dict(w=int(w),h=int(h),x=float(x),z=float(z),cell=cell,gaussians=len(positions),frames=len(c))
 m.update(kind='video',steps=steps,start=c[0,[0,2]].tolist(),height=float(np.median(c[:,1])),scaleSource='estimated')
 (root/'grid.json').write_text(json.dumps(m))
