import cv2,numpy as np
from pathlib import Path
cv2.setNumThreads(3)
class Locator:
 def __init__(self,root):
    a=np.load(root/'anchors.npz')
    self.K=a['K'];self.xyz=a['xyz'];self.idx=a['idx'];self.views=a['views']
    self.des=a['des'];self.index=cv2.flann_Index(self.des,dict(algorithm=1,trees=5))
    self.sift=cv2.SIFT_create(nfeatures=1700)
    self.prev=None
    self.trainingK=self.K.copy();self.shape=None
 def match(self,frame):
    gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
    if self.shape!=gray.shape:
        h,w=gray.shape;self.prev=None;self.shape=gray.shape
        f=self.trainingK[0,0]*max(h,w)/max(self.trainingK[:2,2]*2)
        self.K=np.array([[f,0,w/2],[0,f,h/2],[0,0,1.]])
    if abs(gray.shape[1]/gray.shape[0]-self.K[0,2]/self.K[1,2])>.03: return None
    prev=self.prev;self.prev=None
    if prev is not None and prev[3]<6:
        last,p,X,age=prev
        out,st,err=cv2.calcOpticalFlowPyrLK(last,gray,p,None,winSize=(17,17),maxLevel=3)
        ok=(st.ravel()>0)&(err.ravel()<18)
        pose=self.solve(gray,out[ok],X[ok],age+1)
        if pose:return pose
    keys,q=self.sift.detectAndCompute(gray,None)
    if q is None or len(q)<12:return None
    ix,dist=self.index.knnSearch(q,6,params=dict(checks=64))
    refs=self.idx[ix];other=refs!=refs[:,0,None]
    nextd=np.where(other,dist,np.inf).min(1)
    ok=(dist[:,0]<.68*nextd)&(dist[:,0]<190**2)
    _,ii=np.unique(refs[ok,0],return_index=True)
    p=np.float32([k.pt for k in keys])[ok][ii]
    X=self.xyz[refs[ok,0][ii]]
    original=self.K.copy();best=None
    for scale in [1.,.9,1.1,.8,1.2]:
        f=original[0,0]*scale
        if not .48*max(gray.shape)<f<1.48*max(gray.shape):continue
        self.K[0,0]=self.K[1,1]=f
        candidate=self.solve(gray,p,X,0)
        if candidate:
            score=candidate['inliers']/(1+.22*candidate['error'])
            if best is None or score>best[0]:best=score,candidate,self.K.copy(),self.prev
            if scale==1 and candidate['inliers']>=70 and candidate['error']<1.35:break
    if best:
        _,result,self.K,self.prev=best
        return result
    self.K=original
    return None
 def solve(self,gray,p,X,age):
    if len(p)<12:return None
    ok,r,t,inl=cv2.solvePnPRansac(X,p,self.K,None,iterationsCount=200,reprojectionError=3.5,confidence=.999,flags=cv2.SOLVEPNP_EPNP)
    if not ok or inl is None or len(inl)<max(12,.28*len(p)):return None
    p=p[inl.ravel()];X=X[inl.ravel()]
    if np.ptp(p,axis=0).min()<55:return None
    r,t=cv2.solvePnPRefineLM(X,p,self.K,None,r,t)
    R=cv2.Rodrigues(r)[0];C=-R.T@t.ravel()
    if not .18<C[1]<4.5:return None
    if gray.shape[0]>gray.shape[1]:
        if abs(R[0,1])<.15 and R[2,1]>-.65:return None
    elif R[1,1]>-.15 and R[2,1]>-.65:return None
    err=np.linalg.norm(cv2.projectPoints(X,r,t,self.K,None)[0].reshape(-1,2)-p,axis=1)
    if np.median(err)>2.5:return None
    self.prev=gray,p,X,age
    return dict(focal=float(self.K[0,0]),M=np.c_[R,t].tolist(),C=C.tolist(),inliers=len(p),error=round(float(np.median(err)),2))
