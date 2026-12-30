"""Evaluate unseen video frames by global SIFT retrieval + PnP without temporal matching."""
import argparse, json, time
import cv2, numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation, Slerp
from scene_io import WORK,CAP,camera_K,views_from,read_json,save_json

def build(d,root):
    cv2.setNumThreads(3); cv2.setRNGSeed(49)
    K=camera_K(d,800);views=views_from(d)
    imids=d['cam_id'];pointids=d['pt_id']
    xyz=d['pts'];keep=(d['lens']>=3)&(d['err']<1.95)&(xyz[:,1]>-.22)
    index=np.cumsum(keep)-1
    sift=cv2.SIFT_create(nfeatures=2600,contrastThreshold=.018)
    info=[];obs=[];descr=[];refs=[]
    for j,num in enumerate(d['indices']):
        image=cv2.imread(str(CAP/'images'/f'{num:04d}.jpg'),0)
        image=cv2.resize(image,(800,450),interpolation=cv2.INTER_AREA)
        k,v=sift.detectAndCompute(image,None)
        m=(imids==j)&keep[pointids]
        q=d['uv'][m]*.625-.5
        loc=np.array([p.pt for p in k])
        er,b=cKDTree(loc).query(q)
        ok=np.where(er<=1.55)[0]
        ordered=ok[np.argsort(er[ok])]
        ordered=ordered[np.unique(b[ordered],return_index=True)[1]]
        obs.extend(index[pointids[m][ordered]])
        descr.extend(v[b[ordered]])
        refs.extend([j]*len(ordered))
        info.append(dict(frame=int(d['frames'][j]),points=int(m.sum()),descriptors=len(ordered)))
    np.savez(root/'anchors.npz',des=np.asarray(descr,'u1'),idx=np.asarray(obs,'i'),ids=np.asarray(refs,'i'),views=views,xyz=xyz[keep],K=K,cameras=d['C'])
    save_json(root/'train-frames.json',info)
    print('landmarks',int(keep.sum()),'descriptors',len(obs),'views',len(views))

def measure(d,root):
    from locate import Locator
    cv2.setNumThreads(3);cv2.setRNGSeed(71)
    # The legacy Locator expects float descriptors. Its database lookup is global.
    a=np.load(root/'anchors.npz')
    model=Locator.__new__(Locator)
    model.K=a['K'].copy();model.xyz=a['xyz'];model.idx=a['idx'];model.views=a['views']
    model.des=np.float32(a['des'])
    model.index=cv2.flann_Index(model.des,dict(algorithm=1,trees=5))
    model.prev=None
    sift=cv2.SIFT_create(nfeatures=2300,contrastThreshold=.018)
    fr=d['frames'];C=d['C'];R=d['R']
    queries={int((l+r)//2):i for i,(l,r) in enumerate(zip(fr,fr[1:])) if r-l>=2}
    assert not (set(fr)&set(queries))
    movie=cv2.VideoCapture('/data/class.mp4')
    movie.set(cv2.CAP_PROP_ORIENTATION_AUTO,0)
    replay=root/'replay';replay.mkdir(exist_ok=True)
    poses=dict(K=model.K.tolist(),info=[],views=[],total=len(queries),excluded=[])
    slerp=Slerp(fr,Rotation.from_matrix(R))
    records=[];start=time.time()
    for frame in range(int(fr[-1])+1):
        if not movie.grab():break
        if frame not in queries:continue
        ok,raw=movie.retrieve()
        assert ok
        j=queries[frame]
        image=cv2.resize(raw,(960,540),interpolation=cv2.INTER_AREA)
        gray=cv2.cvtColor(cv2.resize(raw,(800,450),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
        keys,q=sift.detectAndCompute(gray,None)
        idx,dist=model.index.knnSearch(q,8,params=dict(checks=100))
        ref=model.idx[idx]
        second=np.where(ref!=ref[:,:1],dist,np.inf).min(axis=1)
        keep=(dist[:,0]<.69*second)&(dist[:,0]<210**2)
        # Each 3D landmark votes at most once.
        ids=np.where(keep)[0];ids=ids[np.argsort(dist[ids,0])]
        ids=ids[np.unique(ref[ids,0],return_index=True)[1]]
        X=model.xyz[ref[ids,0]]
        x=np.asarray([k.pt for k in keys],np.float32)[ids]
        model.prev=None
        result=model.solve(gray,x,X,0)
        record=dict(frame=frame,between=[int(fr[j]),int(fr[j+1])],candidate_points=len(x))
        if not result:
            record.update(passed=False,reason='no pose')
        else:
            t=(frame-fr[j])/(fr[j+1]-fr[j])
            P=np.asarray(result['M'])
            center=(1-t)*C[j]+t*C[j+1]
            pos=float(np.linalg.norm(result['C']-center))
            ang=float(np.rad2deg((Rotation.from_matrix(P[:,:3])*slerp(frame).inv()).magnitude()))
            record.update(passed=pos<=.15 and ang<=6,delta=pos,degrees=ang,inliers=int(result['inliers']),error=result['error'])
        records.append(record)
        if not record['passed']:
            poses['excluded'].append(record);continue
        k=len(poses['views'])
        assert cv2.imwrite(str(replay/f'{k:04d}.jpg'),image,[cv2.IMWRITE_JPEG_QUALITY,93])
        poses['views'].append(result['M'])
        poses['info'].append(dict(frame=frame,inliers=result['inliers'],error=result['error'],method='SIFT+PnP'))
        if k%40==0:print('query',k,'frame',frame,'inliers',record['inliers'],'seconds',round(time.time()-start,1))
    movie.release()
    assert len(records)==len(queries)
    save_json(root/'validation.json',records)
    save_json(replay/'poses.json',poses)
    print('global retrieval',sum('delta' in e for e in records),'passed',len(poses['info']),'of',len(queries),'excluded',len(poses['excluded']))
    for field in ['delta','degrees','inliers','error']:
        print(field,'10/50/90/max',np.percentile([a[field] for a in records if field in a],[10,50,90,100]))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('run')
    ap.add_argument('model')
    args=ap.parse_args()
    assert args.run.isalnum() and args.model.isalnum()
    root=WORK/args.run/args.model
    scene=dict(np.load(root/'ground.npz'))
    if not (root/'anchors.npz').exists():build(scene,root)
    measure(scene,root)
