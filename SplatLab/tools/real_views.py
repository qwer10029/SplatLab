"""Query frames between pairs of registered images. Interpolation is a proxy, not ground truth."""
from pathlib import Path
import json,sys,cv2,numpy as np
from scipy.spatial.transform import Rotation,Slerp
sys.path[:0]=['/lab/src','/app']
from tracking import Tracker
from locate import Locator
from audit import errors
monday=bool({'class','monday'}.intersection(sys.argv))
root=Path('/data/video-204032' if monday else '/data/video-162144')
a=np.load(root/'anchors.npz')
m=json.loads((root/'video.json').read_text())
times=np.rint(np.array(m['times'])*m['fps']).astype(int)
queries={int(round((times[i]+times[i+1])/2)):i for i in range(len(times)-1) if times[i+1]-times[i]>=4}
cap=cv2.VideoCapture('/data/VID_20261221_204032.mp4' if monday else '/data/VID_20261226_162144.mp4')
cap.set(cv2.CAP_PROP_ORIENTATION_AUTO,0)
models=[Locator(root),Tracker(root)]
results=[[],[]]
dest=root/'replay'
dest.mkdir(exist_ok=True)
meta=dict(K=a['K'].tolist(),views=[],info=[],total=len(queries),excluded=[])
for frame in range(max(queries)+1):
 if not cap.grab():break
 if frame not in queries:continue
 i=queries[frame]
 _,im=cap.retrieve()
 im=cv2.resize(im if monday else cv2.rotate(im,cv2.ROTATE_180),(960,540),interpolation=cv2.INTER_AREA)
 # Use the recording intrinsics for this camera mode.
 t=(frame-times[i])/(times[i+1]-times[i])
 R=Slerp([0,1],Rotation.from_matrix(a['views'][i:i+2,:3,:3]))(t).as_matrix()
 C=(1-t)*a['cameras'][i]+t*a['cameras'][i+1]
 M=np.c_[R,-R@C]
 for j,model in enumerate(models):
    model.prev=None;model.shape=None
    model.ratios=(a['K'][0,0]/800,)
    p=model.match(im)
    results[j].append(errors(p['M'],M) if p else (np.inf,np.inf))
    if j==1 and not p:meta['excluded'].append(dict(frame=frame,reason='no pose'))
    if j==1 and p:
        dist,angle=results[j][-1]
        if dist>.15 or angle>6:
            meta['excluded'].append(dict(frame=frame,between=[int(times[i]),int(times[i+1])],delta=dist,degrees=angle,position=p['C'],inliers=p['inliers'],error=p['error']))
            print('check',frame,i,dist,angle,p['method'],p['inliers'],p['error']);continue
        cv2.imwrite(str(dest/('%04d.jpg'%len(meta['views']))),im)
        meta['views'].append(p['M'])
        meta['info'].append(dict(frame=frame,method=p['method'],inliers=p['inliers'],error=p['error']))
(dest/'poses.json').write_text(json.dumps(meta))
for E in results:
 e,d=np.array(E).T
 print('n',len(e),'returned',np.isfinite(e).sum(),'within proxy',((e<.15)&(d<6)).sum(),'median',np.median(e),np.median(d))




