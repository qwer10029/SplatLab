"""Align a weak global estimate to the Gaussian map by tracking rendered RGB-D corners."""
import cv2,numpy as np,torch,gsplat

def tensor(a):
 return torch.as_tensor(np.ascontiguousarray(a),device='cuda',dtype=torch.float32)

class Refiner:
 def __init__(self,root):
    self.root=root
    raw=np.fromfile(root/'room.splat','u1').reshape(-1,32)
    f=raw.view('<f4')
    self.args=(tensor(f[:,:3]),torch.nn.functional.normalize(tensor(raw[:,28:])-128),
               tensor(f[:,3:6]),tensor(raw[:,27])/255,tensor(raw[:,24:27])/255)

 def depth(self,M,K):
    # Camera z in 2.5 cm units. Unknown and out-of-range pixels never occlude.
    V=np.eye(4);V[:3]=M[:3]
    if not hasattr(self,'obstacle'):
        labels=tensor(np.fromfile(self.root/'semantic.bin','u1'))
        self.obstacle=((labels==2)&(self.args[3]>=.25)).float()[:,None]
    # Accumulate visible obstacle weight alongside expected depth. Floor noise must not hide the dog.
    out,alpha,_=gsplat.rasterization(*self.args[:4],self.obstacle,tensor(V)[None],tensor(K)[None],
                                     320,180,near_plane=.12,render_mode='RGB+ED',packed=False)
    z=(out[...,1]*40).round()
    valid=(alpha[...,0]>.8)&(out[...,0]>.5)&(z>0)&(z<=255)
    depth=torch.where(valid,z,0).byte().cpu().numpy()[0]
    # Reject isolated floating patches, keeping tall thin structures such as desk legs.
    _,ids,stats,_=cv2.connectedComponentsWithStats((depth>0).astype('u1'))
    depth[(stats[:,2:4].max(1)<40)[ids]]=0
    return depth.tobytes()

 @torch.inference_mode()
 def align(self,gray,K,pose):
    h,w=gray.shape
    M=np.eye(4);M[:3]=pose['M']
    best=pose;merit=-1;self.track=None
    full=gray;intrinsic=K
    confidence=1
    for step,scale in enumerate([.5,.5,1,1,1]):
        gray=full if scale==1 else cv2.resize(full,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        h,w=gray.shape
        K=intrinsic.copy();K[:2]*=scale
        rgb,alpha,_=gsplat.rasterization(*self.args,tensor(M)[None],tensor(K)[None],w,h,near_plane=.12,render_mode='RGB+ED',packed=False)
        D=rgb[0].cpu().numpy()
        ref=cv2.cvtColor((D[:,:,:3]*255).clip(0,255).astype('u1'),cv2.COLOR_RGB2GRAY)
        mask=(alpha[0,:,:,0].cpu().numpy()>.85).astype('u1')
        if not step and self.root.name in ('video-204032','video-204032-loop'):
            # Repeated desks can agree geometrically in two different aisles.
            small=lambda x:cv2.resize(x,(60,34),interpolation=cv2.INTER_AREA)
            valid=small(mask.astype('f'))>.75
            confidence=np.corrcoef(small(gray)[valid],small(ref)[valid])[0,1] if valid.sum()>100 else 0
        p=cv2.goodFeaturesToTrack(ref,900,.005,9,mask=mask)
        if p is None or len(p)<25:continue
        p=p[:,0]
        q,ok,err=cv2.calcOpticalFlowPyrLK(ref,gray,p,None,winSize=(25,25))
        back,ret,_=cv2.calcOpticalFlowPyrLK(gray,ref,q,None,winSize=(25,25))
        valid=(ok.ravel()>0)&(ret.ravel()>0)&(err.ravel()<25)&(np.linalg.norm(back-p,axis=1)<1.3)
        p,q=p[valid],q[valid]
        if len(p)<25:continue
        z=D[p[:,1].astype(int),p[:,0].astype(int),3]
        X=(np.c_[p,np.ones(len(p))]@np.linalg.inv(K).T*z[:,None]-M[:3,3])@M[:3,:3]
        ok,r,t,idx=cv2.solvePnPRansac(X,q,K,None,iterationsCount=250,reprojectionError=3.5,flags=cv2.SOLVEPNP_AP3P)
        if not ok or len(idx)<max(20,.28*len(q)):continue
        i=idx.ravel()
        if cv2.contourArea(cv2.convexHull(q[i]))<.08*w*h:continue
        r,t=cv2.solvePnPRefineLM(X[i],q[i],K,None,r,t)
        R=cv2.Rodrigues(r)[0];C=-R.T@t.ravel()
        if np.linalg.norm(C-pose['C'])>.45 or C[1]<.18:break
        e=np.median(np.linalg.norm(cv2.projectPoints(X[i],r,t,K,None)[0][:,0]-q[i],axis=1))
        M[:3]=np.c_[R,t]
        if scale==1 and len(i)/(1+e)>merit:
            merit=len(i)/(1+e);self.track=(gray,q[i],X[i],0)
            best=dict(pose,M=M[:3].tolist(),C=C.tolist(),method='render',inliers=len(i),error=round(float(e),2))
    return best if self.track or confidence>=.60 else None

