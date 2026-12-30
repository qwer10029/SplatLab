"""Export the floor-aligned sparse model, preserving COLMAP point and track IDs."""
import struct
import numpy as np
from scipy.spatial.transform import Rotation
import pycolmap as pc
from scene_io import WORK, OUT, read_json, camera_K

def main():
    cfg=read_json(OUT/'training.json')
    root=WORK/cfg['run']/cfg['model']
    d=dict(np.load(root/(cfg['geometry']+'.npz')))
    src=root/'0'
    dest=OUT/'aligned'/'0'
    K=camera_K(d,800)
    count,cid,model,w,h,*params=struct.unpack('<QiiQQdddd',(src/'cameras.bin').read_bytes())
    assert (count,model,w,h)==(1,1,1280,720) and np.allclose(params,[d['K'][0,0],d['K'][1,1],640,360])
    cameras=struct.pack('<QiiQQdddd',count,cid,model,800,450,K[0,0],K[1,1],K[0,2],K[1,2])
    # The order used by align.read_scene is the order on disk, independent of point ID.
    data=bytearray((src/'points3D.bin').read_bytes());offset=8
    assert struct.unpack_from('<Q',data)[0]==len(d['pts'])
    for p,rgb,err,n in zip(d['pts'],d['rgb'],d['err'],d['lens']):
        assert struct.unpack_from('<Q',data,offset+43)[0]==n
        assert np.array_equal(struct.unpack_from('<BBB',data,offset+32),rgb)
        struct.pack_into('<ddd',data,offset+8,*p)
        struct.pack_into('<d',data,offset+35,err*.625)
        offset+=51+8*int(n)
    assert offset==len(data)
    ids={f'{k:04d}.jpg':j for j,k in enumerate(d['indices'])}
    images=bytearray((src/'images.bin').read_bytes());offset=8
    assert struct.unpack_from('<Q',images)[0]==len(ids)
    for _ in ids:
        end=images.index(0,offset+64)
        name=images[offset+64:end].decode()
        j=ids[name]
        R,C=d['R'][j],d['C'][j]
        q=Rotation.from_matrix(R).as_quat()[[3,0,1,2]]
        struct.pack_into('<7d',images,offset+4,*q,*(-R@C))
        offset=end+1
        n=struct.unpack_from('<Q',images,offset)[0];offset+=8
        obs=np.frombuffer(images,dtype=[('xy','<2f8'),('id','<i8')],offset=offset,count=n)
        obs['xy']*=.625;offset+=24*n
    assert offset==len(images)
    dest.mkdir(parents=True,exist_ok=True)
    for filename,blob in [('cameras.bin',cameras),('images.bin',images),('points3D.bin',data)]:
        (dest/filename).write_bytes(blob)
    rec=pc.Reconstruction(str(dest))
    assert rec.num_reg_images()==len(ids) and len(rec.points3D)==len(d['pts'])
    assert np.allclose(rec.cameras[cid].calibration_matrix(),K)
    for im in rec.images.values():
        j=ids[im.name]
        assert np.allclose(im.projection_center(),d['C'][j])
        assert np.allclose(im.cam_from_world.matrix()[:,:3],d['R'][j])
    errors=[]
    for im in rec.images.values():
        P=im.cam_from_world.matrix()
        obs=[p for p in im.points2D if p.has_point3D()]
        X=np.asarray([rec.points3D[k.point3D_id].xyz for k in obs])
        uv=np.asarray([k.xy for k in obs])
        p=(X@P[:,:3].T+P[:,3])@K.T
        errors.extend(np.linalg.norm(p[:,:2]/p[:,2:3]-uv,axis=1))
    assert len(errors)==len(d['pt_id']) and np.mean(errors)<1.0
    print('Read back',rec.num_reg_images(),'cameras,',len(rec.points3D),'points,',len(errors),'observations, mean residual (800px)',np.mean(errors))
if __name__=='__main__':main()
