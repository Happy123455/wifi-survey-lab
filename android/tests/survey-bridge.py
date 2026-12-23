"""Exercise Android sensor callback sequences in Chromium without accessing a device."""
from pathlib import Path
from playwright.sync_api import sync_playwright

assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
with sync_playwright() as api:
    browser = api.chromium.launch()
    p = browser.new_page(viewport=dict(width=411, height=836), is_mobile=True, color_scheme='dark')
    p.route("https://**/*", lambda r: r.abort())
    errors = []
    p.on("pageerror", lambda e: (errors.append(str(e)),print(e)))
    p.set_default_timeout(5500)
    p.add_init_script("""(() => {
      const noop = () => {};
      window.Native = {
        status:()=>JSON.stringify({location:true,locationOn:true}),
        startSurvey:(ar,gps)=>{if(ar)__arState('running',''); if(gps)__gpsState('running','')},
        surveyMode:noop, gpsStop:noop, arStop:noop, arCrosshair:noop, arPreview:noop,
        baroStart:noop, baroStop:noop, arSessionId:()=>42, compassStart:noop,
        takePhoto:name=>__photo(name,true), photoData:()=>document.createElement('canvas').toDataURL(),
        saveImage:(name,data)=>data.length>1000 ? name : '', exportFile:(name,data)=>{window.lastFile=data;return name}
      };
      window.testPoint = {x:0,h:0,uy:1};
      window.send = (gpsOnly=false) => {
        const {x,h,uy} = testPoint;
        const [lat,lon]=SM.m2ll({lat0:23,lon0:72.5},x,0);
        __gps({lat,lon,t:Date.now(),age:0,sats:12,acc:4,msl:51+h,mslAcc:6});
        __baro({p:1013.25 - h*0.12});
        __heading({h:0,acc:3,level:3});
        if(!gpsOnly)__arPose({tracking:'TRACKING',x,y:h+.127,z:0,ux:0,uy,uz:0,fx:0,fz:-1,hit:[x+1,h,0]});
      };
    })()""")
    url=(assets/'points.html').as_uri()
    p.goto(url)
    p.click('#go')
    p.evaluate('__gps({lat:2,lon:3,age:9900,acc:1})')
    assert p.evaluate('__pts.S.lat0') is None
    p.evaluate('testPoint.uy=0.8; send()')
    p.click('#big')
    assert 'upright' in p.inner_text('#toast')
    p.evaluate("testPoint.uy=1; send(); window.timer=setInterval(()=>send(),100)")
    p.click('#big')
    p.evaluate("__arPose({tracking:'PAUSED'})")
    p.wait_for_function('!document.querySelector("#big").disabled')
    assert p.evaluate('__pts.S.pts.length') == 0
    p.wait_for_timeout(300)
    p.click('#big')
    p.wait_for_function('__pts.S.pts.length===1')
    p.evaluate('testPoint.x=5; testPoint.h=0.3')
    p.wait_for_timeout(300)
    p.click('#big')
    p.wait_for_function('__pts.S.pts.length===2')
    a,b=p.evaluate('__pts.view()')
    assert abs(b['level']-.3)<.01 and abs(b['msl']-51.3)<.1,(a,b)
    assert abs(b['e']-1005)<.02
    assert b['sensors']==['Camera','GPS','Pressure']
    p.click('#list .pt:first-child')
    p.once('dialog', lambda d: d.accept('150'))
    p.click('[data-do=datum]')
    assert abs(p.evaluate('__pts.view()[1].level') - 150.3)<.01
    p.click('#list .pt:first-child')
    p.click('[data-do=photo]')
    p.click('#shyes')
    assert p.evaluate('__pts.S.pts[0].photos.length')==1
    p.click('[data-how=aim]')
    p.click('#big')
    p.wait_for_function('__pts.S.pts.length===3')
    assert abs(p.evaluate('__pts.view()[2].e')-1006)<.02
    p.click('[data-how=map]')
    p.locator('#map').click(position={'x':120,'y':230})
    assert p.evaluate('__pts.view().at(-1).level') is None
    p.click('#fin')
    p.click('#exp')
    assert p.is_checked('#ex-photos')
    p.select_option('#ex-bg','none')
    p.select_option('#ex-utm','1')
    p.click('[data-do=photo]')
    p.wait_for_function('document.querySelector("#ex-msg").innerText.includes(".png")')
    p.click('[data-do=cad]')
    p.wait_for_function('document.querySelector("#ex-msg").innerText.includes(".dxf")')
    assert 'UTM zone 43N' in p.evaluate('lastFile')
    print('Hybrid sensor callbacks, rejection, benchmark, aim, map tap, photo, PNG and projected DXF passed',flush=True)
    p.goto(url)
    p.click('[data-mode=gps]')
    p.click('#go')
    p.evaluate('send(true); window.timer=setInterval(()=>send(true),1000)')
    p.click('#big')
    p.wait_for_function('__pts.S.pts.length===1',timeout=17000)
    assert p.evaluate('__pts.S.pts[0].fixes')>=12
    assert p.evaluate('__pts.S.pts[0].sensors')==['GPS','Pressure']
    assert not errors,errors
    print('GPS averaging passed')
    browser.close()
