"""Probe live tracking locally in memory without changing the active map or sending frames."""
import sys,time,json,base64,urllib.request
from pathlib import Path
import cv2,numpy as np
sys.path.insert(0,'/lab/src')
from tracking import Tracker

def current():
    with urllib.request.urlopen('http://127.0.0.1:8790/live',timeout=5) as response:
        packet=json.load(response)
    assert 'jpg' in packet
    lag=time.time()-packet['stamp']
    if lag>1.2:print('last image, offline diagnostic only, age s',round(lag,1))
    return cv2.imdecode(np.frombuffer(base64.b64decode(packet['jpg']),'u1'),1),packet['stamp']

if __name__=='__main__':
    tracker=Tracker(Path('/data/video-204032-loop'),live=True)
    for i in range(int(sys.argv[1]) if len(sys.argv)>1 else 8):
        im,stamp=current()
        start=time.perf_counter()
        if 'global' in sys.argv: tracker.prev=None
        pose=tracker.match(im)
        if pose:
            live=tracker.overlay(pose,im.shape[:2]);pose=live['pose']
            p=np.asarray(pose['M'])
            c=np.asarray(pose['C'])
            aim=c-p[2,:3]*c[1]/p[2,1]
            print(i,round((time.perf_counter()-start)*1000),pose['method'],pose['inliers'],pose['error'],round(pose['focal']),pose.get('turn'),c.round(3),aim.round(3),round(pose['support'],3))
        else:print(i,'no match',round((time.perf_counter()-start)*1000))
        if time.time()-stamp>4:break
        time.sleep(.1)
