// 구름을 메울 Landsat WELD z12 타일을 1998·1999·2000 세 해 모두 받는다(결측 줄무늬를 서로 메우기 위해). 사용: node tools/fetch_weld_years.mjs <cache> <제한 초>. 다시 실행하면 이어받는다.
import fs from 'node:fs';import path from 'node:path';const[,,C,lim]=process.argv;const G='https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/';
const t=new Set(JSON.parse(fs.readFileSync(C+'/weld_need.json')).filter(a=>a[1]===12).map(a=>a[2]+'_'+a[3])),J=[];
for(const k of t)for(const q of[1999,2000,1998]){const f=`${C}/w${q}/12/${k}`;if(!fs.existsSync(f)){const[x,y]=k.split('_');J.push([f,`${G}${q}-12-01/GoogleMapsCompatible_Level12/12/${y}/${x}.jpg`,q])}}
fs.mkdirSync(C+'/w1998/12',{recursive:true});J.reverse();const N=J.length;let ok=0,bad=0,miss=0,t0=Date.now();
await Promise.all([...Array(24)].map(async()=>{while(J.length&&Date.now()-t0<lim*1e3){const[f,u]=J.pop();for(let i=0;i<3;i++)try{const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(r.status===404||r.status===400){fs.writeFileSync(f,'');miss++;break}if(!r.ok)throw 1;fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));ok++;break}catch{if(i==2)bad++}}}));
console.log('total',N,'ok',ok,'miss',miss,'bad',bad,'left',J.length,((Date.now()-t0)/1e3|0)+'s');
