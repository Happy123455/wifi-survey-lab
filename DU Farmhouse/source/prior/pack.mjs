import {build} from 'esbuild';
import {readFileSync as read, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const xyz = await build({entryPoints:['source/map.js'],bundle:true,write:false,minify:true,format:'iife',target:'es2022',loader:{'.csv':'text'}});
const glb=gzipSync(read('DU Farmhouse - Campus.glb'),{level:8}).toString('base64');
const license=read('source/node_modules/three/LICENSE','utf8');
writeFileSync('DU Farmhouse.html',read('source/page.html','utf8').replace('__CODE__',()=> '/*'+license+'*/\n'+xyz.outputFiles[0].text.replaceAll('</script','<\\/script')).replace('__GLB__',()=>glb));
