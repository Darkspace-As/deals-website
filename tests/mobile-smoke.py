#!/usr/bin/env python3
"""Local-only responsive smoke test using Chromium mobile viewport emulation.
Writes synthetic public data to the isolated localhost D1 database; never use on production.
"""
import os
import re
import random
from playwright.sync_api import expect, sync_playwright

port = os.environ.get('TEST_LOCAL_PORT', '8787')
assert re.fullmatch(r'[0-9]{1,5}', port) and 1 <= int(port) <= 65535
base = f'http://127.0.0.1:{port}'
token = os.environ.get('TEST_ADMIN_TOKEN')
if not token:
    raise SystemExit('Set TEST_ADMIN_TOKEN to the synthetic local test token')
run_suffix = ''.join(random.choice('abcdefghijklmnopqrstuvwxyz') for _ in range(8))

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
    for width in (320, 375):
        context = browser.new_context(viewport={'width': width, 'height': 780}, device_scale_factor=1, is_mobile=True, has_touch=True)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(base, wait_until='networkidle')
        page.locator('#record-grid .card').first.wait_for()
        assert page.locator('#api-status').inner_text() == '数据库 API 已连接'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'overflow at {width}px'
        assert page.locator('#record-grid .card').count() >= 7
        page.locator('#search').fill('Lifeline USAC')
        assert page.locator('#record-grid .card').count() >= 1, 'multi-keyword local search should match both terms'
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

        page.get_by_role('button', name='打开管理工具').click()
        page.locator('#token').fill(token)
        assert page.evaluate('localStorage.length === 0 && sessionStorage.length === 0')
        page.get_by_role('button', name='加载授权管理数据').click()
        expect(page.locator('#admin-data-status')).to_contain_text('授权数据已加载')

        marker_key = f'synthetic-mobile-{width}-{run_suffix}'
        marker = f'<img src=x onerror=alert(1)> {marker_key}'
        form = page.locator('#record-form')
        form.locator('[name=title]').fill(marker)
        form.locator('[name=provider]').fill('Example')
        form.locator('[name=category_id]').select_option('phone')
        form.locator('[name=summary]').fill('仅供本地移动端测试的公开信息')
        form.locator('[name=amount]').fill('未知')
        form.locator('[name=details]').fill('测试条件；不包含个人资料')
        form.locator('[name=source_url]').fill('https://example.org/public')
        form.locator('[name=tags]').fill(f'mobile-test-{width}-{run_suffix}')
        form.locator('[name=verified_at]').fill('2026-11-28')
        form.get_by_role('button', name='保存资源').click()
        expect(page.locator('#record-grid .card h3').filter(has_text=marker_key)).to_have_count(1)
        assert page.locator('#record-grid .card h3').filter(has_text=marker_key).locator('img').count() == 0
        record_row = page.locator('#record-admin-list .manage-row').filter(has_text=marker_key)
        expect(record_row).to_have_count(1)
        record_row.get_by_role('button', name='编辑').click()
        form.locator('[name=summary]').fill('编辑后的本地公开测试摘要')
        form.get_by_role('button', name='保存资源').click()
        edited_card = page.locator('#record-grid .card').filter(has_text=marker_key)
        expect(edited_card.locator('p')).to_contain_text('编辑后的本地公开测试摘要')
        record_row = page.locator('#record-admin-list .manage-row').filter(has_text=marker_key)
        record_row.get_by_role('button', name='归档').click()
        expect(record_row).to_contain_text('已归档')
        page.locator('#search').fill(marker_key)
        assert page.locator('#record-grid .card').count() == 0, 'archived record must no longer be public'
        record_row.get_by_role('button', name='恢复').click()
        page.locator('#search').fill('')
        expect(page.locator('#record-grid .card h3').filter(has_text=marker_key)).to_have_count(1)

        category_name = f'Mobile category {width} {run_suffix}'
        category_form = page.locator('#category-form')
        category_form.locator('[name=name]').fill(category_name)
        category_form.locator('[name=sort_order]').fill('23')
        category_form.get_by_role('button', name='保存分类').click()
        expect(page.locator('#category-admin-list .manage-row').filter(has_text=category_name)).to_have_count(1)
        expect(page.locator('#filters').get_by_role('button', name=category_name)).to_have_count(1)
        category_row = page.locator('#category-admin-list .manage-row').filter(has_text=category_name)
        category_row.get_by_role('button', name='编辑').click()
        category_name = f'{category_name} 已编辑'
        category_form.locator('[name=name]').fill(category_name)
        category_form.locator('[name=sort_order]').fill('19')
        category_form.get_by_role('button', name='保存分类').click()
        expect(page.locator('#filters').get_by_role('button', name=category_name)).to_have_count(1)
        category_row = page.locator('#category-admin-list .manage-row').filter(has_text=category_name)
        category_row.get_by_role('button', name='归档').click()
        expect(page.locator('#filters').get_by_role('button', name=category_name)).to_have_count(0)
        category_row.get_by_role('button', name='恢复').click()
        expect(page.locator('#filters').get_by_role('button', name=category_name)).to_have_count(1)

        tag_name = f'Mobile tag {width} {run_suffix}'
        tag_form = page.locator('#tag-form')
        tag_form.locator('[name=name]').fill(tag_name)
        tag_form.locator('[name=sort_order]').fill('24')
        tag_form.get_by_role('button', name='保存标签').click()
        expect(page.locator('#tag-admin-list .manage-row').filter(has_text=tag_name)).to_have_count(1)
        tag_row = page.locator('#tag-admin-list .manage-row').filter(has_text=tag_name)
        tag_row.get_by_role('button', name='编辑').click()
        tag_name = f'{tag_name} 已编辑'
        tag_form.locator('[name=name]').fill(tag_name)
        tag_form.locator('[name=sort_order]').fill('9')
        tag_form.get_by_role('button', name='保存标签').click()
        tag_row = page.locator('#tag-admin-list .manage-row').filter(has_text=tag_name)
        expect(tag_row).to_have_count(1)
        tag_row.get_by_role('button', name='归档').click()
        tag_row.get_by_role('button', name='恢复').click()

        source_name = f'Mobile public source {width} {run_suffix}'
        source_form = page.locator('#source-form')
        source_form.locator('[name=name]').fill(source_name)
        source_form.locator('[name=url]').fill('https://example.org/mobile-public')
        source_form.locator('[name=sort_order]').fill('25')
        before = int(page.locator('#stat-sources').inner_text())
        source_form.get_by_role('button', name='保存来源').click()
        expect(page.locator('#stat-sources')).to_have_text(str(before + 1))
        source_row = page.locator('#source-admin-list .manage-row').filter(has_text=source_name)
        expect(source_row).to_have_count(1)
        source_row.get_by_role('button', name='编辑').click()
        source_name = f'{source_name} edited'
        source_form.locator('[name=name]').fill(source_name)
        source_form.locator('[name=sort_order]').fill('4')
        source_form.get_by_role('button', name='保存来源').click()
        source_row = page.locator('#source-admin-list .manage-row').filter(has_text=source_name)
        expect(source_row).to_have_count(1)
        source_row.get_by_role('button', name='归档').click()
        source_row.get_by_role('button', name='恢复').click()

        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'admin overflow at {width}px'
        page.reload(wait_until='networkidle')
        assert page.locator('#token').input_value() == ''
        assert not errors, errors
        print(f'PASS {width}px: search/filter/details, secure data-backed admin CRUD/archive, XSS-safe rendering, token memory-only, no horizontal overflow')
        context.close()
    browser.close()
