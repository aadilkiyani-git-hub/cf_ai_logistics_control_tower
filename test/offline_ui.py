"""Render the real UI with an explicitly simulated API. No navigation or external network."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
fixture = json.loads((ROOT / 'docs/sample-snapshot.json').read_text())['computed']
fixture.update(messages=[], notes=[], reviews={}, audit=[])
# A site can appear in inventory even if no shipment visits it.
fixture['inventory'][0]['site'] = 'Inventory Only'
html = (ROOT / 'public/index.html').read_text().replace('<link rel="stylesheet" href="/styles.css">', '<style>' + (ROOT/'public/styles.css').read_text() + '</style>').replace('<script type="module" src="/app.js"></script>', '')
script = (ROOT / 'public/app.js').read_text()
mock = '''(initial) => {
  let state = structuredClone(initial);
  window.fetch = async (path, opts={}) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (path === '/api/action' && body.type === 'review') state.reviews[body.id] = body.reviewed;
    if (path === '/api/action' && body.type === 'note') state.notes.push({text:body.text});
    if (path === '/api/chat') state.messages.push({role:'user',content:body.message},{role:'assistant',content:'[UI FIXTURE — NOT LIVE AI] SHP-101 requires review.'});
    if (path === '/api/reset') state = structuredClone(initial);
    return new Response(JSON.stringify(state), {headers:{'content-type':'application/json'}});
  };
}'''
with sync_playwright() as p:
    chrome = os.environ.get('CHROMIUM_PATH')
    browser = p.chromium.launch(headless=True, **({'executable_path':chrome} if chrome else {}), args=['--no-sandbox'])
    for width,height in [(1440,1050),(390,844)]:
        page=browser.new_page(viewport={'width':width,'height':height})
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('dialog',lambda dialog:dialog.accept())
        page.set_content(html)
        page.evaluate(mock,fixture)
        page.add_script_tag(content=script)
        expect(page.locator('#metrics .value').first).to_have_text('5')
        expect(page.get_by_role('button',name='SHP-101',exact=True)).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Horizontal overflow'
        if os.environ.get('CAPTURE_SCREENSHOTS'):
            page.screenshot(path=str(ROOT/'docs'/('dashboard.png' if width==1440 else 'mobile.png')), full_page=True)
        page.get_by_role('button',name='SHP-101',exact=True).click()
        page.get_by_role('button',name='Acknowledge review').click()
        expect(page.get_by_role('button',name='Reopen review')).to_be_visible()
        page.get_by_role('button',name='Spare parts',exact=True).click()
        page.locator('#site').select_option('Inventory Only')
        expect(page.get_by_role('button',name='SKU-201')).to_be_visible()
        page.locator('#site').select_option('Toronto')
        expect(page.get_by_role('button',name='SKU-203')).to_have_count(0)
        page.get_by_role('button',name='Vendors',exact=True).click()
        expect(page.locator('#site')).to_be_disabled()
        page.get_by_text('Persistent operator notes').click()
        page.locator('#note').fill('Toronto first')
        page.get_by_role('button',name='Save note').click()
        expect(page.locator('#notes')).to_contain_text('Toronto first')
        page.get_by_role('button',name='Triage shipments').click()
        page.locator('#send').click()
        expect(page.locator('#messages')).to_contain_text('UI FIXTURE')
        page.get_by_role('button',name='Reset demo').click()
        expect(page.locator('#messages')).not_to_contain_text('UI FIXTURE')
        expect(page.locator('#note-count')).to_have_text('(0)')
        assert not errors, errors
        page.close()
    browser.close()
print('PASS: desktop and mobile UI, dashboard, filtering, review, mock chat, notes, vendor view and reset.')
