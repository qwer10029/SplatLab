"""Run incremental SfM and audit every transition, including the recording boundary."""
import argparse,json,time,os
from pathlib import Path
import numpy as np
import pycolmap as pc

def audit(rec,dest):
    cap=Path('/work/capture')
    meta=json.loads((cap/'frames.json').read_text())
    names=sorted([im for im in rec.images.values() if im.registered],key=lambda i:i.name)
    ij=[int(im.name.split('.')[0]) for im in names]
    frames=np.array([meta['frames'][i] for i in ij])
    cams=np.array([im.projection_center() for im in names])
    rots=np.array([im.cam_from_world.matrix()[:,:3] for im in names])
    clouds=[{kp.point3D_id for kp in im.points2D if kp.has_point3D()} for im in names]
    common=np.array([len(clouds[i]&clouds[i-1]) for i in range(len(clouds))])
    dist=np.linalg.norm(cams-np.roll(cams,1,axis=0),axis=1)
    dt=np.diff(frames)/meta['fps']
    ang=np.rad2deg(np.arccos(np.clip((np.einsum('ijk,ijk->i',rots,np.roll(rots,1,axis=0))-1)/2,-1,1)))
    vel=dist[1:]/dt
    ratio=vel/np.median(vel)
    q=lambda x:np.round(np.percentile(x,[0,5,50,95,100]),4).tolist()
    print('registered',len(names),'missing',sorted(set(range(len(meta['frames'])))-set(ij)))
    print('K',rec.cameras[names[0].camera_id].calibration_matrix())
    print('3D points',len(rec.points3D),'px error',rec.compute_mean_reprojection_error())
    print('shared-adj',q(common[1:]),'rotation',q(ang[1:]),'speed relative to median',q(ratio))
    print('end-start common',common[0],'length relative to median step',round(dist[0]/np.median(dist[1:]),3),'rotation',ang[0])
    print('largest jumps',[(int(frames[k]),int(frames[k+1]),round(ratio[k],2),int(common[k+1])) for k in np.argsort(-ratio)[:8]])
    print('weakest links',[(int(frames[k-1]),int(frames[k]),int(common[k])) for k in np.argsort(common[1:])[:8]+1])
    np.savez(dest/'audit.npz',centers=cams,rot=rots,frames=frames,indices=ij,angle=ang,distance=dist,common=common)
    stats={'count':len(ij),'missing':sorted(set(range(len(meta['frames'])))-set(ij)),
           'points':len(rec.points3D),'error':rec.compute_mean_reprojection_error(),
           'K':rec.cameras[names[0].camera_id].calibration_matrix().tolist(),
           'shared':common.tolist(),'angle_deg':ang.tolist(),'speed_relative':ratio.tolist(),
           'end_over_median':float(dist[0]/np.median(dist[1:]))}
    (dest/'audit.json').write_text(json.dumps(stats))

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('run')
    ap.add_argument('model')
    ap.add_argument('--free',action='store_true',help='refine focal lengths')
    ap.add_argument('--init',type=int,nargs=2)
    ap.add_argument('--twoview',action='store_true')
    ap.add_argument('--mininliers',type=int,default=28)
    ap.add_argument('--audit',action='store_true')
    args=ap.parse_args()
    assert args.run.isalnum() and args.model.isalnum()
    root=Path('/work')/args.run
    dest=root/args.model
    if args.audit:
        return audit(pc.Reconstruction(str(dest/'0')),dest)
    assert (root/'pairs.json').is_file()
    dest.mkdir(exist_ok=False)
    (dest/'config.json').write_text(json.dumps(vars(args)))
    pc.logging.minloglevel=pc.logging.WARNING
    opt=pc.IncrementalPipelineOptions()
    opt.num_threads=7
    opt.multiple_models=False
    opt.min_model_size=12
    opt.min_num_matches=22
    opt.ba_refine_focal_length=args.free
    opt.ba_refine_extra_params=False
    opt.mapper.abs_pose_min_num_inliers=args.mininliers
    opt.mapper.abs_pose_min_inlier_ratio=.17
    opt.mapper.abs_pose_max_error=6
    opt.mapper.init_min_tri_angle=6
    opt.mapper.init_min_num_inliers=65
    opt.mapper.filter_max_reproj_error=3.2
    opt.mapper.max_reg_trials=4
    opt.ba_global_images_ratio=1.23
    opt.ba_global_points_ratio=1.23
    opt.ba_global_max_num_iterations=36
    opt.ba_global_max_refinements=3
    opt.ba_local_max_num_iterations=18
    opt.ba_local_function_tolerance=1e-5
    opt.ba_global_function_tolerance=1e-6
    opt.triangulation.ignore_two_view_tracks=not args.twoview
    if args.init:
        import sqlite3
        with sqlite3.connect(root/'matches.db') as c:
            ids={int(name[:-4]):k for k,name in c.execute('select image_id,name from images')}
        opt.init_image_id1,opt.init_image_id2=[ids[i] for i in args.init]
    start=time.time()
    print('mapping',vars(args))
    outfd=os.dup(1)
    try:
        with (dest/'ceres.log').open('w') as log:
            os.dup2(log.fileno(),1)
            models=pc.incremental_mapping(str(root/'matches.db'),'/work/capture/images',str(dest),options=opt)
    finally:
        os.dup2(outfd,1)
        os.close(outfd)
    if not models:raise RuntimeError('no model')
    rec=max(models.values(),key=lambda it:it.num_reg_images())
    print('mapping seconds',time.time()-start)
    audit(rec,dest)

if __name__=='__main__':main()
