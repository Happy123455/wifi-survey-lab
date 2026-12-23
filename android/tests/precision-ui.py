"""Simulate pivot calibration and a complete out-and-back walk with phone callbacks."""
from pathlib import Path
import sys, tempfile
from playwright.sync_api import sync_playwright

assets=Path(__file__).resolve().parents[1]/'app/src/main/assets'
tmp=tempfile.TemporaryDirectory()
out=Path(sys.argv[1] if len(sys.argv)>1 else tmp.name)
out.mkdir(exist_ok=True)
with sync_playwright() as api:
    browser=api.chromium.launch()
    page=browser.new_page(viewport={'width':411,'height':830},is_mobile=True,color_scheme='dark')
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print(e,flush=True)))
    page.set_default_timeout(7500)
    page.route("https://**/*", lambda r:r.abort())
    page.add_init_script("""(()=>{
      const noop=()=>{};
      window.markers=[];
      window.Native={startSurvey:()=>__arState("running",""),surveyMode:noop,precisionMode:noop,
        baroStart:noop, baroStop:noop, arSessionId:()=>2, arStop:noop, arPreview:noop,
        arCrosshair:noop, compassStart:noop, gpsStop:noop, pinMark:(s,n,x,y,z)=>markers.push(n),
        exportFile:(name,txt)=>{window.csv=txt; return name}};
      window.walk={x:0,h:0,turn:false,epoch:0};
      window.send=()=>{
        const {x,h,turn,epoch}=walk;
        const t=(Date.now()-turn)/1000;
        const yaw=turn && t<5 ? Math.sin(t*Math.PI/2.5)*.7 : (walk.yaw||0);
        const pitch=turn && t>=5 && t<10 ? Math.sin(t*Math.PI/2.5)*.44 : 0;
        const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch);
        const r=-.023,u=.136,z=-.005;
        __baro({p:1013.25-.12*h}); __heading({h:0,level:3,acc:3});
        __arPose({tracking:"TRACKING",t:Date.now(),epoch,anchored:true,features:123,
          x:x+r*a+u*b*d+z*b*c,y:h+u*c-z*d,z:-r*b+u*a*d+z*a*c,
          ux:b*d,uy:c,uz:a*d,dx:-b*c,dy:d,dz:-a*c,fx:-b*c+b*d,fz:-a*c+a*d});
      };
    })()""")
    page.goto((assets/'points.html').as_uri())
    page.click('#go')
    page.evaluate("send(); window.timer=setInterval(send,65)")
    page.wait_for_timeout(350)
    page.screenshot(path=out/'precision.png')
    page.click('#calibrate')
    page.screenshot(path=out/'calibrate.png')
    page.evaluate("walk.turn=Date.now()")
    page.click('#cal-action')
    page.wait_for_function('!!__pts.S.precision.calibration',timeout=12000)
    print('Fit',page.evaluate('__pts.S.precision.calibration'),flush=True)
    page.evaluate("walk.turn=false")
    page.click('#big')
    page.wait_for_function('__pts.S.pts.length===1')
    page.evaluate("walk.x=10;walk.h=.20;walk.yaw=Math.PI/4")
    page.wait_for_function("document.querySelector('#station').textContent.includes('45° right')")
    page.evaluate("walk.yaw=0")
    page.wait_for_timeout(450)
    page.click('#big')
    page.wait_for_function('__pts.S.pts.length===2')
    page.screenshot(path=out/'there.png')
    assert 'P2 → P1' in page.inner_text('#again')
    page.click('#again')
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Too far')")
    assert page.evaluate('__pts.S.links.length===0 && __pts.S.precision.holds.length===2')
    page.evaluate("walk.x=.03;walk.h=.012")
    page.wait_for_timeout(350)
    page.click('#again')
    page.wait_for_function('__pts.S.links.length===1')
    assert page.evaluate('markers')==['P1','P2','P1']
    assert page.evaluate('__pts.S.pts.length')==2
    assert '3.0 cm' in page.inner_text('#pass-summary')
    assert '1.2 cm' in page.inner_text('#pass-summary')
    page.click('#compare')
    assert 'Model estimate ±' in page.inner_text('#distance')
    assert page.inner_text('#rise').endswith(' cm')
    page.screenshot(path=out/'passes.png')
    assert '1000.0 cm' in page.inner_text('#repeat-detail')
    page.click('#swap')
    assert '-20.0 cm' in page.inner_text('#repeat-detail')
    page.click('.modal [data-x]')
    page.evaluate("walk.epoch++")
    page.wait_for_timeout(500)
    assert not page.is_visible('#again')
    page.click('#big')
    assert 'Find your place' in page.inner_text('.modal')
    page.click('.modal [data-x]')
    page.click('#fin')
    page.evaluate('__pts.csv()')
    assert 'P2,P1,9.97000,-0.18800' in page.evaluate('csv')
    page.click('#back')
    page.click('#surveys .room')
    assert '3.0 cm' in page.inner_text('#pass-summary')
    page.screenshot(path=out/'review.png')
    assert not errors,errors
    print("Pivot, direction cue, wrong-mark rejection, round trip, pins, tracking outage, CSV and reload passed")
    browser.close()
