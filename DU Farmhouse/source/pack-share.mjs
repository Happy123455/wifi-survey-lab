import {build} from 'esbuild';
import {readFileSync as read, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const bundle=await build({entryPoints:['source/share.js'],bundle:true,metafile:true,write:false,minify:true,format:'iife',target:'es2022',loader:{'.csv':'text'}});
for(const file of Object.keys(bundle.metafile.inputs)){
 if(!file.startsWith('source/node_modules/three/')&&!['source/share.js','source/aerial.js','source/maps/textures.json','source/layers.js','source/terrain.json','source/registration.json','results/Reference levels.csv'].includes(file))throw Error(file)
}
const glb=read('DU Farmhouse - Campus.glb'), gltf=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const pts=JSON.parse(read('source/terrain.json')).pts;
const stations=gltf.nodes.filter(n=>n.extras?.DGPS_Z_m!=null);
if(stations.length!==65||/phone|android|P[0-9]{2} \//i.test(JSON.stringify(gltf)))throw Error('Unexpected data');
for(const n of stations){
 const [x,y,z]=pts[n.name.replace(/^DGPS \| /,'')];
 if(n.extras.E_m!==683900+x||n.extras.N_m!==2481600+y||n.extras.DGPS_Z_m!==z)throw Error(n.name)
}
const license=read('source/node_modules/three/LICENSE','utf8');
const html=read('source/share.html','utf8')
 .replace('__CSS__',()=>read('source/controls.css','utf8'))
 .replace('__CONTROLS__',()=>read('source/controls.html','utf8').replace('</details>','<button id="saveFit" style="max-width:none;margin-top:8px">Save aligned HTML copy</button></details>'))
 .replace('__CODE__',()=> '/*'+license+'*/\n'+bundle.outputFiles[0].text.replaceAll('</script','<\\/script'))
 .replace('__GLB__',()=>gzipSync(glb,{level:8}).toString('base64'));
writeFileSync('Share/DU-Farmhouse-DGPS.html',html);
