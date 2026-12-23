from playwright.sync_api import sync_playwright
from pathlib import Path
from PIL import Image
def shot(name):
 p.wait_for_timeout(450)
 path='/tmp/'+kind+name+'.png';p.screenshot(path=path)
 im=Image.open(path);im.thumbnail((1080,760));im.save(path)
with sync_playwright() as api:
 br=api.chromium.launch(args=['--enable-unsafe-swiftshader'])
 for kind,file in [('s','Share/DU-Farmhouse-DGPS.html'),('p','DU Farmhouse.html')]:
  p=br.new_page(viewport={'width':1350,'height':860})
  p.context.set_offline(True);p.set_default_timeout(8000)
  p.on('pageerror',lambda err:print(err));p.on('console',lambda msg:print(msg.text[:200]) if msg.type=='error' else None)
  p.goto(Path(file).resolve().as_uri())
  p.wait_for_selector('#photoMap:enabled')
  shot('default')
  p.click('#photoMap');p.wait_for_timeout(1100);shot('map')
  p.click('#edgeTrace');shot('red');p.click('#site');p.wait_for_timeout(1000)
  shot('back')
  p.click('#edgeTrace');p.click('#yard');shot('yard')
  p.click('#photoMap');p.wait_for_timeout(1000);shot('detail')
  p.click('#photo3d');p.wait_for_timeout(1000);p.click('#satImage');shot('off')
  p.set_viewport_size(dict(width=390,height=850));p.click('#yard');shot('mobile')
  p.close()
 br.close()
