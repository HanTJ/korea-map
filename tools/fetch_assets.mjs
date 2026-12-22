// Poly Haven(CC0) 모델·텍스처 내려받기. 사용: node tools/fetch_assets.mjs <dir>
import fs from 'node:fs'; import path from 'node:path';
const D=process.argv[2]; const UA={headers:{'User-Agent':'terrain-build/1.0'}};
const models=['shrub_03','grass_medium_02','fern_02','boulder_01','island_tree_02','fir_sapling_medium','tree_small_02'];
const tex=['forest_ground_04','forest_leaves_03','leafy_grass','sparse_grass','aerial_grass_rock','rock_face_03','cliff_side','rock_face','rocks_ground_01','coast_sand_01','brown_mud_leaves_01','grass_path_2','coast_land_rocks_01','aerial_rocks_02'];
const get=async(u,f)=>{if(fs.existsSync(f))return;fs.mkdirSync(path.dirname(f),{recursive:true});for(let t=0;t<4;t++)try{const r=await fetch(u,UA);if(!r.ok)throw r.status;fs.writeFileSync(f+'.tmp',Buffer.from(await r.arrayBuffer()));fs.renameSync(f+'.tmp',f);console.log('ok',path.basename(f));return}catch(e){await new Promise(r=>setTimeout(r,800))}console.log('FAIL',u)};
await Promise.all(tex.map(async t=>{const j=await(await fetch('https://api.polyhaven.com/files/'+t,UA)).json();
  await get(j.Diffuse['1k'].jpg.url,`${D}/tex/${t}_diff.jpg`); if(j.nor_gl)await get(j.nor_gl['1k'].jpg.url,`${D}/tex/${t}_nor.jpg`);}));
for(const m of models){const j=await(await fetch('https://api.polyhaven.com/files/'+m,UA)).json();const g=j.gltf['1k'].gltf;
  await Promise.all([get(g.url,`${D}/models/${m}/${m}.gltf`),...Object.entries(g.include).filter(([k])=>!/_arm_/.test(k)).map(([k,v])=>get(v.url,`${D}/models/${m}/${k}`)),
  ...Object.entries(j).filter(([k])=>/alpha/i.test(k)).map(([k,v])=>get((v['1k'].png||v['1k'].jpg).url,`${D}/models/${m}/${m}_${k}.png`))]);}
const p=await(await fetch('https://api.polyhaven.com/files/pine_sapling_medium',UA)).json();
for(const [k,v] of Object.entries(p))if(/twig|bark/i.test(k)&&/diff|alpha|nor_gl/i.test(k))await get((v['1k'].png||v['1k'].jpg).url,`${D}/models/pine/${k}.png`);
console.log('assets done');
