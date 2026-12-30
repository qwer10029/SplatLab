"""Extract a high-overlap image sequence from the original phone clip."""
from pathlib import Path
import json, sys
import cv2
import numpy as np
import pycolmap as pc

root=Path('/work/capture')
video=Path('/data/class.mp4')
cv2.setNumThreads(3)
root.mkdir(exist_ok=True)
folder=root/'images'
folder.mkdir(exist_ok=True)
width,height=1280,720
if not (root/'frames.json').exists():
    cap=cv2.VideoCapture(str(video))
    cap.set(cv2.CAP_PROP_ORIENTATION_AUTO,0)
    fps=cap.get(cv2.CAP_PROP_FPS)
    count=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    assert count==662, 'This reconstruction is for VID_20261221_204032 only'
    # Stay dense through the two early turns and when re-entering the aisle.
    nearest=[0]
    while nearest[-1]<count-1:
        sec=nearest[-1]/fps
        step=3 if 2.5<=sec<=8.5 or 9.7<=sec<=11.5 or 12.1<=sec<=14.8 or sec>=19 else 5
        nearest.append(min(count-1,nearest[-1]+step))
    if nearest[-1]-nearest[-2]<2:del nearest[-2]
    candidates={}
    for j in range(count):
        if not cap.grab():raise RuntimeError(f'decode failed at {j}')
        k=len(candidates)
        target=nearest[k]
        if abs(j-target)>1:continue
        ok,img=cap.retrieve()
        assert ok and img.shape[:2]==(1080,1920)
        im=cv2.resize(img,(width,height),interpolation=cv2.INTER_AREA)
        small=cv2.resize(im,(800,450),interpolation=cv2.INTER_AREA)
        gray=cv2.cvtColor(small,cv2.COLOR_BGR2GRAY)
        score=float(cv2.Laplacian(gray,cv2.CV_32F).var())
        if j==0 or j==target-1:best=None
        # Penalize clustered samples. Endpoints are always retained.
        prev=candidates[k-1][0] if k else -100
        quality=score*(1 if j==target else .96)*(.40 if j-prev<2 else 1)
        if best is None or quality>best[0] or j==count-1:
            best=(quality,j,im,score)
        if j==0 or j==count-1 or j>=target+1:
            _,idx,im,score=best
            name=f'{k:04d}.jpg'
            assert cv2.imwrite(str(folder/name),im,[cv2.IMWRITE_JPEG_QUALITY,97])
            candidates[k]=(idx,score)
    cap.release()
    frames=[v[0] for v in candidates.values()]
    assert len(frames)==len(nearest) and frames[0]==0 and frames[-1]==661 and min(np.diff(frames))>=1
    meta=dict(fps=fps,width=width,height=height,frames=frames,times=[round(k/fps,6) for k in frames],
              sharpness=[round(v[1],3) for v in candidates.values()])
    (root/'frames.json').write_text(json.dumps(meta))
    print('frames',len(frames),'intervals',np.unique(np.diff(frames),return_counts=True),'sharpness',np.percentile(meta['sharpness'],[0,25,50,100]))
if (root/'features.db').exists():raise FileExistsError('features.db already exists')
pc.logging.minloglevel=pc.logging.WARNING
opts=pc.SiftExtractionOptions()
opts.max_num_features=4500
opts.num_threads=7
opts.peak_threshold=.0045
reader=pc.ImageReaderOptions()
reader.camera_params=','.join(map(str,[1169.0,1181.0,width/2,height/2]))
pc.extract_features(str(root/'features.db'),str(folder),reader_options=reader,
    camera_mode=pc.CameraMode.SINGLE,camera_model='PINHOLE',sift_options=opts,device=pc.Device.cpu)
print('features ready')
