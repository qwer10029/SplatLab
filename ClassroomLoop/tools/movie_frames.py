"""Map every frame of the source movie, then render the saved splats at the same poses."""
from scene_io import WORK,OUT,read_json,save_json,tensor
from locate import Locator
from refine import Refiner
from scipy.spatial.transform import Rotation,Slerp
import torch, gsplat, cv2, numpy as np,time

def solve(model,gray):
    keys,desc=model.sift.detectAndCompute(gray,None)
    idx,dist=model.index.knnSearch(desc,8,params=dict(checks=100))
    ids=model.idx[idx]
    second=np.where(ids!=ids[:,:1],dist,np.inf).min(axis=1)
    keep=np.where((dist[:,0]<.69*second)&(dist[:,0]<210**2))[0]
    keep=keep[np.argsort(dist[keep,0])]
    keep=keep[np.unique(ids[keep,0],return_index=True)[1]]
    model.prev=None
    return model.solve(gray,np.float32([k.pt for k in keys])[keep],model.xyz[ids[keep,0]],0)

@torch.inference_mode()
def main():
    cv2.setNumThreads(3);cv2.setRNGSeed(71)
    dest=WORK/'movie'
    for leaf in ('real','rendered'):(dest/leaf).mkdir(exist_ok=True,parents=True)
    cap=cv2.VideoCapture('/data/class.mp4')
    cap.set(cv2.CAP_PROP_ORIENTATION_AUTO,0)
    total=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps=float(cap.get(cv2.CAP_PROP_FPS))
    model=Locator(OUT)
    model.sift=cv2.SIFT_create(nfeatures=2300,contrastThreshold=.018)
    src=read_json(OUT/'source-pose.json')
    replay=read_json(OUT/'replay/poses.json')
    known={k['frame']:(m,k) for m,k in zip(replay['views'],replay['info'])}
    F=np.asarray(src['frames']);C=np.asarray(src['C']);R=np.asarray(src['R'])
    assert F[-1]==total-1 and F[0]==0
    slerp=Slerp(F,Rotation.from_matrix(R))
    key={f:j for j,f in enumerate(F)}
    ref=Refiner(OUT)
    K=np.array(replay['K']);K[:2]*=1.2
    Kt=tensor(K)
    rows=[];start=time.time()
    for f in range(total):
        ok,image=cap.read()
        assert ok
        raw=cv2.resize(image,(960,540),interpolation=cv2.INTER_AREA)
        row=dict(frame=f,train=f in key)
        if f in key:
            i=key[f]
            M=np.c_[R[i],-R[i]@C[i]]
            row.update(method='bundle')
        else:
            j=int(np.searchsorted(F,f))
            t=(f-F[j-1])/(F[j]-F[j-1])
            c=(1-t)*C[j-1]+t*C[j];r=slerp(f).as_matrix()
            if f in known:
                m,match=known[f];M=np.asarray(m)
            else:
                gray=cv2.cvtColor(cv2.resize(image,(800,450),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
                match=solve(model,gray)
                if match:M=np.asarray(match['M'])
            valid=False
            if match:
                delta=np.linalg.norm(-M[:,:3].T@M[:,3]-c)
                angle=np.degrees((Rotation.from_matrix(M[:,:3])*Rotation.from_matrix(r).inv()).magnitude())
                valid=delta<=.15 and angle<=6
                row.update(delta=float(delta),degrees=float(angle),inliers=int(match['inliers']),error=match['error'])
            if not valid:M=np.c_[r,-r@c]
            row.update(method='PnP' if valid else 'interpolated')
        view=np.eye(4);view[:3]=M
        rgb,alpha,_=gsplat.rasterization(*ref.args,tensor(view)[None],Kt[None],960,540,
                    near_plane=.12,far_plane=12.,packed=False)
        rendered=np.rint(rgb[0].clamp(0,1).cpu().numpy()[:,:,::-1]*255).astype('u1')
        row.update(psnr=float(cv2.PSNR(raw,rendered)),C=(-M[:,:3].T@M[:,3]).tolist(),M=M.tolist())
        rows.append(row)
        for tag,im in [('real',raw),('rendered',rendered)]:
            assert cv2.imwrite(str(dest/tag/f'{f:04d}.jpg'),im,[cv2.IMWRITE_JPEG_QUALITY,96])
        if f%150==0:print(f,round(time.time()-start,1))
    cap.release()
    valid=[r for r in rows if r['method']=='PnP']
    missing=[r['frame'] for r in rows if r['method']=='interpolated']
    summary=dict(total=total,keyframes=len(key),heldOut=total-len(key),passed=len(valid),interpolated=missing,
        medianPSNR=float(np.median([r['psnr'] for r in valid])),medianPositionDelta=float(np.median([r['delta'] for r in valid])),
        medianAngleDelta=float(np.median([r['degrees'] for r in valid])))
    save_json(dest/'meta.json',dict(fps=fps,K=K.tolist(),rows=rows,summary=summary))
    save_json(OUT/'sequence.json',dict(fps=fps,K=K.tolist(),rows=rows,summary=summary))
    print(summary)
if __name__=='__main__':main()
