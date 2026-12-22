// z8 고도에서 한반도 육지를 포함하는 z11/z10 타일 목록 생성. 사용: node tools/land_mask.mjs <cacheDir>
import fs from 'node:fs';import {decodePNG} from './png.mjs';
const C=process.argv[2],cfg=JSON.parse(fs.readFileSync(new URL('./region.json',import.meta.url)));
const N=2**8*256,poly=cfg.korea.map(([o,a])=>{const r=a*Math.PI/180;return[(o+180)/360*N,(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*N]});
const inside=(x,y)=>{let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const[a,b]=poly[i],[d,e]=poly[j];if((b>y)!==(e>y)&&x<(d-a)*(y-b)/(e-b)+a)c=!c}return c};
const s11=new Set(),s10=new Set();let km=0;
for(const f of fs.readdirSync(C+'/h/8')){const[tx,ty]=f.split('_').map(Number);if(!inside(tx*256+128,ty*256+128)&&![0,1,2,3,4].some(i=>[0,1,2,3,4].some(j=>inside(tx*256+i*64,ty*256+j*64))))continue;
 const{data,c}=decodePNG(fs.readFileSync(`${C}/h/8/${f}`));
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){const q=(y*256+x)*c,h=data[q]*256+data[q+1]+data[q+2]/256-32768;if(h<=0)continue;const X=tx*256+x,Y=ty*256+y;if(!inside(X,Y))continue;s11.add((X>>5)+','+(Y>>5));km++}}
for(const s of cfg.spots){const n=2**11,r=s.lat*Math.PI/180;s11.add(Math.floor((s.lon+180)/360*n)+','+Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n))}
for(const k of s11){const[x,y]=k.split(',').map(Number);s10.add((x>>1)+','+(y>>1))}
const out=s=>[...s].map(k=>k.split(',').map(Number));
fs.writeFileSync(C+'/land11.json',JSON.stringify(out(s11)));fs.writeFileSync(C+'/land10.json',JSON.stringify(out(s10)));
const cnt=k=>new Set([...s11].map(q=>q.split(',').map(v=>v>>k).join())).size;
console.log('land px',km,'z11',s11.size,'z10',s10.size,'z9',cnt(2),'z8',cnt(3),'z7',cnt(4));
