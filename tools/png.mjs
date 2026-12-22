import zlib from 'node:zlib';
export function decodePNG(b){let p=8,id=[],w,h,ct,bd;while(p<b.length){const n=b.readUInt32BE(p),t=b.toString('latin1',p+4,p+8),d=b.subarray(p+8,p+8+n);if(t==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);bd=d[8];ct=d[9]}else if(t==='IDAT')id.push(d);p+=n+12}
 const c={0:1,2:3,3:1,4:2,6:4}[ct],r=zlib.inflateSync(Buffer.concat(id)),s=w*c,o=new Uint8Array(s*h);
 for(let y=0,i=0;y<h;y++){const f=r[i++],q=y*s;for(let x=0;x<s;x++){const a=x>=c?o[q+x-c]:0,u=y?o[q+x-s]:0,v=x>=c&&y?o[q+x-s-c]:0;let k=0;if(f===1)k=a;else if(f===2)k=u;else if(f===3)k=(a+u)>>1;else if(f===4){const e=a+u-v,A=Math.abs(e-a),B=Math.abs(e-u),C=Math.abs(e-v);k=A<=B&&A<=C?a:B<=C?u:v}o[q+x]=r[i++]+k}}
 return{w,h,c,data:o}}
