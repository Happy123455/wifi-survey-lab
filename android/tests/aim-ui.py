from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
assets=Path(__file__).resolve().parents[1]/'app/src/main/assets'
with sync_playwright() as api:
 br=api.chromium.launch()
 p=br.new_page(viewport={'width':393,'height':812},is_mobile=True)
 p.set_default_timeout(6500)
 errors=[]
 p.on('pageerror',lambda e:(errors.append(str(e)),print(e)))
 p.add_init_script("""(()=>{
 const noop=()=>{};
 window.Native={startSurvey:()=>__arState("running",""),surveyMode:noop,precisionMode:noop,
 baroStart:noop,baroStop:noop,arSessionId:()=>1,arStop:noop,arPreview:noop,
 arCrosshair:noop,compassStart:noop,gpsStop:noop,dimSurvey:b=>window.dim=b};
 window.x=-.6;window.epoch=0;
 window.send=()=>__arPose({tracking:"TRACKING",t:Date.now(),epoch,anchored:true,features:100,
 x,y:1,z:0,ux:0,uy:1,uz:0,dx:0,dy:0,dz:-1,fx:0,fz:-1,hit:[-.02*x,0,-1.02]})
 })()""")
 p.goto((assets/'points.html').as_uri())
 p.check('#saver');p.click('#go')
 p.evaluate("send();window.timer=setInterval(send,65)")
 p.click('[data-how=aim]');p.check('#dual');p.click('#big')
 p.wait_for_function("document.querySelector('#big').innerText.includes('second view')")
 assert p.evaluate('__pts.S.pts.length')==0
 if len(sys.argv)>1:p.screenshot(path=Path(sys.argv[1])/'aim.png')
 p.evaluate('x=.6');p.click('#big')
 p.wait_for_function('__pts.S.pts.length===1')
 assert p.evaluate('__pts.S.obs[__pts.S.pts[0].k].sight.views')==2
 p.evaluate('epoch++');p.wait_for_timeout(500)
 p.click('#big');p.click('.cks button')
 p.wait_for_function('__pts.S.links.length===1')
 assert p.evaluate('__pts.S.pts.length')==1
 p.evaluate('window.start=Date.now; Date.now=()=>start()+50000')
 p.wait_for_function('window.dim===true');p.click('#dual')
 assert not p.evaluate('window.dim')
 assert not errors,errors
 print('Two views, re-sighting across a gap and idle dim passed')
 br.close()
