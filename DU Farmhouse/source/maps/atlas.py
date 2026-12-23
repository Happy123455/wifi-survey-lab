# Render offline ground textures with the same world frame as the survey.
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,base64
d=Path('source/maps')
with sync_playwright() as api:
 b=api.chromium.launch()
 p=b.new_page()
 sources={k:'data:image/jpeg;base64,'+base64.b64encode((d/(k+'.jpg')).read_bytes()).decode() for k in json.loads((d/'fit.json').read_text())}
 tiles=p.evaluate('''async ([fit,src])=>{
 const maps={};
 for(const id in src){const im=new Image();im.src=src[id];await im.decode();maps[id]=im}
 const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
 function tile(x,z,w,h,scale){
 canvas.width=w*scale;canvas.height=h*scale;
 c.scale(scale,scale);c.translate(-x,-z);
 function add(id,l,t,r,b,red=[]){
 c.save();const [[a,b0,u],[g,d,v]]=fit[id];c.transform(a,g,b0,d,u,v);
 c.beginPath();c.rect(l,t,r-l,b-t);c.clip();
 const im=maps[id];c.drawImage(im,0,0);
 if(red.length){
 const src=document.createElement('canvas');src.width=720;src.height=1456;
 const q=src.getContext('2d');q.drawImage(im,0,0);
 const pixels=q.getImageData(0,0,720,1456).data;
 // Sample outside the hand annotation along its narrow corridor.
 for(let i=1;i<red.length;i++){
 const [x1,y1]=red[i-1],[x2,y2]=red[i];
 for(let j=y1;j<y2;j++){
 let x=Math.round(x1+(j-y1)*(x2-x1)/(y2-y1));
 let m=720,n=0;
 for(let k=x-24;k<x+24;k++){let u=4*(j*720+k);if(pixels[u]>130&&pixels[u]>pixels[u+1]*1.65&&pixels[u]>pixels[u+2]*1.5){m=Math.min(m,k);n=Math.max(n,k)}}
 if(n>0)c.drawImage(im,n+4,j,3,1,m-3,j,n-m+7,1.3)
 }}}
 c.restore()
 }
 add(4046,0,285,720,1090);
 add(4041,20,303,720,1094,[[552,583],[579,684],[605,769],[625,843],[648,892],[647,902]]);
 add(4036,110,285,720,1095,[[424,425],[438,484],[453,530],[461,564],[481,610],[493,666],[518,748]]);
 // Keep the campus labels on the regional tile intact.
 add(4127,156,286,720,1108,[[450,523],[454,577],[466,633],[485,684],[491,728],[513,778],[536,847],[548,906],[555,941],[561,978],[583,1014]]);
 add(4217,8,292,720,1100);
 add(4203,0,292,720,1100);add(4203,0,1098,594,1240);
 add(4150,0,290,720,1100);
 add(4041,206,731,521,861);return canvas.toDataURL('image/jpeg',.93)
 }
 return [tile(-472,-381,580,586,3),tile(-100,-207,190,287,8)]
}''',[json.loads((d/'fit.json').read_text()),sources])
 (d/'textures.json').write_text(json.dumps(tiles))
 for i,t in enumerate(tiles):Path('/tmp/atlas%d.jpg'%i).write_bytes(base64.b64decode(t.split(',')[1]))
 b.close()
