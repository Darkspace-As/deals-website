(() => {
  'use strict';

  const API = '/api';
  const state = { records: [], categories: [], sources: [], category: 'all', token: '' };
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
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch (_) { return ''; }
  };
  const listValue = (value) => Array.isArray(value)
    ? value
    : String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
  const showNotice = (node, message, kind) => {
    node.textContent = message;
    node.className = `notice ${kind ? `notice-${kind}` : ''}`;
    node.hidden = !message;
  };
  const setGlobalError = (message) => showNotice($('#global-error'), message, 'error');

  // Never include credentials or arbitrary server response text in a user-facing error.
  function friendlyError(error) {
    const messages = { missing_token: '请先填写授权令牌。令牌仅保留在当前页面内存。', invalid_field: '字段格式不正确，或可能包含敏感信息。', invalid_body: '提交的数据格式不正确。', invalid_json: '提交的数据不是有效 JSON。', body_too_large: '提交的数据过大。', unauthorized: '授权失败，请检查管理员令牌。', admin_not_configured: '管理员令牌尚未配置。', database_unavailable: '数据库暂不可用。', not_found: '记录不存在。', write_failed: '保存失败，请检查分类及字段。', internal_error: '服务暂不可用。' };
    return messages[error?.message] || '请求失败，请稍后重试。';
  }

  async function request(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    let payload = null;
    try { payload = await response.json(); } catch (_) { /* non-JSON response */ }
    if (!response.ok) throw new Error(payload?.error || payload?.message || `请求失败（HTTP ${response.status}）`);
    return payload || {};
  }

  function updateStats() {
    $('#stat-records').textContent = state.records.length;
    $('#stat-categories').textContent = state.categories.length;
    $('#stat-sources').textContent = state.sources.length;
  }

  // The API returns category_id for identity and category for its display name.
  function recordCategoryId(record) {
    return record?.category_id ?? (record?.category && typeof record.category === 'object' ? record.category.id : '');
  }
  function categoryName(recordOrCategoryId) {
    if (recordOrCategoryId && typeof recordOrCategoryId === 'object') {
      if (typeof recordOrCategoryId.category === 'string' && recordOrCategoryId.category) return recordOrCategoryId.category;
      if (recordOrCategoryId.category && typeof recordOrCategoryId.category === 'object') return recordOrCategoryId.category.name || '未分类';
      const id = recordCategoryId(recordOrCategoryId);
      return state.categories.find((item) => String(item.id) === String(id))?.name || '未分类';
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
      const option = el('option', category.name);
      option.value = category.id;
      select.append(option);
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
    const query = $('#search').value.trim().toLocaleLowerCase();
    let shown = 0;
    state.records.forEach((record) => {
      const searchable = [record.title, record.provider, record.category, categoryName(record), record.summary, record.amount, record.details, ...listValue(record.tags)].join(' ').toLocaleLowerCase();
      const categoryId = recordCategoryId(record);
      const matches = (!query || searchable.includes(query)) && (state.category === 'all' || String(categoryId) === String(state.category));
      if (!matches) return;
      shown++;
      const card = el('article', undefined, 'card');
      const top = el('div', undefined, 'card-top');
      const provider = el('div', undefined, 'provider');
      provider.append(el('span', String(record.provider || '?').slice(0, 1), 'provider-icon'), el('span', record.provider || '未注明服务商', 'provider-name'));
      top.append(provider, el('span', categoryName(record), 'pill')); card.append(top);
      card.append(el('h3', record.title || '未命名记录'));
      if (record.amount) card.append(el('div', record.amount, 'amount'));
      if (record.summary) card.append(el('p', record.summary, 'card-copy'));
      const chips = el('div', undefined, 'chips');
      listValue(record.tags).forEach((tag) => chips.append(el('span', tag, 'chip')));
      if (chips.childNodes.length) card.append(chips);
      const bottom = el('div', undefined, 'card-bottom');
      const detailButton = el('button', '查看详情', 'button button-muted');
      detailButton.type = 'button'; detailButton.addEventListener('click', () => openDetails(record));
      const editButton = el('button', '编辑记录', 'button button-edit');
      editButton.type = 'button'; editButton.addEventListener('click', () => beginEdit(record));
      bottom.append(detailButton, editButton);
      const link = createLink(record.source_url, '来源链接');
      if (link) bottom.append(link);
      card.append(bottom); grid.append(card);
    });
    $('#result-count').textContent = `显示 ${shown} 项公开信息`;
    $('#empty').hidden = shown !== 0;
  }

  async function openDetails(record) {
    const dialog = $('#record-dialog'); const content = $('#dialog-content');
    const loadingTitle = el('h2', '正在加载详情…'); loadingTitle.id = 'dialog-title'; content.replaceChildren(loadingTitle);
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    try {
      const payload = await request(`/records/${encodeURIComponent(record.id)}`);
      record = payload.record || record;
    } catch (error) {
      const errorTitle = el('h2', '详情暂不可用'); errorTitle.id = 'dialog-title'; content.replaceChildren(errorTitle, el('p', `无法加载该记录详情：${friendlyError(error)}`)); return;
    }
    const title = el('h2', record.title || '记录详情'); title.id = 'dialog-title'; content.replaceChildren(title);
    const fields = [['服务商', record.provider], ['分类', categoryName(record)], ['摘要', record.summary], ['金额/优惠', record.amount], ['详细条件', record.details], ['标签', listValue(record.tags).join('、')], ['核验日期', record.verified_at]];
    const dl = el('dl');
    fields.forEach(([label, value]) => { if (value !== undefined && value !== null && value !== '') dl.append(el('dt', label), el('dd', value)); });
    if (safeUrl(record.source_url)) {
      const sourceDefinition = el('dt', '来源链接'); const sourceValue = el('dd'); sourceValue.append(createLink(record.source_url, record.source_url)); dl.append(sourceDefinition, sourceValue);
    }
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
    $('#record-form-title').textContent = record ? '编辑记录' : '新增记录';
  }

  function beginEdit(record) {
    fillRecordForm(record);
    const panel = $('#admin-panel');
    if (panel.hidden) {
      panel.hidden = false;
      $('#admin-toggle').textContent = '关闭管理员界面';
      $('#admin-toggle').setAttribute('aria-expanded', 'true');
    }
    $('#record-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#record-form').elements.title.focus();
  }

  function authHeaders() {
    if (!state.token.trim()) throw new Error('missing_token');
    return { Authorization: `Bearer ${state.token.trim()}` };
  }

  function recordBody(form) {
    const data = Object.fromEntries(new FormData(form).entries());
    delete data.id;
    data.category_id = String(data.category_id || '').trim();
    data.tags = listValue(data.tags);
    data.verified_at = String(data.verified_at || '').trim();
    return data;
  }

  function validateRecord(data) {
    const required = [['title', '标题'], ['provider', '服务商'], ['category_id', '分类'], ['summary', '摘要'], ['amount', '金额/优惠说明'], ['details', '详细条件'], ['source_url', '官方来源链接'], ['verified_at', '核验日期']];
    const missing = required.find(([key]) => !String(data[key] || '').trim());
    if (missing) return `请填写${missing[1]}。`;
    if (!safeUrl(data.source_url)) return '来源链接必须是 http 或 https。';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.verified_at)) return '核验日期必须使用 YYYY-MM-DD 格式。';
    return '';
  }

  async function reload() {
    const [categories, records, sources] = await Promise.all([request('/categories'), request('/records'), request('/sources')]);
    state.categories = Array.isArray(categories.categories) ? categories.categories : [];
    state.records = Array.isArray(records.records) ? records.records : [];
    state.sources = Array.isArray(sources.sources) ? sources.sources : [];
    updateStats(); renderFilters(); renderRecords();
    $('#api-status').textContent = 'API 已连接'; $('#api-status').className = 'status status-ok';
  }

  function setup() {
    $('#search').addEventListener('input', renderRecords);
    $('#filters').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]'); if (!button) return;
      state.category = button.dataset.category;
      document.querySelectorAll('.filter').forEach((item) => { const active = item === button; item.classList.toggle('active', active); item.setAttribute('aria-pressed', String(active)); });
      renderRecords();
    });
    $('#theme-toggle').addEventListener('click', () => { const dark = document.documentElement.dataset.theme !== 'dark'; document.documentElement.dataset.theme = dark ? 'dark' : 'light'; $('#theme-toggle').textContent = dark ? '浅色' : '深色'; });
    $('#dialog-close').addEventListener('click', () => $('#record-dialog').close());
    $('#record-dialog').addEventListener('click', (event) => { if (event.target === $('#record-dialog')) $('#record-dialog').close(); });
    $('#admin-toggle').addEventListener('click', () => { const panel = $('#admin-panel'); const open = panel.hidden; panel.hidden = !open; $('#admin-toggle').textContent = open ? '关闭管理员界面' : '打开管理员界面'; $('#admin-toggle').setAttribute('aria-expanded', String(open)); });
    $('#token').addEventListener('input', (event) => { state.token = event.target.value; });
    $('#record-reset').addEventListener('click', () => fillRecordForm());
    $('#record-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget; const id = $('#record-id').value; const data = recordBody(form); const validation = validateRecord(data);
      if (validation) { showNotice($('#admin-message'), validation, 'error'); return; }
      const url = id ? `/records/${encodeURIComponent(id)}` : '/records';
      try {
        await request(url, { method: id ? 'PUT' : 'POST', headers: authHeaders(), body: JSON.stringify(data) });
        showNotice($('#admin-message'), '记录已保存，正在刷新公开数据。', ''); fillRecordForm(); await reload();
      } catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    $('#source-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const form = event.currentTarget; const data = Object.fromEntries(new FormData(form).entries()); const url = safeUrl(data.url);
      if (!url) { showNotice($('#admin-message'), '来源链接必须是 http 或 https。', 'error'); return; }
      data.url = url;
      try { await request('/sources', { method: 'POST', headers: authHeaders(), body: JSON.stringify(data) }); showNotice($('#admin-message'), '来源已添加，正在刷新公开数据。', ''); form.reset(); await reload(); }
      catch (error) { showNotice($('#admin-message'), friendlyError(error), 'error'); }
    });
    reload().catch((error) => { $('#api-status').textContent = 'API 未配置或不可用'; $('#api-status').className = 'status status-error'; setGlobalError(`无法加载公开数据：${friendlyError(error)} 页面不会使用静态记录替代数据库内容，请稍后重试。`); $('#result-count').textContent = '公开数据暂不可用'; });
  }
  setup();
})();
