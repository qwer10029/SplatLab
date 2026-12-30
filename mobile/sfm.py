from pathlib import Path
import pycolmap as pc
def reconstruct(root):
 db=str(root/'frames.db')
 images=str(root/'images')
 out=root/'aligned';out.mkdir(exist_ok=True)
 if (out/'0'/'images.bin').exists():return pc.Reconstruction(str(out/'0'))
 cpu=pc.Device.cpu
 if not Path(db).exists():
    s=pc.SiftExtractionOptions();s.num_threads=6;s.max_num_features=4096
    reader=pc.ImageReaderOptions();reader.default_focal_length_factor=.8
    pc.extract_features(db,images,reader_options=reader,camera_mode=pc.CameraMode.SINGLE,camera_model='PINHOLE',sift_options=s,device=cpu)
    s=pc.SiftMatchingOptions();s.num_threads=6
    if (root/'video.json').exists():
        seq=pc.SequentialMatchingOptions();seq.overlap=10;seq.quadratic_overlap=True
        pc.match_sequential(db,sift_options=s,matching_options=seq,device=cpu)
    else:pc.match_exhaustive(db,sift_options=s,device=cpu)
 opts=pc.IncrementalPipelineOptions();opts.num_threads=6;opts.min_model_size=5;opts.multiple_models=False;opts.ba_refine_focal_length=False;opts.mapper.abs_pose_min_num_inliers=16;opts.mapper.abs_pose_min_inlier_ratio=.08;opts.mapper.init_min_tri_angle=5
 if (root/'video.json').exists():opts.ba_refine_focal_length=True
 models=pc.incremental_mapping(db,images,str(out),options=opts)
 if not models:raise ValueError('无法恢复相机轨迹，请绕行拍摄有纹理的地面和家具，保持相邻图像重叠。')
 return max(models.values(),key=lambda x:x.num_reg_images())
if __name__=='__main__':print(reconstruct(Path('/data/test')).summary())
