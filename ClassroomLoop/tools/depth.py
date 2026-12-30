"""Cache semantic floor evidence and depth predictions without writing to the demo."""
import cv2, numpy as np, time
from pathlib import Path
from overhead import infer

cap=Path('/work/capture')
cache=cap/'depth'
cache.mkdir(exist_ok=True)
cv2.setNumThreads(2)
t0=time.time()
for i,path in enumerate(sorted((cap/'images').glob('*.jpg'))):
    out=cache/(path.stem+'.npz')
    if out.exists():continue
    im=cv2.resize(cv2.imread(str(path)),(800,450),interpolation=cv2.INTER_AREA)
    depth,prob=infer(im)
    assert np.isfinite(depth).all() and np.isfinite(prob).all()
    np.savez(out,d=depth.astype('f2'),p=np.rint(prob*255).astype('u1'))
    if i%15==0:
        print(i,'floor',round(float((prob>.5).mean()),3),'depth percentiles',np.round(np.percentile(depth,[10,50,90]),2),'seconds',round(time.time()-t0,2))
print('depth frames',len(list(cache.glob('*.npz'))))
