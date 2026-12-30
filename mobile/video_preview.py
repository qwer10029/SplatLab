"""Display-only footprint of voted surface Gaussians."""
from pathlib import Path
import sys,json,numpy as np,cv2
from scipy.ndimage import distance_transform_edt
root=Path(sys.argv[1]);m=json.loads((root/'grid.json').read_text())
p=np.fromfile(root/'room.splat','<f4').reshape(-1,8)
labels=np.fromfile(root/'semantic.bin','u1')
w,h=m['w'],m['h'];cell=m['cell']
floor=np.zeros((h,w),'u1');obs=np.zeros_like(floor)
def scatter(raster,idx,r):
 xy=np.rint((p[idx][:,[0,2]]-[m['x'],m['z']])/cell).astype(int)
 xy=xy[(xy[:,0]>=0)&(xy[:,0]<w)&(xy[:,1]>=0)&(xy[:,1]<h)]
 raster[xy[:,1],xy[:,0]]=1
 raster[:]=cv2.dilate(raster,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(r,r)))
scatter(floor,labels==1,5)
scatter(obs,(labels==2)&(p[:,1]<.28)&(p.view('u1')[:,27]>=64),1)
clear=distance_transform_edt((floor>0)&(obs==0))*cell
clear.astype('<f4').tofile(root/'clear.bin');obs.tofile(root/'obs.bin')
print('preview only',int((clear>.093).sum()),'cells')
