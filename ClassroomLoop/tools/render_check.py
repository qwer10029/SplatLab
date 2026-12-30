"""Evaluate the exported, quantized 3DGS at PnP poses from unused source frames."""
import argparse, time, cv2, gsplat, torch, numpy as np
from scene_io import WORK, read_json, save_json, tensor as t
from refine import Refiner

@torch.no_grad()
def main(folder,variant):
    cv2.setNumThreads(2)
    spec=read_json(folder/'train.json')
    src=WORK/spec['run']/spec['model']/'replay'
    replay=read_json(src/'poses.json')
    ref=Refiner(folder)
    labels=np.fromfile(folder/('semantic-'+variant+'.bin'),'u1')
    assert len(labels)==len(ref.args[0])
    ref.obstacle=((t(labels)==2)&(ref.args[3]>=.25)).float()[:,None]
    K=np.array(replay['K'])
    Kr=K.copy();Kr[:2]*=1.2
    Kd=K.copy();Kd[:2]*=.4
    Kr=t(Kr)
    rows=[];rendered=folder/'rendered'
    rendered.mkdir(exist_ok=True)
    start=time.time()
    with (folder/'depth.bin').open('wb') as out:
        for i,(M,m) in enumerate(zip(replay['views'],replay['info'])):
            view=np.eye(4);view[:3]=M
            rgb,alpha,_=gsplat.rasterization(*ref.args,t(view)[None],Kr[None],960,540,
                     near_plane=.12,far_plane=12.,packed=False)
            jpg=np.rint(rgb[0].clamp(0,1).cpu().numpy()[:,:,::-1]*255).astype('u1')
            actual=cv2.imread(str(src/f'{i:04d}.jpg'))
            psnr=float(cv2.PSNR(jpg,actual))
            alpha95=float((alpha>.95).float().mean())
            l1=cv2.absdiff(actual,jpg).mean()/255.
            rows.append(dict(frame=m['frame'],psnr=psnr,alpha95=alpha95,l1=l1))
            assert cv2.imwrite(str(rendered/f'{i:04d}.jpg'),jpg,[cv2.IMWRITE_JPEG_QUALITY,95])
            out.write(ref.depth(view,Kd))
    assert (folder/'depth.bin').stat().st_size==len(rows)*320*180
    save_json(folder/'eval.json',rows)
    print('separate source frames',len(rows),'seconds',round(time.time()-start,2))
    for name in ['psnr','l1','alpha95']:
        print(name,'min/10/median/90/max',np.percentile([r[name] for r in rows],[0,10,50,90,100]).round(5))
    print('PSNR by side',*[round(np.median([r['psnr'] for r in rows if a<=r['frame']<b]),2)
                             for a,b in [(0,126),(126,316),(316,435),(435,662)]])

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('train')
    p.add_argument('--variant',default='strict')
    args=p.parse_args()
    assert args.train.isalnum() and args.variant.isalnum()
    main(WORK/args.train,args.variant)
