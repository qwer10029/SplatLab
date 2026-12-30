"""Export 800px keyframes and depth-checked landmarks for the SplatLab tracker."""
import cv2, gsplat, torch, numpy as np
from refine import Refiner, tensor
from scene_io import OUT, CAP, read_json, save_json

@torch.inference_mode()
def build():
    cv2.setNumThreads(3)
    names=read_json(OUT/'registered.json')
    assert all(n==f'{j:04d}.jpg' for j,n in enumerate(names))
    a=np.load(OUT/'anchors.npz')
    M,K=a['views'],a['K']
    assert len(names)==len(M)
    folder=OUT/'images'
    folder.mkdir(exist_ok=True)
    model=Refiner(OUT)
    depths=[]
    for name,m in zip(names,M):
        raw=cv2.imread(str(CAP/'images'/name))
        img=cv2.resize(raw,(800,450),interpolation=cv2.INTER_AREA)
        assert cv2.imwrite(str(folder/name),img,[cv2.IMWRITE_JPEG_QUALITY,95])
        out,alpha,_=gsplat.rasterization(*model.args,tensor(m)[None],tensor(K)[None],800,450,
                  render_mode='RGB+ED',near_plane=.12,packed=False)
        d=out[0,:,:,3].cpu().numpy().copy()
        d[alpha[0,:,:,0].cpu().numpy()<.78]=0
        depths.append(d)
    sift=cv2.SIFT_create(nfeatures=1600,contrastThreshold=.018)
    xyz=[];des=[];ids=[]
    Kinv=np.linalg.inv(K)
    for j,(name,m,d) in enumerate(zip(names,M,depths)):
        k,F=sift.detectAndCompute(cv2.imread(str(folder/name),0),None)
        p=np.array([i.pt for i in k])
        x,y=np.rint(p).astype(int).T
        x=x.clip(0,799);y=y.clip(0,449)
        z=d[y,x]
        kernel=np.ones((5,5),'u1')
        span=(cv2.dilate(d,kernel)-cv2.erode(d,kernel))[y,x]
        X=(np.c_[p,np.ones(len(p))]@Kinv.T*z[:,None]-m[:3,3])@m[:3,:3]
        votes=np.zeros(len(X))
        for offset in range(-7,8):
            if not offset:continue
            i=(j+offset)%len(M)
            v=M[i];P=(X@v[:3,:3].T+v[:3,3])@K.T
            h=P[:,2];u,w=np.rint(P[:,:2]/h.clip(.01)[:,None]).astype(int).T
            ok=(h>.15)&(u>=0)&(u<800)&(w>=0)&(w<450)
            votes[ok]+=abs(depths[i][w[ok],u[ok]]-h[ok])<.035*h[ok]
        keep=(votes>=2)&(span<.09*z)&(z>.2)&(z<6)
        xyz.append(X[keep]);des.append(F[keep]);ids.extend([j]*keep.sum())
    print('Depth landmarks',len(ids),'per frame',np.percentile(np.bincount(ids),[0,50,100]))
    np.savez(OUT/'landmarks.npz',xyz=np.vstack(xyz).astype('f'),des=np.vstack(des).astype('u1'),ids=np.array(ids,'i'))

def test():
    from tracking import Tracker
    tracker=Tracker(OUT)
    tracker.ratios=tracker.ratios[-1:]
    meta=read_json(OUT/'replay'/'poses.json')
    rows=[]
    for j,(m,info) in enumerate(zip(meta['views'],meta['info'])):
        image=cv2.imread(str(OUT/'replay'/f'{j:04d}.jpg'))
        tracker.prev=None
        pose=tracker.match(image)
        row=dict(frame=info['frame'],matched=bool(pose))
        if pose:
            A=np.asarray(m)
            delta=np.linalg.norm(np.array(pose['C'])+A[:,:3].T@A[:,3])
            dr=np.asarray(pose['M'])[:,:3]@A[:,:3].T
            deg=np.degrees(np.arccos(np.clip((np.trace(dr)-1)/2,-1,1)))
            row.update(delta=delta,degrees=deg,inliers=int(pose['inliers']),method=pose['method'],
                       consistent=bool(delta<.15 and deg<6))
        rows.append(row)
    save_json(OUT/'tracker-check.json',rows)
    print('Tracker matches',sum(r['matched'] for r in rows),'consistent with independent PnP',sum(r.get('consistent',False) for r in rows),'of',len(rows))
    print('Position difference m',np.percentile([r['delta'] for r in rows if r['matched']],[0,50,95,100]))

if __name__=='__main__':
    if not (OUT/'landmarks.npz').exists():build()
    test()
