"""One trained scene, one planning and control pipeline for all clients."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import json, mimetypes, threading, traceback
from direct import Roadmap
from locate import Locator
from mirror import mirror
from live import sessions

data = Path('/data')
root = data / (data/'video-current').read_text().strip()
if root.parent != data or not root.name.startswith('video-'):
    raise ValueError('无效的视频地图目录')
locator = Locator(root)
def read(name):
    return json.loads((root/name).read_text())

state = dict(read('grid.json'), stage='ready', id=root.name, K=locator.K.tolist())
if (root/'goal.json').exists():
    state['preset'] = read('goal.json')
if (root/'detour.json').exists():
    x,z = read('detour.json')['points'][-1]
    state['detour'] = [x,0,z]
frames = read('registered.json')
camera_lock, walk_lock = threading.Lock(), threading.Lock()
hosts = {'localhost:8770','127.0.0.1:8770'}
assets = {'/':Path('quick.html'), '/quick.mjs':Path('quick.mjs')}
for name in ['three.js','targets.mjs','dog.mjs','splats.mjs']:
    assets['/'+name] = Path('/site')/name
for name in ['clear.bin','room.splat']:
    assets['/'+name] = root/name

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass

    def send(self,obj,code=200):
        if isinstance(obj,Path):
            if not obj.is_file():return self.send({},404)
            mime = 'text/javascript' if obj.suffix=='.mjs' else mimetypes.guess_type(obj.name)[0] or 'application/octet-stream'
            body = obj.read_bytes()
        else:
            mime,body = 'application/json',json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; media-src 'self' blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host') not in hosts:return self.send({},403)
        path = urlsplit(self.path).path
        if path in assets:return self.send(assets[path])
        if path=='/status':return self.send(state)
        if path=='/view/':
            self.send_response(302)
            self.send_header('Location','/?demo=1&free=1')
            self.end_headers()
            return
        if self.headers.get('X-GS')=='1':
            if path=='/observer':return self.send(dict(id=root.name,views=locator.views.tolist()))
            i = path.removeprefix('/observer/')
            if path.startswith('/observer/') and i.isdecimal() and len(i)<=5 and int(i)<len(frames):
                return self.send(root/'images'/Path(frames[int(i)]).name)
        self.send({},404)

    def do_POST(self):
        host = self.headers.get('Host')
        if host not in hosts or self.headers.get('Origin','http://'+host)!='http://'+host or self.headers.get('X-GS')!='1':
            return self.send({},403)
        try:
            size = int(self.headers.get('Content-Length',0))
            if not 0<size<=1400000:return self.send({},413)
            req = json.loads(self.rfile.read(size))
            if not isinstance(req,dict) or req.get('id')!=root.name:
                return self.send({'error':'地图已切换，请刷新页面'},409)
            if self.path in ('/share','/mirror','/control'):
                with camera_lock:reply,code=mirror.exchange(self.path,req,state,locator)
                return self.send(reply,code)
            if self.path=='/direct':
                planner = Roadmap(root)
                try:plan=planner.plan(req['start'],req['target'],bool(req.get('exact')))
                except ValueError as e:return self.send({'error':str(e),'gap':getattr(planner,'gap',None)},422)
                return self.send(plan)
            if self.path=='/tick':
                with walk_lock:packet=sessions.tick(root,req)
                return self.send(packet)
            self.send({},404)
        except (ValueError,KeyError,TypeError) as e:self.send({'error':str(e)},400)
        except ConnectionError:pass
        except Exception:
            traceback.print_exc()
            self.send({'error':'导航服务出错，请查看容器日志'},500)

if __name__=='__main__':
    ThreadingHTTPServer(('0.0.0.0',8770),Handler).serve_forever()
