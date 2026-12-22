// 고도(Terrarium, AWS Open Data)와 위성영상(Sentinel-2 cloudless 2016, EOX) 타일을 캐시에 내려받는다. 재실행하면 이어받는다.
// 사용: node tools/fetch_tiles.mjs <cacheDir> <base|land|spots>
import fs from 'node:fs'; import path from 'node:path';
const [,, CACHE, PHASE] = process.argv;
const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'region.json'), 'utf8'));
const lon2x=(l,z)=>(l+180)/360*2**z, lat2y=(a,z)=>{const r=a*Math.PI/180;return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*2**z};
const jobs=[];
const add=(k,z,x,y)=>jobs.push({k,z,x,y});
const R=cfg.z7;
if(PHASE==='base'){
  for(const [z] of [[7],[8]]) for(let x=R.x0*2**(z-7);x<(R.x1+1)*2**(z-7);x++)for(let y=R.y0*2**(z-7);y<(R.y1+1)*2**(z-7);y++) add('h',z,x,y);
  for(let x=R.x0*4;x<(R.x1+1)*4;x++)for(let y=R.y0*4;y<(R.y1+1)*4;y++) add('i',9,x,y);
} else if(PHASE==='land'){
  for(const [x,y] of JSON.parse(fs.readFileSync(path.join(CACHE,'land11.json'),'utf8'))){
    add('h',11,x,y); for(let a=0;a<2;a++)for(let b=0;b<2;b++) add('i',12,x*2+a,y*2+b);
  }
  for(const [x,y] of JSON.parse(fs.readFileSync(path.join(CACHE,'land10.json'),'utf8'))){ add('i',10,x,y); add('h',9,x>>1,y>>1);}
} else for(const s of cfg.spots){
  const x0=Math.round(lon2x(s.lon,13))-2,y0=Math.round(lat2y(s.lat,13))-2;
  for(let x=x0;x<x0+4;x++)for(let y=y0;y<y0+4;y++){add('i',13,x,y);add('h',13,x,y);}
}
const seen=new Set(), todo=jobs.filter(j=>{const f=`${CACHE}/${j.k}/${j.z}/${j.x}_${j.y}`;if(seen.has(f))return false;seen.add(f);j.f=f;return !fs.existsSync(f)});
for(const j of todo) fs.mkdirSync(path.dirname(j.f),{recursive:true});
const url=j=>j.k==='h'?`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${j.z}/${j.x}/${j.y}.png`
 :`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/${j.z}/${j.y}/${j.x}.jpg`;
let done=0,bytes=0,fail=[];const t0=Date.now();
async function run(list){ while(list.length){const j=list.pop();let ok=false;
  for(let t=0;t<5&&!ok;t++){try{const r=await fetch(url(j),{signal:AbortSignal.timeout(30000)});if(!r.ok)throw r.status;
    const b=Buffer.from(await r.arrayBuffer());fs.writeFileSync(j.f+'.tmp',b);fs.renameSync(j.f+'.tmp',j.f);bytes+=b.length;ok=true}catch(e){await new Promise(r=>setTimeout(r,400*2**t))}}
  if(!ok)fail.push(url(j)); if(++done%250===0)console.log(`${done}/${todo.length} ${(bytes/1e6).toFixed(0)}MB ${((Date.now()-t0)/1e3).toFixed(0)}s`);}}
const H=todo.filter(j=>j.k==='h'),I=todo.filter(j=>j.k==='i');
await Promise.all([...Array(32)].map(()=>run(H)).concat([...Array(16)].map(()=>run(I))));
console.log(`done ${todo.length} (skipped ${seen.size-todo.length}) ${(bytes/1e6).toFixed(1)}MB ${((Date.now()-t0)/1e3).toFixed(0)}s fail ${fail.length}`,fail.slice(0,5));
