// 로컬 확인용 정적 서버: node tools/serve.mjs [port] — 같은 와이파이의 휴대폰에서 보려면 HOST=0.0.0.0
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const D=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),P=+process.argv[2]||8790,H=process.env.HOST||'127.0.0.1';
const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp'};
http.createServer((q,s)=>{let u;try{u=decodeURIComponent(q.url.split('?')[0])}catch{s.writeHead(400);return s.end()}const f=path.normalize(path.join(D,u==='/'?'index.html':u));if(!f.startsWith(D+path.sep)||/[\\/]\./.test(f.slice(D.length))){s.writeHead(403);return s.end()}
fs.readFile(f,(e,b)=>{if(e){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-cache'});s.end(b)})}).listen(P,H,()=>console.log(`http://${H}:${P}`));
