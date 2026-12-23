"""Offline UI test using the built-in desktop sensor simulator.
Run with Python 3 + Playwright and Chromium. Optionally pass a folder for screenshots.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
import tempfile

assets = Path(__file__).resolve().parents[1] / 'app/src/main/assets'
tmp = tempfile.TemporaryDirectory()
out = Path(sys.argv[1] if len(sys.argv) > 1 else tmp.name)
out.mkdir(exist_ok=True)
with sync_playwright() as api:
    chrome = api.chromium.launch(args=['--enable-unsafe-swiftshader'])
    page = chrome.new_page(viewport={"width": 411, "height": 852}, is_mobile=True, has_touch=True)
    page.route("https://**/*", lambda r: r.abort())
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: (errors.append(str(e)), print('JS error', e)))
    page.goto((assets/'rooms.html').as_uri())
    page.click('#points')
    page.wait_for_selector('#go')
    page.fill('#name', 'Test plot')
    page.click('[data-mode=cam]')
    page.click('#go')
    page.wait_for_function('window.__pts && window.__pts.sol')
    page.screenshot(path=out/'start.png')

    def export(kind, filename):
        with page.expect_download() as download:
            page.click('#export [data-do='+kind+']')
        download.value.save_as(out/filename)
        assert (out/filename).stat().st_size > 100

    def mark(x, z, h, count):
        page.evaluate('(v)=>Object.assign(__pts.dm,v)',dict(x=x,z=z,h=h,up=0))
        page.wait_for_timeout(350)
        page.click('#big')
        page.wait_for_function(f'__pts.S.pts.length === {count}', timeout=6500)
        print('Point',count, page.inner_text('#sum'), flush=True)

    mark(0,0,0,1)
    mark(4,0,0.2,2)
    page.click('#compare')
    assert '4.00 m' in page.inner_text('#distance')
    assert '+0.20' in page.inner_text('#rise')
    page.click('#swap')
    assert '-0.20' in page.inner_text('#rise')
    page.click('.modal [data-x]')
    page.click('#exp')
    export('photo','span.png')
    export('cad','span.dxf')
    assert '\nLINE\n8\nBOUNDARY\n' in (out/'span.dxf').read_text()
    page.click('#export [data-x]')
    mark(4,3,0.4,3)
    mark(0,3,0.1,4)
    page.click('[data-kind=level]')
    mark(2,1.5,0.5,5)
    page.click('#fin')
    assert '12.00 m²' in page.inner_text('#sum')
    assert '14.00 m' in page.inner_text('#sum')
    assert page.evaluate('__pts.view()[0].level') == 0
    page.select_option('#cstep','0.1')
    page.wait_for_timeout(3200)
    page.screenshot(path=out/'plot.png')
    page.click('#compare')
    page.select_option('#from','0')
    page.select_option('#to','2')
    assert '5.00 m' in page.inner_text('#distance')
    page.screenshot(path=out/'compare.png')
    page.click('.modal [data-x]')
    page.click('[data-view=d3]')
    page.wait_for_timeout(350)
    assert page.locator('body.d3').count() == 1
    page.screenshot(path=out/'ground.png')
    page.click('[data-view=map]')
    page.click('#exp')
    export('photo','report.png')
    export('cad','site.dxf')
    export('data','points.csv')
    assert 'P4,P1,3.00' in (out/'points.csv').read_text()
    assert 'CONTOURS' in (out/'site.dxf').read_text()
    page.click('#export [data-x]')
    page.click('#back')
    page.click('#surveys .room')
    assert '12.00 m²' in page.inner_text('#sum')
    assert page.input_value('#cstep')=='0.1'
    assert not errors,errors
    print("Local survey, diagonal, signed elevations, contour interval, 3D, reload and exports passed")
    chrome.close()
