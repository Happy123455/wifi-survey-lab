from playwright.sync_api import sync_playwright
from pathlib import Path
from PIL import Image
import csv
def shot(name):
 p.wait_for_timeout(400)
 p.screenshot(path='/tmp/farm_'+name+'.png')
 im=Image.open('/tmp/farm_'+name+'.png');im.thumbnail((1160,830));im.save('/tmp/farm_'+name+'.png')
with sync_playwright() as api:
 br=api.chromium.launch(args=['--enable-unsafe-swiftshader'])
 p=br.new_page(viewport=dict(width=1410,height=880));errs=[]
 p.on('pageerror', lambda e:(errs.append(str(e)),print(e)))
 p.on('console',lambda m:print(m.text[:160]) if m.type in ('error','warning') else None)
 p.goto(Path('DU Farmhouse.html').resolve().as_uri());p.wait_for_selector('#loading',state='hidden',timeout=18000)
 print('3D ready',p.is_enabled('#campus'),flush=True)
 shot('landing')
 p.click('#terrain');shot('levels')
 p.click('#relief');shot('relief')
 p.click('#farm');shot('farm')
 for i in [0,1,4,5]:
  p.locator('#tour button').nth(i).click();shot('feature'+str(i))
 p.click('#campus');shot('campus')
 p.click('#plan');p.click('#aligned');shot('plan')
 p.click('#method');assert p.locator('#short tr').count()==5
 p.locator('#short button').nth(1).click();shot('short')
 p.click('#other');p.click('#plan');shot('other')
 p.click('#points');p.click('#ex');p.click('#raw');p.set_viewport_size(dict(width=393,height=850));p.click('#site')
 shot('mobile')
 p.set_viewport_size(dict(width=1360,height=800));p.click('#plan')
 with p.expect_download() as dl:p.click('#download')
 assert dl.value.path().read_text(encoding='utf-8-sig')==Path('results/Named points.csv').read_text(encoding='utf-8-sig')
 for i,row in enumerate(csv.DictReader(open('results/Named points.csv',encoding='utf-8-sig'))):
  p.select_option('#point',str(i))
  assert abs(float(p.locator('#detail strong').first.inner_text().split()[0])-float(row['XY_error_m']))<.00051
 print('rows OK',errs);assert not errs
 br.close()
