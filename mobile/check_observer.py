"""Compare camera localization to registered poses without touching the dog start."""
from locate import Locator,Path,cv2,np
import sys
root=Path(sys.argv[1])
gt=np.load(root/'anchors.npz')['cameras']
files=sorted((root/'images').glob('*.jpg'))
if (root/'registered.json').exists():
 import json
 files=[root/'images'/f for f in json.loads((root/'registered.json').read_text())]
for crop in ['none','crop','portrait']:
 loc=Locator(root);err=[]
 for i in np.linspace(0,len(files)-1,min(len(files),12),dtype=int):
    frame=cv2.imread(str(files[i]))
    if crop=='portrait':frame=cv2.rotate(frame,cv2.ROTATE_90_CLOCKWISE)
    if crop=='crop':
        h,w=frame.shape[:2]
        frame=frame[h//8:-h//8].copy()
    loc.prev=None
    pose=loc.match(frame)
    if pose:err.append(float(np.linalg.norm(gt[i]-pose['C'])))
 print('cropped',crop,'poses',len(err),'median',np.median(err),'max',max(err,default=None))
 assert len(err)>=min(len(files),10) and np.median(err)<.08
