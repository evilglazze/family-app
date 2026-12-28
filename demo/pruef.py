# Kleiner Server mit denselben Kopfzeilen wie web.config
import http.server,threading,re,os
HIER=os.path.dirname(os.path.abspath(__file__))
CSP=re.search(r'name="Content-Security-Policy" value="([^"]+)',open(os.path.join(HIER,'seite','web.config')).read())[1]
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.woff2':'font/woff2','.wasm':'application/wasm'}
    def __init__(s,*a):super().__init__(*a,directory=os.path.join(HIER,'bau'))
    def translate_path(s,p): return super().translate_path(re.sub('^/unter/pfad','',p))
    def end_headers(s):
        s.send_header('Content-Security-Policy',CSP);s.send_header('X-Content-Type-Options','nosniff');super().end_headers()
    def log_message(s,*a):pass
def an(port=18200):
    http.server.ThreadingHTTPServer.handle_error=lambda *a:None;s=http.server.ThreadingHTTPServer(('127.0.0.1',port),H);threading.Thread(target=s.serve_forever,daemon=True).start();return f'http://127.0.0.1:{port}/unter/pfad/'
def horche(g,tag=''):
    g.on('console',lambda m:m.type in('error','warning') and print(tag,'K',m.type,m.text[:300],m.location.get('url','')[-60:]));g.on('pageerror',lambda e:print(tag,'E',str(e)[:400]))
