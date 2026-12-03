"""Optional browser smoke test against the local mock runtime. Requires Playwright + Chromium."""
import os
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
base = 'http://127.0.0.1:8788'
server = subprocess.Popen(['node', 'tools/local-test-server.mjs'], cwd=ROOT)
try:
    for _ in range(40):
        try:
            urllib.request.urlopen(base, timeout=1).close()
            break
        except OSError:
            time.sleep(.15)
    else:
        raise RuntimeError('Local test server did not start')
    with sync_playwright() as p:
        chrome = os.environ.get('CHROMIUM_PATH')
        browser = p.chromium.launch(headless=True, **({'executable_path': chrome} if chrome else {}), args=['--no-sandbox'])
        page = browser.new_page(viewport={'width': 1440, 'height': 1050})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: dialog.accept())
        page.goto(base)
        expect(page.get_by_text('Open shipments', exact=True)).to_be_visible()
        expect(page.locator('#metrics .value').first).to_have_text('5')
        expect(page.locator('#quota-help')).to_be_visible()
        expect(page.get_by_label('Ask the copilot')).to_have_accessible_description('AI requests: up to 3 per network and 10 shared across the demo per UTC day. Failed inference attempts count.')
        if os.environ.get('CAPTURE_SCREENSHOTS'):
            page.screenshot(path=str(ROOT / 'docs/dashboard.png'), full_page=True)
        page.get_by_role('button', name='SHP-103', exact=True).click()
        expect(page.locator('#detail')).to_contain_text('ETA forecast 3 day(s) late')
        expect(page.locator('#detail')).not_to_contain_text('day(s) overdue')
        page.get_by_role('button', name='SHP-106', exact=True).click()
        expect(page.locator('#detail')).to_contain_text('2 day(s) delivered late')
        # Record selection is operable with a keyboard.
        page.get_by_role('button', name='SHP-101', exact=True).focus()
        page.keyboard.press('Enter')
        expect(page.locator('#detail')).to_contain_text('SHP-101')
        page.get_by_role('button', name='Acknowledge review').click()
        expect(page.get_by_role('button', name='Reopen review')).to_be_visible()
        expect(page.locator('#detail')).to_be_focused()
        expect(page.get_by_role('table', name='Shipments')).to_be_visible()
        page.reload()
        page.get_by_role('button', name='SHP-101', exact=True).click()
        expect(page.get_by_role('button', name='Reopen review')).to_be_visible()
        page.get_by_role('button', name='Spare parts', exact=True).click()
        expect(page.get_by_role('button', name='SKU-201')).to_be_visible()
        page.locator('#site').select_option('Toronto')
        expect(page.get_by_role('button', name='SKU-203')).to_have_count(0)
        page.get_by_role('button', name='Returns', exact=True).click()
        page.get_by_role('button', name='RMA-301').click()
        page.get_by_label('New status').select_option('approved')
        page.get_by_role('button', name='Apply status').click()
        expect(page.locator('#detail')).to_contain_text('approved')
        page.get_by_text('Persistent operator notes').click()
        page.locator('#note').fill('Toronto first')
        page.get_by_role('button', name='Save note').click()
        expect(page.locator('#notes')).to_contain_text('Toronto first')
        page.get_by_role('button', name='Triage shipments').click()
        page.locator('#send').click()
        expect(page.locator('#messages')).to_contain_text('TEST DOUBLE')
        page.reload()
        expect(page.locator('#messages')).to_contain_text('TEST DOUBLE')
        page.get_by_text('Persistent operator notes').click()
        expect(page.locator('#notes')).to_contain_text('Toronto first')
        page.get_by_role('button', name='Vendors', exact=True).click()
        expect(page.locator('#site')).to_be_disabled()
        # A separate browser context gets a different session and cannot see the first session's notes.
        isolated = browser.new_page()
        isolated.goto(base)
        expect(isolated.locator('#note-count')).to_have_text('(0)')
        expect(isolated.locator('#messages')).not_to_contain_text('TEST DOUBLE')
        isolated.close()
        page.get_by_role('button', name='Reset demo').click()
        expect(page.locator('#messages')).not_to_contain_text('TEST DOUBLE')
        expect(page.locator('#note-count')).to_have_text('(0)')
        # An unavailable initial state must be recoverable without reloading the page.
        retry_page = browser.new_page()
        calls = []
        def fail_once(route):
            calls.append(1)
            if len(calls) == 1:
                route.fulfill(status=503, content_type='application/json', body='{"error":"Session service unavailable."}')
            else:
                route.continue_()
        retry_page.route('**/api/state', fail_once)
        retry_page.goto(base)
        expect(retry_page.locator('#notice')).to_have_text('Session service unavailable.')
        expect(retry_page.get_by_role('button', name='Retry loading session')).to_be_enabled()
        retry_page.get_by_role('button', name='Retry loading session').click()
        expect(retry_page.get_by_role('button', name='SHP-101')).to_be_visible()
        expect(retry_page.get_by_role('button', name='Retry loading session')).to_be_hidden()
        retry_page.close()
        mobile = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        mobile.goto(base)
        expect(mobile.get_by_role('button', name='SHP-101')).to_be_visible()
        assert mobile.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Mobile horizontal overflow'
        expect(mobile.locator('#table-scroll-cue')).to_be_visible()
        expect(mobile.locator('#quota-help')).to_be_visible()
        mobile.get_by_role('region', name='Operational records table').focus()
        mobile.keyboard.press('ArrowRight')
        mobile.wait_for_function("document.querySelector('#records').scrollLeft > 0")
        if os.environ.get('CAPTURE_SCREENSHOTS'):
            mobile.screenshot(path=str(ROOT / 'docs/mobile.png'), full_page=True)
        assert not errors, errors
        browser.close()
    print('PASS: browser dashboard, responsive layout, filtering, state restoration, returns, notes, mock chat, vendor view, session isolation, initial-load recovery and reset.')
finally:
    server.terminate()
    server.wait(timeout=5)
