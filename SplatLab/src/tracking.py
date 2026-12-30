"""Relocalize to one Gaussian map and maintain short bidirectional tracks."""
import base64,time,threading,cv2,numpy as np

cv2.setNumThreads(3)

def root_sift(F):
    return np.sqrt(F/(F.sum(1,keepdims=True)+1e-8)).astype('f')

class Tracker:
 def __init__(self,root,live=False):
    cv2.setRNGSeed(0)
    self.root=root
    self.prev=self.shape=self.deep=self.refiner=None
    self.turn=self.good_at=self.global_at=0
    a=np.load(root/'anchors.npz')
    self.xyz,self.idx,self.cameras=a['xyz'],a['idx'],a['cameras']
    self.des=a['des']
    self.index=cv2.flann_Index(self.des,dict(algorithm=1,trees=5))
    # K60 live capture and the original, more tightly cropped recording.
    self.ratios=(.735,float(a['K'][0,0]/(2*a['K'][0,2])))
    # Chrome sends the uncropped K60 camera, while the source video has a
    # tighter digital crop. Do not reselect its focal length at each refresh.
    if live and root.name=='video-204032-loop':self.ratios=(.735,)
    a=np.load(root/'landmarks.npz')
    self.world=a['xyz'];self.ref=a['ids']
    self.bank=cv2.flann_Index(root_sift(a['des'].astype('f')),dict(algorithm=1,trees=5))
    self.sift=cv2.SIFT_create(nfeatures=2300,contrastThreshold=.018)
    if (root/'learned.npz').exists():
        if live:
            threading.Thread(target=self._warm,daemon=True).start()
        else:
            from learned import ReferenceBank
            self.deep=ReferenceBank(root)

 def _warm(self):
    # Sparse/depth localisation is immediately usable while the GPU bank loads.
    try:
        from learned import ReferenceBank
        self.deep=ReferenceBank(self.root)
    except Exception as e:
        print('Learned features unavailable:',e)

 def renderer(self):
    if self.refiner is None:
        from refine import Refiner
        self.refiner=Refiner(self.root)
    return self.refiner

 def overlay(self,pose,shape):
    # Rotate the overlay pose with the phone image. Keep the native pose for tracking.
    h,w=shape;M=np.array(pose['M'])
    if h>w:
        if not self.turn or abs(M[0,1])>.18:self.turn=1 if M[0,1]<0 else -1
        M[:2]=[-self.turn*M[1],self.turn*M[0]]
        pose=dict(pose,M=M.tolist(),turn=self.turn)
    f=pose['focal']*320/max(w,h)
    try:
        depth=self.renderer().depth(M,[[f,0,160],[0,f,90],[0,0,1]])
        return dict(pose=pose,depth=base64.b64encode(depth).decode())
    except Exception as e:
        print('No depth:',e)
        return dict(pose=pose)

 def solve(self,gray,p,X,age,mode):
    if len(p)<12:return None
    ok,r,t,inl=cv2.solvePnPRansac(X,p,self.K,None,iterationsCount=500,reprojectionError=3.5,confidence=.999,flags=cv2.SOLVEPNP_AP3P)
    if not ok or inl is None or len(inl)<max(12,len(p)*.24):return None
    p=p[inl.ravel()];X=X[inl.ravel()]
    r,t=cv2.solvePnPRefineLM(X,p,self.K,None,r,t)
    R=cv2.Rodrigues(r)[0];C=-R.T@t.ravel()
    if not .18<C[1]<3.5 or np.min(np.linalg.norm(self.cameras-C,axis=1))>3:return None
    err=np.linalg.norm(cv2.projectPoints(X,r,t,self.K,None)[0].reshape(-1,2)-p,axis=1)
    keep=(err<3.5)&((X@R[2]+t[2,0])>.1)
    p,X,err=p[keep],X[keep],err[keep]
    if len(p)<12 or np.median(err)>2.25 or np.ptp(p,axis=0).min()<55:return None
    support=cv2.contourArea(cv2.convexHull(p))/gray.size
    if support<.006:return None
    self.prev=gray,p,X,age
    return dict(focal=float(self.K[0,0]),M=np.c_[R,t].tolist(),C=C.tolist(),inliers=len(p),error=round(float(np.median(err)),2),support=support,method=mode,source='flow' if age else 'map')

 def best(self,gray,candidates):
    best=None
    for mode,p,X in candidates:
        for ratio in self.focals:
            self.K[0,0]=self.K[1,1]=ratio*max(gray.shape)
            pose=self.solve(gray,p,X,0,mode)
            if pose and (ratio==self.ratios[0] or pose['support']>=.02):
                # Depth landmarks on a small patch constrain focal length poorly.
                score=pose['inliers']/(1+.1*pose['error'])
                if mode!='sparse' and ratio==self.ratios[0] and pose['support']<.15:score+=2
                if not best or score>best[0]:best=score,pose,self.prev
    if best:
        _,pose,self.prev=best
        self.K[0,0]=self.K[1,1]=pose['focal']
        return pose

 def flow(self,gray,prev):
    old,p,X,age=prev
    q,st,err=cv2.calcOpticalFlowPyrLK(old,gray,p,None,winSize=(21,21),maxLevel=4)
    back,ok,_=cv2.calcOpticalFlowPyrLK(gray,old,q,None,winSize=(21,21),maxLevel=4)
    valid=(st.ravel()>0)&(ok.ravel()>0)&(err.ravel()<20)&(np.linalg.norm(back-p,axis=1)<1.4)
    return self.solve(gray,q[valid],X[valid],age+1,'flow')

 def match(self,frame):
    gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
    h,w=gray.shape
    now=time.monotonic()
    if self.shape!=gray.shape or now-self.good_at>1.2:
        self.prev=None;self.shape=gray.shape
        self.K=np.array([[0.,0,w/2],[0,0,h/2],[0,0,1.]])
    prev,f=self.prev,self.K[0,0]
    self.focals=(f/max(h,w),) if prev else self.ratios
    pose=self.flow(gray,prev) if prev and prev[3]<10 else None
    if not pose:
        pose=self.classical(gray)
        deep=self.deep
        if not pose and deep:
            options=[-1,1,0] if h>w else [0,2]
            for angle in sorted(options,key=lambda k:k!=self.deep.last):
                guess=self.best(gray,(('xfeat',p,X) for p,X,_ in self.deep.query(gray,angle)))
                if guess and guess['inliers']>=16:
                    self.deep.last=angle
                    pose=self.renderer().align(gray,self.K,guess)
                    if pose:
                        if pose['method']=='render':self.prev=self.refiner.track
                        break
        if pose:self.global_at=now
        else:
            # A weak periodic refresh may still have a short, valid optical track.
            self.K[0,0]=self.K[1,1]=f
            self.prev=prev
            if prev and prev[3]>=10 and now-self.global_at<4:pose=self.flow(gray,prev)
    if pose:self.good_at=time.monotonic()
    return pose

 def classical(self,gray):
    k,F=self.sift.detectAndCompute(gray,None)
    if F is None or len(F)<12:return None
    pts=np.float32([x.pt for x in k])
    matches=[]
    # Known sparse tracks first. Reject ambiguous matches against a different 3D point.
    ix,d=self.index.knnSearch(F,6,params=dict(checks=80))
    ids=self.idx[ix]
    other=np.where(ids!=ids[:,0,None],d,np.inf).min(1)
    mask=(d[:,0]<.72*other)&(d[:,0]<205**2)
    matches.append(('sparse',pts[mask],self.xyz[ids[mask,0]],d[mask,0]/(205**2)))
    # Retrieve covisible keyframes, then match against their depth-verified landmarks.
    ix,d=self.bank.knnSearch(root_sift(F),8,params=dict(checks=96))
    ref=self.ref[ix]
    votes=np.bincount(ref[:,0],weights=np.maximum(0,1-d[:,0]/.25),minlength=len(self.cameras))
    v=np.convolve(votes,[.3,.65,1,.65,.3],mode='same')
    for _ in range(3):
        j=v.argmax()
        if v[j]<4:break
        v[max(0,j-6):j+7]=0
        near=abs(ref-j)<=4
        pos=near.argmax(1);rows=np.arange(len(F))
        chosen=ix[rows,pos];dist=d[rows,pos]
        X=self.world[chosen]
        different=np.linalg.norm(self.world[ix]-X[:,None],axis=2)>.065
        alt=np.where(different,d,np.inf).min(1)
        ok=near.any(1)&(dist<.22)&(dist<.78*alt)
        matches.append(('depth',pts[ok],X[ok],dist[ok]/.22))
    candidates=[]
    for name,p,X,cost in matches:
        order=np.argsort(cost)
        # Repeated orientations of the same feature may not count as separate inliers.
        _,i=np.unique(np.round(p[order]/3),axis=0,return_index=True)
        order=order[i]
        _,i=np.unique(np.round(X[order]*100),axis=0,return_index=True)
        order=order[i]
        if len(order)>=12:candidates.append((name,p[order],X[order]))
    return self.best(gray,candidates)
