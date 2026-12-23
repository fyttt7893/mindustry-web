#!/usr/bin/env python3
"""CDP 直连 JS 执行: cdp-eval.py '<js>' [timeout_s]"""
import sys, json, urllib.request, websocket
PORT=36133
tabs=json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/list',timeout=10))
t=[x for x in tabs if x.get('type')=='page' and 'localhost:3000' in x.get('url','')][0]
ws=websocket.create_connection(t['webSocketDebuggerUrl'],timeout=int(sys.argv[2]) if len(sys.argv)>2 else 60)
ws.send(json.dumps({'id':1,'method':'Runtime.evaluate','params':{'expression':sys.argv[1],'returnByValue':True,'awaitPromise':True}}))
r=json.loads(ws.recv())
if 'result' in r and 'result' in r['result']:
    print(json.dumps(r['result']['result'].get('value'))[:500])
else:
    print('ERR:', json.dumps(r)[:300])
