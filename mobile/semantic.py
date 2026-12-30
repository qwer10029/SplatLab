"""Attach multi-view floor votes to trained 3D Gaussian IDs. Appearance stays untouched."""
from pathlib import Path
from overhead import infer
import json,cv2,numpy as np,sys
root=Path(sys.argv[1])
f=np.fromfile(root/'room.splat','<f4').reshape(-1,8)
a=np.load(root/'anchors.npz');K=a['K'];views=a['views']
frames=json.loads((root/'registered.json').read_text())
vis=np.zeros(len(f));floor=vis.copy()
for j in range(0,len(views),2):
 im=cv2.imread(str(root/'images'/frames[j]))
 h,w=im.shape[:2]
 depth,prob=infer(im)
 v=views[j]
 p=(f[:,:3]@v[:3,:3].T+v[:3,3])@K.T
 u=np.rint(p[:,:2]/p[:,2:3].clip(.01)).astype(int)
 valid=(p[:,2]>.25)&(p[:,2]<6)&(u[:,0]>=0)&(u[:,0]<w)&(u[:,1]>=0)&(u[:,1]<h)
 idx=np.where(valid)[0];x,y=u[idx].T
 z=p[idx,2]
 scale=np.median(z/depth[y,x]);keep=abs(depth[y,x]*scale-z)<np.maximum(.27,z*.21)
 ids=idx[keep]
 vis[ids]+=1;floor[ids]+=prob[y[keep],x[keep]]
ratio=floor/np.maximum(1,vis)
support=((vis>=2)&(ratio>.56)&(abs(f[:,1])<.16))|((abs(f[:,1])<.055)&(ratio>.3))
nav=np.where(support,1,np.where((f[:,1]>.055)&(ratio<.5),2,0)).astype('u1')
nav.tofile(root/'semantic.bin')
np.savez_compressed(root/'votes.npz',vis=vis,floor=floor)
print('ground and obstacle candidates',np.bincount(nav))
