from playwright.sync_api import sync_playwright
from pathlib import Path
import csv
from PIL import Image
def shot(name):
 p.wait_for_timeout(440)
 path='/tmp/farm_'+name+'.png'
 p.screenshot(path=path)
 im=Image.open(path);im.thumbnail((1130,830));im.save(path)
def slide(name,value):
 p.locator('#'+name).evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input"))}',value)
def load():
 p.goto(Path('Share/DU-Farmhouse-DGPS.html').resolve().as_uri())
 p.wait_for_selector('#status',state='hidden',timeout=20000)
def watch(p):
 p.on('pageerror',lambda e:(errs.append(str(e)),print(e)))
 p.on('console',lambda m:print(m.text[:220]) if m.type in ('error','warning') else None)
 p.on('request',lambda r:errs.append(r.url[:50]) if r.url.startswith(('http:','https:')) else None)
 p.context.set_offline(True)
with sync_playwright() as api:
 errs=[]
 br=api.chromium.launch(args=['--enable-unsafe-swiftshader'])
 p=br.new_page(viewport=dict(width=1410,height=890));watch(p);load()
 assert p.is_enabled('#site')
 shot('public');p.click('#over');shot('over')
 p.click('#site');slide('ratio',30);shot('max')
 p.click('#registration summary');slide('east',11.7);slide('north',-5);slide('turn',7.5)
 p.select_option('#lineStep','5')
 with p.expect_download() as dl:p.click('#saveFit')
 from tempfile import TemporaryDirectory
 with TemporaryDirectory() as folder:
  aligned=Path(folder)/'adjusted.html';dl.value.save_as(aligned)
  p.goto(aligned.as_uri());p.wait_for_selector('#status',state='hidden')
  assert p.input_value('#turn')=='7.5' and p.input_value('#north')=='-5' and p.input_value('#lineStep')=='5' and p.is_enabled('#site')
 load()
 assert p.input_value('#east')=='11.7' and p.input_value('#turn')=='7.5' and p.input_value('#ratio')=='30'
 p.click('#registration summary');p.click('#restoreFit');p.click('#trueScale');p.click('#registration summary')
 assert p.input_value('#turn')=='0' and p.input_value('#ratio')=='1'
 p.click('#plan');shot('publicplan')
 rows=list(csv.DictReader(open('results/Reference levels.csv')))
 assert len(rows)==p.locator('#station option').count()==65
 for r in rows:
  p.select_option('#station',r['station'])
  txt=p.locator('#spot').inner_text()
  for key in ['east_m','north_m','DGPS_Z_m']:assert '%.3f'%float(r[key]) in txt
 p.select_option('#station','FW6');p.click('#distance summary')
 assert '+1.151 m' in p.inner_text('#measure')
 with p.expect_download() as dl:p.click('#csv')
 assert dl.value.path().read_text()==Path('results/Reference levels.csv').read_text()
 p.close()
 p=br.new_page(viewport=dict(width=393,height=852),is_mobile=True,device_scale_factor=2,has_touch=True)
 watch(p);load();shot('publicmobile')
 assert p.is_enabled('#campus')
 for i in [0,1,3,5]:
  p.locator('#dest button').nth(i).tap();shot('publicf'+str(i))
 p.tap('#campus');shot('publiccampus')
 p.tap('#plan');p.touchscreen.tap(206,232);shot('publicmplan')
 p.set_viewport_size(dict(width=852,height=393));p.tap('#over');shot('landscape')
 p.close();br.close()
 br=api.chromium.launch(args=['--disable-webgl']);p=br.new_page();watch(p);load()
 assert p.is_disabled('#site') and p.is_enabled('#plan');br.close()
 assert not errs,errs
 print("Offline / 65 stations / coordinates / downloads / 3D / alignment / mobile / fallback passed.")
