"""Compare live relocalization with stored poses. The replay estimates are proxies."""
import cv2,numpy as np,json,sys
from pathlib import Path
sys.path.insert(0,'/lab/src')
from tracking import Tracker

def errors(p,q):
    a,b=np.asarray(p)[:3],np.asarray(q)[:3]
    center=lambda m:-m[:,:3].T@m[:,3]
    cosine=(np.sum(a[:,:3]*b[:,:3])-1)/2
    return float(np.linalg.norm(center(a)-center(b))),float(np.degrees(np.arccos(np.clip(cosine,-1,1))))

def measure(model,files,reference=None):
    matches=0
    errors_by_view=[]
    for i,f in enumerate(files):
        im=cv2.imread(str(f))
        scale=min(1,1080/max(im.shape))
        if scale<1:im=cv2.resize(im,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        if reference is not None:model.prev=None
        pose=model.match(im)
        if not pose:continue
        matches+=1
        if reference is not None:
            d,r=errors(pose['M'],reference[i])
            if d>.15 or r>6:errors_by_view.append((i,round(d,3),round(r,1)))
    print('frames',len(files),'poses',matches,'outliers (index, m, deg)',errors_by_view if reference is not None else 'no reference')

if __name__=='__main__':
    for scene in ['204032','162144']:
        root=Path('/data/video-'+scene)
        print('Scene',scene)
        model=Tracker(root)
        views=json.loads((root/'replay/poses.json').read_text())['views']
        measure(model,[root/'replay'/f'{i:04}.jpg' for i in range(len(views))],views)
    if 'extra' in sys.argv:
        trial=Path('/data/pose-trial')
        poses=np.load(trial/'poses.npy')
        measure(model,[trial/f'sim{i}.jpg' for i in range(len(poses))],poses)
        model.prev=None
        measure(model,sorted(trial.glob('???-*.jpg')))


