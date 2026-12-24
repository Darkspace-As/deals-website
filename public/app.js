(() => {
  'use strict';

  const API = '/api';
  const state = { records: [], categories: [], sources: [], tags: [], category: 'all', token: '', admin: { records: [], categories: [], sources: [], tags: [] } };
  const $ = (selector) => document.querySelector(selector);
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  };
  const safeUrl = (value) => {
    try {
      const url = new URL(String(value || ''));
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  };
  const listValue = (value) => Array.isArray(value) ? value : String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
  const showNotice = (node, message, kind) => {
    node.textContent = message;
    node.className = `notice ${kind ? `notice-${kind}` : ''}`;
    node.hidden = !message;
  };
  const setGlobalError = (message) => showNotice($('#global-error'), message, 'error');

  // Keep user-facing errors bounded; never display arbitrary server content or secrets.
  function friendlyError(error) {
    const messages = {
      missing_token: '请填写授权令牌。令牌仅保留在当前页面内存。',
      invalid_field: '字段格式不正确、分类不可用，或内容可能包含敏感信息。',
      invalid_body: '提交的数据格式不正确。', invalid_json: '提交的数据不是有效 JSON。',
      body_too_large: '提交的数据过大。', unauthorized: '授权失败，请检查管理员令牌。',
      admin_not_configured: '服务器尚未配置管理员密钥；生产环境当前不能写入。',
      database_unavailable: '数据库暂不可用。', not_found: '记录不存在。',
      write_failed: '保存失败，请检查唯一名称、关联分类及字段。', internal_error: '服务暂不可用。'
    };
    return messages[error?.message] || '请求失败，请稍后重试。';
  }
  async function request(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
    });
    let payload = null;
    try { payload = await response.json(); } catch (_) { /* non-JSON response */ }
    if ([401,403].includes(response.status) && options.headers?.Authorization && options.headers.Authorization === 'Bearer ' + state.token.trim()) clearAdmin();
    if (!response.ok) throw new Error(payload?.error || `http_${response.status}`);
    return payload || {};
  }
  function authHeaders() {
    if (!state.token.trim()) throw new Error('missing_token');
    return { Authorization: `Bearer ${state.token.trim()}` };
  }
  function updateStats() {
    $('#stat-records').textContent = state.records.length;
    $('#stat-categories').textContent = state.categories.length;
    $('#stat-sources').textContent = state.sources.length;
  }
  function recordCategoryId(record) { return record?.category_id || ''; }
  function categoryName(recordOrCategoryId) {
    if (recordOrCategoryId && typeof recordOrCategoryId === 'object') {
      if (typeof recordOrCategoryId.category === 'string' && recordOrCategoryId.category) return recordOrCategoryId.category;
      return state.categories.find((item) => String(item.id) === String(recordCategoryId(recordOrCategoryId)))?.name || '已归档分类';
    }
    return state.categories.find((item) => String(item.id) === String(recordOrCategoryId))?.name || '未分类';
  }
  function renderFilters() {
    const container = $('#filters');
    container.replaceChildren();
    if (state.category !== 'all' && !state.categories.some((item) => String(item.id) === String(state.category))) state.category = 'all';
    const all = el('button', `全部 ${state.records.length}`, state.category === 'all' ? 'filter active' : 'filter');
    all.type = 'button'; all.dataset.category = 'all'; all.setAttribute('aria-pressed', String(state.category === 'all')); container.append(all);
    state.categories.forEach((category) => {
      const active = String(state.category) === String(category.id);
      const button = el('button', category.name, active ? 'filter active' : 'filter');
      button.type = 'button'; button.dataset.category = category.id; button.setAttribute('aria-pressed', String(active)); container.append(button);
    });
    const select = $('#record-form').elements.category_id;
    select.replaceChildren(el('option', '请选择分类'));
    select.options[0].value = '';
    state.categories.forEach((category) => {
      const option = el('option', category.name); option.value = category.id; select.append(option);
    });
  }
  function createLink(url, label) {
    const href = safeUrl(url);
    if (!href) return null;
    const link = el('a', `${label} ↗`, 'source-link');
    link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
    return link;
  }
  function renderRecords() {
    const grid = $('#record-grid');
    grid.replaceChildren();
    const query = $('#search').value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    state.records.forEach((record) => {
      const searchable = [record.title, record.provider, record.category, categoryName(record), record.summary, record.amount, record.details, ...listValue(record.tags)].join(' ').toLocaleLowerCase();
      const categoryId = recordCategoryId(record);
      const matches = query.every((term) => searchable.includes(term)) && (state.category === 'all' || String(categoryId) === String(state.category));
      if (!matches) return;
      shown++;
      const card = el('article', undefined, 'card');
      const top = el('div', undefined, 'card-top');
      const provider = el('div', undefined, 'provider');
      provider.append(el('span', String(record.provider || '?').slice(0, 1), 'provider-icon'), el('span', record.provider || '未注明服务商', 'provider-name'));
      top.append(provider, el('span', categoryName(record), 'pill')); card.append(top);
      card.append(el('h3', record.title || '未命名记录'));
      card.append(el('p', ({unverified:'未重新核验',verified:'人工已核验',expired:'已失效',needs_review:'待复核'})[record.review_status] || '未核验'));
      if (record.amount) card.append(el('div', record.amount, 'amount'));
      if (record.summary) card.append(el('p', record.summary, 'card-copy'));
      const chips = el('div', undefined, 'chips');
      listValue(record.tags).forEach((tag) => chips.append(el('span', tag, 'chip')));
      if (chips.childNodes.length) card.append(chips);
      const bottom = el('div', undefined, 'card-bottom');
      const detailButton = el('button', '查看详情', 'button button-muted');
      detailButton.type = 'button'; detailButton.addEventListener('click', () => openDetails(record));
      bottom.append(detailButton);
      const link = createLink(record.source_url, '来源链接');
      if (link) bottom.append(link);
      card.append(bottom); grid.append(card);
    });
    $('#result-count').textContent = `显示 ${shown} / ${state.records.length} 项公开信息`;
    $('#empty').hidden = shown !== 0;
  }
  async function openDetails(record) {
    const dialog = $('#record-dialog'), content = $('#dialog-content');
    const loadingTitle = el('h2', '正在加载详情…'); loadingTitle.id = 'dialog-title'; content.replaceChildren(loadingTitle);
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    try { const payload = await request(`/records/${encodeURIComponent(record.id)}`); record = payload.record || record; }
    catch (error) {
      const errorTitle = el('h2', '详情暂不可用'); errorTitle.id = 'dialog-title'; content.replaceChildren(errorTitle, el('p', `无法加载该记录详情：${friendlyError(error)}`)); return;
    }
    const title = el('h2', record.title || '记录详情'); title.id = 'dialog-title'; content.replaceChildren(title);
    const fields = [['服务商或机构', record.provider], ['分类', categoryName(record)], ['中文摘要', record.summary], ['金额/优惠', record.amount], ['申请条件与详情', record.details], ['标签', listValue(record.tags).join('、')], ['核验日期', record.verified_at], ['核验状态', ({unverified:'未重新核验',verified:'人工已核验',expired:'已失效',needs_review:'待复核'})[record.review_status] || '未核验'], ['有效期', record.expires_at || '未知']];
    const dl = el('dl');
    fields.forEach(([label, value]) => { if (value !== undefined && value !== null && value !== '') dl.append(el('dt', label), el('dd', value)); });
    if (safeUrl(record.source_url)) { dl.append(el('dt', '来源链接')); const sourceValue = el('dd'); sourceValue.append(createLink(record.source_url, record.source_url)); dl.append(sourceValue); }
    content.append(dl);
  }
  function fillRecordForm(record) {
    const form = $('#record-form');
    $('#record-id').value = record?.id || '';
    form.elements.title.value = record?.title || '';
    form.elements.provider.value = record?.provider || '';
    form.elements.category_id.value = record ? String(recordCategoryId(record) || '') : '';
    form.elements.summary.value = record?.summary || '';
    form.elements.amount.value = record?.amount || '';
    form.elements.details.value = record?.details || '';
    form.elements.source_url.value = record?.source_url || '';
    form.elements.tags.value = listValue(record?.tags).join(', ');
    form.elements.verified_at.value = record?.verified_at ? String(record.verified_at).slice(0, 10) : '';
    $('#record-form-title').textContent = record ? '编辑公开资源' : '新增公开资源';
  }
  function recordBody(form) {
    const data = Object.fromEntries(new FormData(form).entries());
    delete data.id;
    data.category_id = String(data.category_id || '').trim();
    data.tags = [...new Set(listValue(data.tags).map((tag) => tag.trim()).filter(Boolean))];
    data.verified_at = String(data.verified_at || '').trim();
    return data;
  }
  function validateRecord(data) {
    const required = [['title', '标题'], ['provider', '服务商'], ['category_id', '分类'], ['summary', '摘要'], ['amount', '金额/优惠说明'], ['details', '详细条件'], ['source_url', '来源链接'], ['verified_at', '核验日期']];
    const missing = required.find(([key]) => !String(data[key] || '').trim());
    if (missing) return `请填写${missing[1]}。`;
    if (!safeUrl(data.source_url)) return '来源链接必须是公开 http 或 https 地址。';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.verified_at)) return '核验日期必须使用 YYYY-MM-DD 格式。';
    return '';
  }
  async function allRecords() {
    const records = [];
    let path = state.token ? '/records?page=1' : '/records';
    while (path) {
      const page = await request(path);
      records.push(...page.records);
      path = page.nextCursor ? '/records?cursor=' + encodeURIComponent(page.nextCursor) : page.next ? '/records?page=' + page.next : null;
    }
    return { records };
  }
  async function reload() {
    const [categories, records, sources, tags] = await Promise.all([request('/categories'), allRecords(), request('/sources'), request('/tags')]);
    state.categories = Array.isArray(categories.categories) ? categories.categories : [];
    state.records = Array.isArray(records.records) ? records.records : [];
    state.sources = Array.isArray(sources.sources) ? sources.sources : [];
    state.tags = Array.isArray(tags.tags) ? tags.tags : [];
    updateStats(); renderFilters(); renderRecords();
    $('#api-status').textContent = '数据库 API 已连接'; $('#api-status').className = 'status status-ok';
  }
  function showAdmin() {
    const panel = $('#admin-panel');
    if (panel.hidden) { panel.hidden = false; $('#admin-toggle').textContent = '关闭管理工具'; $('#admin-toggle').setAttribute('aria-expanded', 'true'); }
    return panel;
  }
  function addActionButton(container, label, action, className = 'button button-muted') {
    const button = el('button', label, className); button.type = 'button'; button.dataset.action = action; container.append(button); return button;
  }
  function renderAdminLists() {
    const render = (selector, values, kind, labelFor) => {
      const root = $(selector); root.replaceChildren();
      if (!values.length) { root.append(el('p', '当前没有记录。', 'muted')); return; }
      values.forEach((item) => {
        const row = el('div', undefined, 'manage-row'); row.dataset.kind = kind; row.dataset.id = item.id;
        const info = el('div', undefined, 'manage-info');
        info.append(el('strong', labelFor(item)), el('small', item.archived ? '已归档 · 可恢复' : `排序 ${item.sort_order ?? 0}`));
        row.append(info);
        addActionButton(row, '编辑', `edit-${kind}`);
        if (kind === 'record') addActionButton(row, item.archived ? '恢复' : '归档', 'toggle-record', item.archived ? 'button button-restore' : 'button button-muted');
        else addActionButton(row, item.archived ? '恢复' : '归档', `toggle-${kind}`, item.archived ? 'button button-restore' : 'button button-muted');
        root.append(row);
      });
    };
    render('#record-admin-list', state.admin.records, 'record', (item) => `${item.title} · ${item.category || '未分类'}`);
    render('#category-admin-list', state.admin.categories, 'category', (item) => item.name);
    render('#tag-admin-list', state.admin.tags, 'tag', (item) => item.name);
    render('#source-admin-list', state.admin.sources, 'source', (item) => `${item.name} · ${item.url}`);
  }
  function clearAdmin() {
    $('#token').value = ''; state.token = '';
    state.admin = { records: [], categories: [], sources: [], tags: [] };
    for (const form of $('#admin-panel').querySelectorAll('form')) form.reset();
    renderAdminLists();
    $('#admin-data-status').textContent = '已退出';
  }
  async function reloadAdmin() {
    const headers = authHeaders();
    $('#admin-data-status').textContent = '正在读取…';
    const [records, categories, sources, tags] = await Promise.all([
      request('/admin/records', { headers }), request('/admin/categories', { headers }),
      request('/admin/sources', { headers }), request('/admin/tags', { headers })
    ]);
    if (headers.Authorization !== 'Bearer ' + state.token.trim()) return;
    state.admin = { records: records.records || [], categories: categories.categories || [], sources: sources.sources || [], tags: tags.tags || [] };
    renderAdminLists();
    $('#admin-data-status').textContent = '授权数据已加载'; $('#admin-data-status').className = 'status status-ok';
  }
  async function refreshAfterWrite(message) {
    showNotice($('#admin-message'), message, '');
    fillRecordForm();
    await reload();
    await reloadAdmin();
  }
  function setEditForm(kind, item) {
    showAdmin();
    if (kind === 'record') fillRecordForm(item);
    if (kind === 'category') {
      $('#category-id').value = item.id; $('#category-form').elements.name.value = item.name; $('#category-form').elements.sort_order.value = item.sort_order;
      $('#category-form-title').textContent = '编辑分类';
    }
    if (kind === 'tag') {
      $('#tag-id').value = item.id; $('#tag-form').elements.name.value = item.name; $('#tag-form').elements.sort_order.value = item.sort_order;
      $('#tag-form-title').textContent = '编辑标签';
    }
    if (kind === 'source') {
      $('#source-id').value = item.id; $('#source-form').elements.name.value = item.name; $('#source-form').elements.url.value = item.url; $('#source-form').elements.sort_order.value = item.sort_order;
      $('#source-form-title').textContent = '编辑来源';
    }
    const formSelector = { record: '#record-form', category: '#category-form', tag: '#tag-form', source: '#source-form' }[kind];
    $(formSelector).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function updateArchive(kind, item) {
    const headers = authHeaders();
    const archived = !item.archived;
    if (kind === 'record') {
      await request(`/admin/records/${encodeURIComponent(item.id)}/archive`, { method: 'POST', headers, body: JSON.stringify({ archived }) });
    } else if (kind === 'category') {
      await request(`/admin/categories/${encodeURIComponent(item.id)}`, { method: 'PUT', headers, body: JSON.stringify({ name: item.name, sort_order: item.sort_order, archived }) });
    } else if (kind === 'tag') {
      await request(`/admin/tags/${encodeURIComponent(item.id)}`, { method: 'PUT', headers, body: JSON.stringify({ name: item.name, sort_order: item.sort_order, archived }) });
    } else {
      await request(`/admin/sources/${encodeURIComponent(item.id)}`, { method: 'PUT', headers, body: JSON.stringify({ name: item.name, url: item.url, sort_order: item.sort_order, archived }) });
    }
    await refreshAfterWrite(archived ? '已归档；记录保留且可恢复。' : '已恢复并重新公开。');
  }
  function setup() {
    $('#search').addEventListener('input', renderRecords);
    $('#filters').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]'); if (!button) return;
      state.category = button.dataset.category;
      document.querySelectorAll('.filter').forEach((item) => { const active = item === button; item.classList.toggle('active', active); item.setAttribute('aria-pressed', String(active)); });
      renderRecords();
    });
    $('#dialog-close').addEventListener('click', () => $('#record-dialog').close());
    $('#record-dialog').addEventListener('click', (event) => { if (event.target === $('#record-dialog')) $('#record-dialog').close(); });
    $('#admin-logout').addEventListener('click', clearAdmin);
    $('#admin-toggle').addEventListener('click', () => {
      const panel = $('#admin-panel'), open = panel.hidden; panel.hidden = !open; if (!open) clearAdmin();
      $('#admin-toggle').textContent = open ? '关闭管理工具' : '打开管理工具'; $('#admin-toggle').setAttribute('aria-expanded', String(open));
    });
    $('#token').addEventListener('input', (event) => {
      state.token = event.target.value; state.admin = { records: [], categories: [], sources: [], tags: [] }; renderAdminLists();
      $('#admin-data-status').textContent = '令牌已变更；请重新加载授权数据'; $('#admin-data-status').className = 'status';
    });
    $('#admin-load').addEventListener('click', async () => {
      state.token = $('#token').value;
      $('#token').value = '';
      try { await reloadAdmin(); showNotice($('#admin-message'), '管理数据已加载。', ''); }
      catch (error) { $('#admin-data-status').textContent = '加载失败'; $('#admin-data-status').className = 'status status-error'; showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    $('#record-reset').addEventListener('click', () => fillRecordForm());
    $('#record-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget, id = $('#record-id').value, data = recordBody(form), validation = validateRecord(data);
      if (validation) { showNotice($('#admin-message'), validation, 'error'); return; }
      try {
        await request(id ? `/records/${encodeURIComponent(id)}` : '/records', { method: id ? 'PUT' : 'POST', headers: authHeaders(), body: JSON.stringify(data) });
        await refreshAfterWrite(id ? '资源已更新。' : '公开资源已添加。');
      } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    $('#category-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const id = $('#category-id').value;
      const body = { name: event.currentTarget.elements.name.value.trim(), sort_order: Number(event.currentTarget.elements.sort_order.value) };
      try {
        await request(id ? `/admin/categories/${encodeURIComponent(id)}` : '/admin/categories', { method: id ? 'PUT' : 'POST', headers: authHeaders(), body: JSON.stringify(body) });
        $('#category-form').reset(); $('#category-id').value = ''; $('#category-form-title').textContent = '新增分类';
        await refreshAfterWrite(id ? '分类已更新。' : '分类已新增。');
      } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    $('#category-form').addEventListener('reset', () => setTimeout(() => { $('#category-id').value = ''; $('#category-form-title').textContent = '新增分类'; }, 0));
    $('#tag-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const id = $('#tag-id').value;
      const body = { name: event.currentTarget.elements.name.value.trim(), sort_order: Number(event.currentTarget.elements.sort_order.value) };
      try {
        await request(id ? `/admin/tags/${encodeURIComponent(id)}` : '/admin/tags', { method: id ? 'PUT' : 'POST', headers: authHeaders(), body: JSON.stringify(body) });
        $('#tag-form').reset(); $('#tag-id').value = ''; $('#tag-form-title').textContent = '新增标签';
        await refreshAfterWrite(id ? '标签已更新。' : '标签已新增。');
      } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    $('#tag-form').addEventListener('reset', () => setTimeout(() => { $('#tag-id').value = ''; $('#tag-form-title').textContent = '新增标签'; }, 0));
    $('#source-reset').addEventListener('click', () => { $('#source-form').reset(); $('#source-id').value = ''; $('#source-form-title').textContent = '新增来源'; });
    $('#source-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const form = event.currentTarget, id = $('#source-id').value;
      const name = form.elements.name.value.trim(), url = safeUrl(form.elements.url.value), sort_order = Number(form.elements.sort_order.value);
      if (!url) { showNotice($('#admin-message'), '来源网址必须是公开 http 或 https 地址。', 'error'); return; }
      try {
        const headers = authHeaders();
        if (id) {
          await request(`/admin/sources/${encodeURIComponent(id)}`, { method: 'PUT', headers, body: JSON.stringify({ name, url, sort_order }) });
        } else {
          await request('/sources', { method: 'POST', headers, body: JSON.stringify({ name, url, sort_order }) });
        }
        form.reset(); $('#source-id').value = ''; $('#source-form-title').textContent = '新增来源';
        await refreshAfterWrite(id ? '来源已更新。' : '来源已新增。');
      } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    ['#record-admin-list', '#category-admin-list', '#tag-admin-list', '#source-admin-list'].forEach((selector) => {
      $(selector).addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-action]'); if (!button) return;
        const row = button.closest('.manage-row'), kind = row?.dataset.kind, id = row?.dataset.id;
        if (!kind || !id) return;
        const collection = { record: 'records', category: 'categories', tag: 'tags', source: 'sources' }[kind];
        const item = state.admin[collection].find((entry) => String(entry.id) === id); if (!item) return;
        try {
          if (button.dataset.action === `edit-${kind}`) { setEditForm(kind, item); return; }
          await updateArchive(kind, item);
        } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
      });
    });
    reload().catch((error) => {
      $('#api-status').textContent = '数据库 API 不可用'; $('#api-status').className = 'status status-error';
      setGlobalError(`无法加载公开数据：${friendlyError(error)} 页面不会使用静态记录替代数据库内容。`);
      $('#result-count').textContent = '公开数据暂不可用';
    });
  }
  setup();
})();
