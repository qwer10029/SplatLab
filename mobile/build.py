import cv2,numpy as np,json
from scipy.spatial import cKDTree
from sfm import reconstruct
cv2.setNumThreads(3)
def normalize(v):return v/max(1e-8,np.linalg.norm(v))
def setup(root,height):
 rec=reconstruct(root)
 ims=sorted(rec.images.values(),key=lambda i:i.name)
 if len(ims)<5:raise ValueError('成功定位照片不足 5 张，请增加横向移动和重叠。')
 K=rec.cameras[ims[0].camera_id].calibration_matrix()
 M=np.stack([i.cam_from_world.matrix() for i in ims])
 C=np.array([-m[:,:3].T@m[:,3] for m in M])
 # One inconsistent SfM translation must not determine the fitted floor.
 jumps=np.linalg.norm(np.diff(C,axis=0),axis=1)
 typical=max(1e-8,np.median(jumps))
 ok=np.ones(len(C),bool)
 for j in range(1,len(C)-1):
    if min(jumps[j-1:j+1])>4*typical and np.linalg.norm(C[j-1]-C[j+1])<3.5*typical:ok[j]=False
 if not ok.all():
    ims=[i for i,keep in zip(ims,ok) if keep];C=C[ok];M=M[ok]
 if len(ims)<5:raise ValueError('稳定相机数量不足，请慢速拍摄。')
 pts=rec.points3D
 ids=[k for k,p in pts.items() if p.error<2 and p.track.length()>=3]
 if len(ids)<120:raise ValueError('稳定三维点不足，请拍摄纹理更丰富的环境。')
 raw=np.stack([pts[i].xyz for i in ids])
 rgb=np.stack([pts[i].color for i in ids])/255.
 from footage import align
 B,origin,scale=align(root,K,M,C,ims,raw,ids,height)
 cloud=(raw-origin)@B.T*scale
 cameras=(C-origin)@B.T*scale
 (root/'registered.json').write_text(json.dumps([im.name for im in ims]))
 print('camera bounds',cameras.min(0),cameras.max(0),'points',len(ids))
 lookup={k:n for n,k in enumerate(ids)}
 frames=[];refs=[];desc=[];views=[]
 sift=cv2.SIFT_create(nfeatures=2600)
 for im,mat,c in zip(ims,M,cameras):
    frame=cv2.imread(str(root/'images'/im.name))
    R=mat[:,:3]@B.T;view=np.eye(4);view[:3,:3]=R;view[:3,3]=-R@c
    views.append(view);frames.append(cv2.resize(frame[:,:,::-1],None,fx=.5,fy=.5))
    xy=[(p.xy,lookup[p.point3D_id]) for p in im.points2D if p.has_point3D() and p.point3D_id in lookup]
    if len(xy)<10:continue
    keys,d=sift.detectAndCompute(cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY),None)
    if d is None:continue
    dist,j=cKDTree([k.pt for k in keys]).query([p[0]-.5 for p in xy])
    valid=dist<1.8
    refs.extend(np.array([p[1] for p in xy])[valid]);desc.extend(d[j[valid]])
 if len(desc)<40:raise ValueError('可用定位特征过少。')
 np.savez(root/'anchors.npz',K=K,xyz=cloud,des=np.float32(desc),idx=refs,views=views,cameras=cameras)
 return cloud,rgb,np.array(views),np.array(frames),K,cameras
