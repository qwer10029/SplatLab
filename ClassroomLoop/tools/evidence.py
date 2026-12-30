"""Evaluate floor-plane consistency in the unmodified video views, apart from 3DGS colours."""
import cv2, numpy as np, argparse, time
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
from scene_io import WORK, CAP, read_json,save_json,camera_K

def main(folder):
    cv2.setNumThreads(2)
    begin=time.time()
    d=dict(np.load(folder/'ground.npz'))
    X,C,R=d['pts'],d['C'],d['R']
    x0,z0=-1.25,-4.95
    res=100; w,h=820,680
    # Form a local orthoprojection of each image on the fitted plane by homography.
    # It is used for evidence only, never to fill the Gaussian map.
    yy,xx=np.mgrid[:h,:w]
    x=xx/res+x0;z=yy/res+z0
    G=np.array([[1/res,0,x0],[0,0,0],[0,1/res,z0],[0,0,1]])
    K=camera_K(d,1280)
    colors=np.zeros((h*w,52,3),np.uint8)
    count=np.zeros(h*w,'i')
    prob=np.zeros((h*w,52),'u1')
    bias=np.zeros((h*w,52),'f')
    view=np.full((h*w,52),-1,'i2')
    for i,(r,c,j) in enumerate(zip(R,C,d['indices'])):
        H=K@np.c_[r,-r@c]@G
        im=cv2.imread(str(CAP/'images'/f'{j:04d}.jpg'))
        mat=cv2.warpPerspective(im,H,(w,h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        valid=cv2.warpPerspective(np.ones(im.shape[:2],'u1'),H,(w,h),flags=cv2.INTER_NEAREST|cv2.WARP_INVERSE_MAP)
        valid=cv2.erode(valid,np.ones((5,5),'u1')).astype(bool)
        row=np.flatnonzero(valid)
        col=count[row].copy()
        assert col.max()<colors.shape[1]
        colors[row,col]=mat[valid]
        with np.load(CAP/'depth'/f'{j:04d}.npz') as a:
            proj=H.copy();proj[:2]*=.625
            m=cv2.warpPerspective(a['p'],proj,(w,h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
            prob[row,col]=m[valid]
        bias[row,col]=np.hypot(x[valid]-c[0],z[valid]-c[2])
        view[row,col]=i
        count[row]+=1
    print('floor projection number of views',np.percentile(count[count>0],[0,10,50,90,100]))
    # A plane hypothesis predicts the same local appearance from separated cameras.
    # Trim views with occlusions and compare residuals across physically distinct poses.
    out=np.zeros((h*w,3),'u1')
    stats={k:np.zeros(h*w,'f') for k in ('consensus','contrast','frac','baseline','p','spread','temperature')}
    for n in np.unique(count):
        if n<2:continue
        keys=np.flatnonzero(count==n)
        col=colors[keys,:n].astype('f');I=np.median(col,axis=1)
        out[keys]=np.rint(I).astype('u1')
        diff=np.abs(col-I[:,None]).mean(-1)
        stable=diff<=12
        stats['consensus'][keys]=stable.sum(1)
        stats['frac'][keys]=stable.mean(1)
        stats['spread'][keys]=np.median(diff,axis=1)
        stats['temperature'][keys]=I[:,2]-I[:,0]
        stats['contrast'][keys]=I.mean(1)
        stats['p'][keys]=np.mean(prob[keys,:n]/255.,axis=1)
        pos=C[view[keys,:n]][:,:,[0,2]]
        lo=np.where(stable[:,:,None],pos,100.).min(axis=1)
        hi=np.where(stable[:,:,None],pos,-100.).max(axis=1)
        stats['baseline'][keys]=np.linalg.norm((hi-lo).clip(min=0),axis=1)
    stats={k:a.reshape(h,w) for k,a in stats.items()}
    # Estimate local 3D surface support directly from tracks with at least three views.
    # Remove duplicate SIFT orientations at the same location.
    cloud=(d['lens']>=3)&(d['err']<1.6)
    nodes=X[cloud]
    _,unique=np.unique(np.round(nodes/.008).astype(int),axis=0,return_index=True)
    nodes=nodes[unique]
    for key,mask in [('low',abs(nodes[:,1])<.038),('high',(nodes[:,1]>.069)&(nodes[:,1]<.40)),('tall',(nodes[:,1]>=.4))]:
        p=nodes[mask]
        u,v=np.rint((p[:,[0,2]]-[x0,z0])*res).astype(int).T
        grid=np.zeros((h,w),'f')
        ok=(u>=0)&(u<w)&(v>=0)&(v<h)
        np.add.at(grid,(v[ok],u[ok]),1.)
        # Gaussian kernel summation at sigma 6 cm.
        stats[key]=gaussian_filter(grid,6)*2*np.pi*36
    stats['count']=count.reshape(h,w)
    stats['x0']=x0;stats['z0']=z0;stats['res']=res;stats['bgr']=out.reshape(h,w,3)
    np.savez_compressed(folder/'floor-evidence.npz',**stats)
    cv2.imwrite(str(folder/'floor-median.jpg'),stats['bgr'],[cv2.IMWRITE_JPEG_QUALITY,95])
    print('floor evidence seconds',round(time.time()-begin,1))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('run')
    ap.add_argument('model')
    a=ap.parse_args()
    assert a.run.isalnum() and a.model.isalnum()
    main(WORK/a.run/a.model)
