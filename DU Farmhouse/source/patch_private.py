from pathlib import Path
p=Path('source')
s=(p/'prior/map.js').read_text()
s="import {layers, campus, house} from './layers.js';\n"+s.replace('stats,bias,origin,campus','stats,bias,origin')
s=s.replace('let fall=false',"""const layer=layers(()=>{dirty=true});
let fall=false""")
s=s.replace('if(!planar())v.y=(F.heights[p.time?D(p)?.id:p.id]??63)-62;',"""if(!planar()){v.y=layer.lift((F.heights[p.time?D(p)?.id:p.id]??63)-62);layer.transform(v)}""")
s=s.replace('const groundPoint=([x,y],h=0)=>projection(new T.Vector3(x,h,-y));',"""const groundPoint=([x,y],h=0)=>{const v=new T.Vector3(x,h,-y);if(!planar()){v.y=layer.lift(h);layer.transform(v)}return projection(v)};""")
s=s.replace("*(view==='relief'?15:1)","").replace("height=view==='relief'?15:1","height=1")
i=s.index('function terrainLayers()');j=s.index('function setPanel()',i)
s=s[:i]+"""function terrainLayers(){layer.visibility(view)}
"""+s[j:]
s=s.replace("function setPanel(){","""function setPanel(){
 $('surfaceControls').hidden=planar();
 $(special()?'terrainPanel':'comparison').prepend($('surfaceControls'));""")
s=s.replace("Terrain · 15× height","Terrain relief").replace("Height exaggerated 15×","Adjustable height").replace('3D relief ×15','3D relief')
s=s.replace('if(!farm){\n  const used=[];', 'if(flat){\n  const used=[];')
s=s.replace("F.building.forEach((id,i)=>i?ctx.lineTo(...station(id)):ctx.moveTo(...station(id)))", "house.forEach((v,i)=>i?ctx.lineTo(...groundPoint(v)):ctx.moveTo(...groundPoint(v)))").replace("chain(F.building,'#562e24',1.7);","ctx.strokeStyle='#562e24';ctx.stroke();")
s=s.replace("scene.add(model);terrainLayers();","scene.add(model);layer.connect(scene,web,model);terrainLayers();")
s=s.replace("const target=new T.Vector3(x,fall?0:label==='PGVCL'?4:2,-y);","const target=new T.Vector3(x,fall?0:layer.lift((F.heights[ids[0]]||63)-62)+(label==='PGVCL'?4:2),-y);if(!fall)layer.transform(target);")
s=s.replace("(F.heights[id]-62)*15","F.heights[id]-62")
s="import {aerial} from './aerial.js';\nlet photos;\n"+s
s=s.replace('function frame(id,focus=false){','function frame(id,focus=false){\n photos?.reset();')
s=s.replace(" scale=len(e,o);"," if(photos?.hidden()){targets=[];return}\n scale=len(e,o);")
s=s.replace("  $('loading').hidden=true;","  photos=aerial({scene,web,cam,controls,layer,canvas,frame,view:()=>view,invalidate:()=>dirty=true});\n  $('loading').hidden=true;")
(p/'map.js').write_text(s)
s=(p/'prior/page.html').read_text().replace('#north','#compass').replace('id="north"', 'id="compass"').replace('</style>',(p/'controls.css').read_text()+'</style>').replace('<aside id="comparison">','<aside id="comparison"><div id="surfaceControls">'+(p/'controls.html').read_text()+'</div>').replace('3D relief ×15','3D relief').replace('The house uses BD, BD0, BD1 and BD3.', 'The square house is centred on BD, BD0, BD1 and BD3.').replace('The campus model is a visual backdrop','The campus is visually aligned using the house and FW10–FW13 fence')
(p/'page.html').write_text(s)
