#!/usr/bin/env python3
"""Optional local-only smoke test: Python Playwright + installed Chromium required.
Writes synthetic public test content to the localhost test database; never use production.
"""
import os
import re
from playwright.sync_api import expect, sync_playwright

port = os.environ.get('TEST_LOCAL_PORT', '8787')
assert re.fullmatch(r'[0-9]{1,5}', port) and 1 <= int(port) <= 65535
base = f'http://127.0.0.1:{port}'
token = os.environ.get('TEST_ADMIN_TOKEN')
if not token:
    raise SystemExit('Set TEST_ADMIN_TOKEN to the synthetic local test token')

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
    for width in (320, 375):
        context = browser.new_context(viewport={'width': width, 'height': 740}, device_scale_factor=1, is_mobile=True, has_touch=True)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(base, wait_until='networkidle')
        page.locator('#record-grid .card').first.wait_for()
        assert page.locator('#api-status').inner_text() == 'API 已连接'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'overflow at {width}px'
        assert page.locator('#record-grid .card').count() >= 7
        page.locator('#search').fill('Lifeline')
        assert page.locator('#record-grid .card').count() >= 1
        page.locator('#search').fill('no-such-public-offer-xyz')
        assert page.locator('#empty').is_visible()
        page.locator('#search').fill('')
        page.locator('[data-category="phone"]').click()
        assert page.locator('[data-category="phone"]').get_attribute('aria-pressed') == 'true'
        assert page.locator('#record-grid .card').count() >= 1
        page.locator('#record-grid .card').first.get_by_role('button', name='查看详情').click()
        assert page.locator('#record-dialog').is_visible()
        assert page.locator('#dialog-title').is_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'dialog overflow at {width}px'
        page.locator('#dialog-close').click()
        assert not page.locator('#record-dialog').is_visible()
        link = page.locator('#record-grid .card .source-link').first
        assert link.get_attribute('target') == '_blank'
        assert 'noopener' in link.get_attribute('rel') and 'noreferrer' in link.get_attribute('rel')
        page.locator('#record-grid .card').first.get_by_role('button', name='编辑记录').click()
        assert page.locator('#admin-panel').is_visible()
        page.locator('#token').fill(token)
        assert page.evaluate('localStorage.length === 0 && sessionStorage.length === 0')
        marker = f'<img src=x onerror=alert(1)> synthetic-mobile-{width}'
        page.locator('#record-form [name=title]').fill(marker)
        page.locator('#record-form button[type=submit]').click()
        expect(page.locator('#admin-message')).to_contain_text('记录已保存')
        expect(page.locator('#record-grid .card h3').filter(has_text=f'synthetic-mobile-{width}')).to_have_count(1)
        assert page.locator('[data-category="phone"]').get_attribute('aria-pressed') == 'true'
        page.locator('#search').fill(f'synthetic-mobile-{width}')
        assert page.locator('#record-grid .card').count() == 1
        assert page.locator('#record-grid .card h3').inner_text() == marker
        assert page.locator('#record-grid .card h3 img').count() == 0
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'edited content overflow at {width}px'
        page.locator('#record-reset').click()
        page.locator('#record-form [name=title]').fill(f'手机测试公开记录 {width}')
        page.locator('#record-form [name=provider]').fill('Example')
        page.locator('#record-form [name=category_id]').select_option('phone')
        page.locator('#record-form [name=summary]').fill('仅供本地测试的公开信息')
        page.locator('#record-form [name=amount]').fill('免费')
        page.locator('#record-form [name=details]').fill('详情见公开来源')
        page.locator('#record-form [name=source_url]').fill('https://example.org/public')
        page.locator('#record-form [name=verified_at]').fill('2026-11-28')
        page.locator('#search').fill('')
        page.locator('#record-form button[type=submit]').click()
        expect(page.locator('#record-grid .card h3').filter(has_text=f'手机测试公开记录 {width}')).to_have_count(1)
        before = int(page.locator('#stat-sources').inner_text())
        page.locator('#source-form [name=name]').fill('Mobile public test')
        page.locator('#source-form [name=url]').fill('https://example.org/mobile-public')
        page.locator('#source-form button[type=submit]').click()
        expect(page.locator('#stat-sources')).to_have_text(str(before + 1))
        page.reload(wait_until='networkidle')
        assert page.locator('#token').input_value() == ''
        assert not errors, errors
        print(f'PASS {width}px: no overflow, search/filter/details/links, admin create/edit/source, text-safe rendering, token not stored')
        context.close()
    browser.close()
