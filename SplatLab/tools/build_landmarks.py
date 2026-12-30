"""Back-project SIFT features with trained Gaussian expected depth, check other cameras."""
from pathlib import Path
import numpy as np,torch,cv2,gsplat,json
import sys
sys.path.insert(0,'/lab/src')
root=Path('/data/video-204032-loop' if 'loop' in sys.argv else
          '/data/video-204032' if {'monday','class'}.intersection(sys.argv) else '/data/video-162144')
from refine import Refiner,tensor as t
model=Refiner(root)
if 'replay' in sys.argv:
 meta=json.loads((root/'replay/poses.json').read_text())
 K=np.asarray(meta['K']);K[:2]*=.4
 (root/'replay/depth.bin').write_bytes(b''.join(model.depth(M,K) for M in meta['views']))
 sys.exit(0)
a=np.load(root/'anchors.npz')
views,K=a['views'],a['K']
names=json.loads((root/'registered.json').read_text())
cv2.setNumThreads(3)
sift=cv2.SIFT_create(nfeatures=1600,contrastThreshold=.018)
learned='learned' in sys.argv
if learned:
 from learned import load,extract
 net=load()
depths=[]
for M in views:
 out,alpha,_=gsplat.rasterization(*model.args,t(M)[None],t(K)[None],800,450,render_mode='RGB+ED',near_plane=.12,packed=False)
 d=out[0,:,:,3].cpu().numpy().copy()
 d[alpha[0,:,:,0].cpu().numpy()<.78]=0
 depths.append(d)
xyz=[];desc=[];ids=[]
for j,(M,d,name) in enumerate(zip(views,depths,names)):
 im=cv2.imread(str(root/'images'/name),0)
 if learned:
    p,F=extract(net,im);F=F.cpu().numpy()
 else:
    k,F=sift.detectAndCompute(im,None)
    p=np.array([i.pt for i in k])
 x,y=np.rint(p).astype(int).T
 x=x.clip(0,799);y=y.clip(0,449)
 z=d[y,x]
 span=(cv2.dilate(d,np.ones((5,5),'u1'))-cv2.erode(d,np.ones((5,5),'u1')))[y,x]
 X=(np.c_[p,np.ones(len(p))]@np.linalg.inv(K).T*z[:,None]-M[:3,3])@M[:3,:3]
 votes=np.zeros(len(X))
 for i in range(max(0,j-7),min(len(views),j+8)):
    if i==j:continue
    v=views[i];P=(X@v[:3,:3].T+v[:3,3])@K.T
    h=P[:,2];u,w=np.rint(P[:,:2]/h.clip(.01)[:,None]).astype(int).T
    ok=(h>.15)&(u>=0)&(u<800)&(w>=0)&(w<450)
    votes[ok]+=abs(depths[i][w[ok],u[ok]]-h[ok])<.035*h[ok]
 keep=(votes>=2)&(span<.09*z)&(z>.2)&(z<6)
 xyz.append(X[keep]);desc.append(F[keep]);ids.extend([j]*keep.sum())
print('landmarks',len(ids),'per view',np.percentile(np.bincount(ids),[0,50,100]))
np.savez(root/('learned.npz' if learned else 'landmarks.npz'),xyz=np.vstack(xyz).astype('f'),des=np.vstack(desc).astype('f2' if learned else 'u1'),ids=np.array(ids,'i'))

