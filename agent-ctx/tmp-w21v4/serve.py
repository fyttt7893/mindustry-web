import http.server, socketserver, os, sys
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()
    def log_message(self, *a): pass
os.chdir('/tmp/mods-test')
port = int(sys.argv[1]) if len(sys.argv) > 1 else 3009
with socketserver.ThreadingTCPServer(('127.0.0.1', port), H) as httpd:
    print(f'serving /tmp/mods-test on :{port}', flush=True)
    httpd.serve_forever()
