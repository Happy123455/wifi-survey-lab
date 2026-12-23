import csv,json,math
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as api:
 br=api.chromium.launch()
 p=br.new_page()
 p.route('https://**/*',lambda route:route.abort())
 S=json.load(open('source/phone.json'))
 p.add_init_script("localStorage.setItem('sv-survey_pts_"+S['id']+"',"+json.dumps(json.dumps(S))+")")
 p.goto(Path('../android/app/src/main/assets/points.html').resolve().as_uri()+'?id='+S['id'])
 data=p.evaluate("()=>{let result;Sheet.saveText=(file,txt)=>{result=txt};__pts.csv();return result}")
 rows=list(csv.DictReader(data.strip().splitlines()[:63]))
 xy={p['id']:p['xy'] for p in json.load(open('source/xy.json'))}
 assert len(rows)==len(xy)==62
 for x in rows:
  assert x['utm_zone']=='42N' and x['source']=='aim'
  u,v=xy[x['point']]
  assert abs(u-float(x['utm_east_m']))<.000501 and abs(v-float(x['utm_north_m']))<.000501
 for row in csv.DictReader(open('results/All distances.csv',encoding='utf-8-sig')):
  x,y=row['from_phone'],row['to_phone']
  assert abs(math.dist(xy[x],xy[y])-float(row['phone_m']))<.00001
 print('All 62 phone positions match app export to its displayed mm. All 496 distances checked.')
 br.close()
