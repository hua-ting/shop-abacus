(() => {
  'use strict';

  // 单件单包，金额一律为整数分。空值参与判断，绝不写成零。
  const labels = {
    sku: 'SKU', name: '商品名', spec: '规格名', price: '拟活动价', coupon: '商家券',
    direct: '已扣券预计实收', cost: '进货价', pack: '另付包装', ship: '另付运费',
    fee: '另扣平台费', after: '预计售后', ad: '预计推广费', lo: '进货下限', hi: '进货上限',
    altName: '备用供货商', alt: '备用含运包成本', vendor: '常用供货商', code: '商家编码',
    act: '活动ID', item: '商品ID', line: '行号',
  };
  const aliases = {
    sku: ['规格ID', 'SKU编码', 'SKU编号', '规格编号', 'SKU ID', 'SKUID'],
    code: ['商家编码-规格', '商家编码(规格)', '商家编码-规格维度'], name: ['商品名称', '商品', '品名'], spec: ['规格名称', '规格', '商品规格'],
    price: ['活动价', '售价', '单价', '销售价'], coupon: ['优惠', '商家优惠', '商家优惠金额'],
    direct: ['预计实收', '商家实收', '实收', '券后金额', '预计商家实收'],
    cost: ['成本', '进价', '成本价', '到仓进价', '到仓单价', '进货成本', '单件成本', 'SKU成本'],
    ship: ['快递费', '运费', '快递', '另付快递'], pack: ['包装费', '包装', '另付包装费'],
    fee: ['平台费', '平台手续费', '手续费'], ad: ['推广', '推广费', '预计推广'],
    after: ['售后', '售后损耗', '售后预留', '预计售后损耗'],
    alt: ['备用成本', '备用含运成本'], altName: ['备用供应商'],
    vendor: ['供应商', '常用供应商', '供货商', '供应商名称', '供货商名称', '供应商ID', '供货商ID'],
    line: ['原行', '原行号'],
  };
  const textKeys = ['line', 'act', 'item', 'sku', 'code', 'name', 'spec', 'vendor', 'altName'];
  const amounts = ['price', 'coupon', 'direct', 'lo', 'hi', 'pack', 'ship', 'fee', 'after', 'ad', 'alt'];
  const columns = new Map();
  for (const key of Object.keys(labels)) {
    for (const title of [labels[key], ...(aliases[key] || [])]) columns.set(title.toUpperCase(), key);
  }
  const yuan = n => n == null ? '' : (n / 100).toFixed(2);
  const signed = n => (n > 0 ? '+' : '') + yuan(n);
  const range = (a, b, format = yuan) => a == null ? '—' : format(a) + (a === b ? '' : ' 至 ' + format(b));
  const invalidId = value => /^[+-]?(?:\d+\.?\d*|\.\d+)[Ee][+-]?\d+$/.test(value);
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
  const text = (s, max = 256) => typeof s === 'string' && s.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
  const isMoney = n => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= 9999999999999);
  const fixedKeys = (obj, names) => !!obj && typeof obj === 'object' && !Array.isArray(obj)
    && Object.keys(obj).length === names.length && names.every(n => has(obj, n));
  const keyOf = r => JSON.stringify([r.act, r.sku]);
  // 老快照沿用当时数值，单独提示曾经按列取价，不能标成新版已核实。
  const legacyQuote = r => /^成本库 · (进货|包装|运费)/.test(r.source);
  const rowKeys = [...textKeys, ...amounts, 'trial', 'source', 'links'];
  const initial = () => ({ snapshots: [] });
  const rowValid = r => (fixedKeys(r, rowKeys) || (fixedKeys(r, [...rowKeys, 'invalid'])
      && Array.isArray(r.invalid) && r.invalid.length > 0 && r.invalid.length <= amounts.length
      && r.invalid.every(k => amounts.includes(k) && r[k] === null)))
    && textKeys.every(k => text(r[k]) && r[k] === r[k].trim()) && !!r.line
    && [...amounts, 'trial'].every(k => isMoney(r[k]))
    && (r.trial === null || (r.trial > 0 && r.coupon !== null && r.trial >= r.coupon))
    && text(r.source, 1024) && Array.isArray(r.links) && r.links.every(x => text(x) && !!x);

  function valid(data) {
    if (!fixedKeys(data, ['snapshots']) || !Array.isArray(data.snapshots)) return false;
    const ids = new Set();
    return data.snapshots.every(s => {
      if (!fixedKeys(s, ['id', 'date', 'name', 'demo', 'rule', 'rows']) || !text(s.id, 128)
        || !/^[a-zA-Z0-9_-]+$/.test(s.id) || ids.has(s.id) || !text(s.date, 10)
        || !/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !Number.isFinite(Date.parse(s.date))
        || new Date(s.date).toISOString().slice(0,10) !== s.date || !text(s.name, 60) || !s.name.trim()
        || typeof s.demo !== 'boolean' || s.rule !== 'R0.2' || !Array.isArray(s.rows) || !s.rows.length) return false;
      ids.add(s.id);
      const lines = new Set();
      return s.rows.every(r => rowValid(r) && [r.line, ...r.links].every(line => {
        const key = JSON.stringify([r.act, line]);
        if (lines.has(key)) return false;
        lines.add(key);
        return true;
      }));
    });
  }

  // 只允许整组取价，或与同一份具名报价逐项核实后补缺。库里“常用 / 备选”是无名称时的占位。
  function matchCosts(r, product, cents) {
    const noCost = r.lo === null && r.hi === null;
    const empty = noCost && r.pack === null && r.ship === null;
    const complete = r.lo !== null && r.hi !== null && r.pack !== null && r.ship !== null;
    if (complete || r.invalid) return '导入表';
    if (!product || product.sku !== r.sku) return '成本库未匹配';
    const amount = v => v == null || v === '' ? null : cents(String(v));
    const cost = amount(product.cost), pack = amount(product.packing), ship = amount(product.shipping);
    if (!empty || r.vendor) {
      if (!r.vendor) return '未补齐 · 未填供货商，无法核对同源';
      if (!product.source || ['常用','备选'].includes(product.source)) return '未补齐 · 库中未标明供货商';
      if (r.vendor !== product.source) return '未补齐 · 表内供货商与库中所选报价不符';
      if ((!noCost && (r.lo === null || r.hi === null || r.lo !== cost || r.hi !== cost)) ||
          (r.ship !== null && r.ship !== ship) || (r.pack !== null && r.pack !== pack)) {
        return '未补齐 · 已填成本与库中报价不一致';
      }
    }
    const borrowed = [];
    if (noCost && cost !== null) { r.lo = r.hi = cost; borrowed.push('进货'); }
    if (r.pack === null && pack !== null) { r.pack = pack; borrowed.push('包装'); }
    if (r.ship === null && ship !== null) { r.ship = ship; borrowed.push('运费'); }
    if (!borrowed.length) return '未补齐 · 库中报价缺项';
    return '成本库 · ' + (empty ? '整组取价' : '同源补缺') + ' · ' + borrowed.join('、') + ' · ' +
      [product.source, product.updated].filter(Boolean).join(' ');
  }

  // 只保留核算列。示例批次与真实成本库隔离，快照打开时不再查库。
  function prepare(records, api, demo = false, unknown = []) {
    if (!records.length) throw Error('没有数据行，请连同表头一起粘贴。');
    const map = {};
    for (const title of Object.keys(records[0])) {
      const k = columns.get(title.trim().replace(/[（(]元(?:\/件)?[)）]$/, '').toUpperCase());
      if (!k) { unknown.push(title); continue; }
      if (map[k]) throw Error('“' + map[k] + '”和“' + title + '”含义重复，请只保留一列。');
      map[k] = title;
    }
    if ((!map.sku && !map.code) || (!map.price && !map.direct)) {
      throw Error('请包含 SKU（或规格ID、商家编码），以及拟活动价或已扣券预计实收。可先下载模板。');
    }
    const rows = [], seen = new Map(), lines = new Set();
    records.forEach((raw, i) => {
      const read = k => map[k] ? String(raw[map[k]] ?? '').trim() : '';
      const r = Object.fromEntries(textKeys.map(k => [k, read(k)]));
      r.line ||= String(i + 1);
      if (!map.sku) r.sku = r.code;
      const lineKey = JSON.stringify([r.act, r.line]);
      if (lines.has(lineKey)) throw Error('第 ' + (i + 1) + ' 条的行号重复，请核对或移除行号列。');
      lines.add(lineKey);
      function parseAmount(k, v) {
        if (!v) return null;
        const n = api.cents(v);
        if (n === null || !isMoney(n)) {
          // 异常值不当作空白回填，不把原始自由文本存入快照。
          (r.invalid ||= []).push(k === 'cost' ? 'lo' : k);
          return null;
        }
        return n;
      }
      for (const k of amounts) r[k] = parseAmount(k, read(k));
      if (read('cost')) {
        if (r.lo !== null || r.hi !== null) throw Error('第 ' + (i + 1) + ' 条请只填进货价或上下限中的一组。');
        r.lo = r.hi = parseAmount('cost', read('cost'));
      }
      const product = !demo && r.sku && !invalidId(r.sku) ? api.lookup(r.sku) : null;
      if (product && product.sku === r.sku && !r.invalid) {
        r.name ||= product.name || '';
        r.spec ||= product.spec || '';
      }
      r.source = demo ? '模拟表' : matchCosts(r, product, api.cents);
      r.trial = null;
      r.links = [];
      if (!rowValid(r)) throw Error('第 ' + (i + 1) + ' 条的文字过长或含异常字符，请检查。');
      const fingerprint = JSON.stringify({ ...r, line: '' });
      if (r.sku && !r.invalid && !invalidId(r.sku) && seen.has(fingerprint)) seen.get(fingerprint).links.push(r.line);
      else {
        seen.set(fingerprint, r);
        rows.push(r);
      }
    });
    return rows;
  }

  function evaluate(r, conflict = false) {
    const price = r.trial ?? r.price;
    const direct = r.trial === null ? r.direct : null;
    const calc = price !== null && r.coupon !== null ? price - r.coupon : null;
    const issues = [];
    if (r.invalid) issues.push(r.invalid.map(k => labels[k]).join('、') + '金额无效，须为非负数且最多两位小数');
    if (!r.sku) issues.push('缺 SKU');
    if (invalidId(r.sku) || invalidId(r.item)) issues.push('编号疑似失真');
    if (conflict) issues.push('同一 SKU 多行冲突');
    if (calc !== null && calc < 0) issues.push('商家券超过活动价');
    else if (direct !== null && calc !== null && calc !== direct) issues.push('实收与价券不符，券后应为 ' + yuan(calc));
    else if (direct === null && calc === null) issues.push(price === null ? '缺价格或实收' : '缺商家券，无券填 0');
    const net = issues.length ? null : direct ?? calc;
    const via = net === null ? '待核对' : direct === null ? '按固定券试算' : '直接采用';
    if (r.fee === null) issues.push('缺另扣平台费');
    const budget = net !== null && r.fee !== null ? net - r.fee - (r.after ?? 0) : null;
    const full = r.after !== null && r.ad !== null;
    const altSet = !!r.altName || r.alt !== null;
    const altBefore = budget !== null && r.alt !== null ? budget - r.alt : null;
    const altRest = altBefore === null ? null : altBefore - (r.ad ?? 0);
    const altStatus = !altSet ? '' : altRest === null ? '备用待核'
      : r.ad === null ? (altRest < 0 ? '备用投放前已亏' : '备用待核')
      : r.after === null ? (altRest < 0 ? '备用未计售后已亏' : '备用未计售后')
      : altRest < 0 ? '备用会亏' : '备用不亏';
    const altRisk = altSet && altStatus !== '备用不亏';
    if (r.ship === null) issues.push('缺运费');
    if (r.pack === null) issues.push('缺包装费');
    const base = !issues.length ? budget - r.ship - r.pack : null;
    const limit = base !== null && full && r.lo === null && r.hi === null ? base - r.ad : null;
    if (r.lo === null && r.hi === null) issues.push('缺进货价');
    else if (r.lo === null || r.hi === null) issues.push('进货区间不全');
    else if (r.lo > r.hi) issues.push('进货上下限颠倒');
    const ok = !issues.length;
    const before = ok ? base - r.hi : null, beforeMax = ok ? base - r.lo : null;
    const low = ok ? before - (r.ad ?? 0) : null, high = ok ? beforeMax - (r.ad ?? 0) : null;
    const status = !ok ? '待核对' : high < 0 ? '预计亏损' : low < 0 ? '可能亏损'
      : r.ad === null ? '待核对' : r.after === null ? '未计售后余量'
      : low === 0 ? '预计保本' : '预计有结余';
    const missing = !ok || !full || (altSet && r.alt === null);
    const loss = status === '预计亏损', possible = status === '可能亏损';
    const risk = loss || possible || missing || altRisk;
    const reasons = [...issues];
    if (r.source.startsWith('未补齐 · ')) reasons.unshift(r.source.slice('未补齐 · '.length) + '，请补齐同源成本');
    if (conflict) {
      const candidate = evaluate(r);
      if (candidate.full && candidate.low !== null) reasons.push('单独试算 ' + range(candidate.low,candidate.high,signed));
    }
    if (limit !== null) reasons.push(limit >= 0 ? '采购上限 ' + yuan(limit) : '进货为零仍差 ' + yuan(-limit));
    if (r.ad === null) reasons.push('推广未知');
    if (r.after === null) reasons.push('未计售后');
    if (ok && !full) reasons.push((r.ad === null ? '投放前 ' : '已知余量 ') + range(low, high, signed));
    if (ok && full && (loss || possible)) reasons.push((low === high ? '实收差 ' : '最差亏 ') + yuan(-low));
    if (ok && low === 0 && high > 0) reasons.push('最差保本');
    if (altRisk) reasons.push(altStatus + (altRest !== null && altRest < 0 ? ' ' + yuan(-altRest) : ''));
    if (r.links.length) reasons.push('重复原行 ' + r.links.slice(0,3).join('、') + (r.links.length > 3 ? ' 等 ' + r.links.length + ' 行' : ''));
    return {
      price, net, via, before, beforeMax, low, high, full, limit, status, risk, missing, possible, loss,
      altRest, altStatus, altRisk, altBefore, reason: reasons.join(' · '),
      minReceipt: ok && full ? net - high : null, maxReceipt: ok && full ? net - low : null,
    };
  }

  function analyze(rows) {
    const counts = new Map();
    for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) || 0) + 1);
    return rows.map((r, i) => {
      const conflict = !!r.sku && counts.get(keyOf(r)) > 1;
      return { i, r, conflict, ...evaluate(r, conflict) };
    });
  }

  function report(items, batchName, scope) {
    const num = n => n === null ? '' : n / 100;
    return [
      ['批次','范围','规则','活动ID','原行号','重复来源行','商品ID','SKU','商家编码','商品名','规格名','主状态','需关注','原因',
        '原活动价','拟活动价','商家券','原已扣券预计实收','采用实收','实收来源','常用供货商','进货下限','进货上限',
        '另付包装','另付运费','另扣平台费','预计售后','预计推广费','成本来源','结余下限','结余上限','保本实收下限','保本实收上限',
        '投放前余量下限','投放前余量上限','未计售后余量下限','未计售后余量上限','备用供货商','备用含运包成本','备用提示',
        '备用结余','备用投放前余量','备用未计售后余量','保本采购上限'],
      ...items.map(x => {
        const r = x.r, partial = r.ad !== null && r.after === null;
        return [batchName,scope,'R0.2',r.act,r.line,r.links.join('、'),r.item,r.sku,r.code,r.name,r.spec,x.status,x.risk ? '是' : '否',x.reason,
          num(r.price),num(x.price),num(r.coupon),num(r.direct),num(x.net),x.via,r.vendor,num(r.lo),num(r.hi),
          num(r.pack),num(r.ship),num(r.fee),num(r.after),num(r.ad),r.source,
          x.full ? num(x.low) : '',x.full ? num(x.high) : '',num(x.minReceipt),num(x.maxReceipt),
          num(x.before),num(x.beforeMax),partial ? num(x.low) : '',partial ? num(x.high) : '',r.altName,num(r.alt),x.altStatus,
          x.full ? num(x.altRest) : '',num(x.altBefore),partial ? num(x.altRest) : '',x.limit >= 0 ? num(x.limit) : ''];
      }),
    ];
  }

  function render(root, api) {
    const $ = selector => root.querySelector(selector);
    const esc = s => api.esc(String(s ?? ''));
    const btn = (action, title, cls = '', arg = '', extra = '') =>
      `<button type="button" class="${cls}" data-b="${action}" data-arg="${arg}" ${extra}>${title}</button>`;
    const sampleButtons = () => btn('sample','十行示例','','ten') + btn('sample','百行示例','','hundred');
    const filters = {
      all: ['全部', () => true], risk: ['需关注', x => x.risk], loss: ['预计亏损', x => x.loss],
      possible: ['可能亏损', x => x.possible], missing: ['待核', x => x.status === '待核对'],
      partial: ['未计售后', x => x.status === '未计售后余量'],
      gain: ['有结余', x => x.status === '预计有结余'], even: ['保本', x => x.status === '预计保本'],
      alt: ['备用风险', x => x.altRisk],
    };
    let rows = [], items = [], visible = [], history = [], name = '', demo = false;
    let filter = 'all', query = '', page = 0, pending = false, dirty = false, note = '';
    let editing = null, busy = false;
    const count = () => rows.reduce((n, r) => n + 1 + r.links.length, 0);
    const setDirty = v => { dirty = v; api.dirty(dirty || pending); };
    const pasteBox = () => `<div class="ds-form">
      <label class="ds-wide">带表头粘贴 · 每行一个规格
        <textarea data-paste rows="5" spellcheck="false" placeholder="从表格复制 SKU、活动价、商家券、进货价、包装、运费、平台费、售后、推广费等列"></textarea>
      </label></div>
      <div class="ds-tools b-buttons">
        ${btn('paste','开始核算','primary')}${btn('pick','导入文件')}
        ${btn('template','下载模板','link')}
      </div>
      <p class="b-error" role="alert" data-error></p>
      <p class="b-help">支持 Excel 首张表、CSV、TSV。每行一件一包，费用只填另扣金额。确认无此项填 0，未知留空。</p>
      <p class="b-help">已扣券实收直接采用，缺实收按活动价减固定商家券。进货、运费、包装全空时按 SKU 取整组报价。指定供货商或只填部分成本时，须与库中所选报价同名、同价才补缺。</p>`;
    const intro = () => `<div class="ds-panel b-start"><div>${pasteBox()}</div>
      <div class="b-samples"><h2>先看一批模拟数据</h2>
        <p>从单件亏损、费用缺项到换货源风险，点开一行即可试价。</p>
        <div class="ds-tools">${sampleButtons()}</div>
        <small>示例不查本店成本库，也不会覆盖快照。</small>
      </div></div>`;
    function draw() {
      root.innerHTML = `<div class="ds-title"><div><h1>批量核算</h1>
        <p>${rows.length ? esc(name) + ' · ' + count() + ' 个原行' + (dirty ? ' · 未保存' : ' · 快照副本') : '活动前查亏 · 每行试算一件，不回写店铺'}</p></div>
        <div class="ds-actions">${btn('list','批次快照' + (api.data.snapshots.length ? ' ' + api.data.snapshots.length : ''))}
        ${rows.length ? btn('import','新批次') + btn('save','保存快照','primary') : ''}</div></div>
        <input data-file type="file" accept=".csv,.tsv,.xlsx,.txt" hidden />
        ${!rows.length ? intro() : `<div class="ds-panel b-results">
          ${rows.some(legacyQuote) ? '<p class="b-error" role="alert">旧快照保留原金额，未重新核对货源。请核实进货、运费和包装同源后重新导入。</p>' : ''}
          <div class="ds-tools b-top"><input type="search" data-search class="ds-input" aria-label="搜索 SKU、商品或规格" placeholder="搜索 SKU、商品或规格" value="${esc(query)}"/>
          <span class="b-count" aria-live="polite"></span>
          ${btn('undo','撤销试价','', '', history.length ? '' : 'disabled')}
          ${btn('xlsx','导出筛选结果')}${btn('csv','CSV','link','','aria-label="导出筛选结果为 CSV"')}
          </div><div class="b-tags" role="group" aria-label="筛选风险"></div>
          <div class="b-status" role="status"></div><div class="b-body"></div>
          <p class="b-help">金额为元／件。按主状态筛选，备用风险单独提醒。未填推广或售后时只列余量。表内 SKU 与活动按输入试算，不校验外部主档。</p>
        </div>`}
        <dialog class="ds-dialog" aria-labelledby="batchTitle"></dialog>`;
      if (rows.length) update();
      const dlg = $('dialog');
      dlg.onclose = () => {
        if (!dlg.open) {
          editing = null;
          dlg.innerHTML = '';
          if (rows.length && pending) { pending = false; setDirty(dirty); }
        }
      };
    }
    function update() {
      items = analyze(rows);
      $('.b-tags').innerHTML = Object.entries(filters).map(([k, [title, match]]) =>
        btn('filter', title + ' <b>' + items.filter(match).length + '</b>', 'b-tag', k, 'aria-pressed="' + (k === filter) + '"')
      ).join('');
      display();
    }
    function display() {
      const q = query.trim().toLowerCase();
      visible = items.filter(x => filters[filter][1](x) &&
        (!q || [x.r.sku, x.r.name, x.r.spec, x.r.code, x.r.item, x.r.line, x.r.act, ...x.r.links].some(v => v.toLowerCase().includes(q))));
      $('.b-count').textContent = '显示 ' + visible.length + ' / ' + items.length + ' 行';
      $('.b-status').textContent = note;
      $('[data-b=undo]').disabled = !history.length;
      for (const key of ['xlsx', 'csv']) $('[data-b=' + key + ']').disabled = !visible.length;
      const pages = Math.ceil(visible.length / 100);
      page = Math.min(page, Math.max(0, pages - 1));
      $('.b-body').innerHTML = !visible.length ? `<div class="b-empty">${items.some(x => x.risk) ? '没有匹配的规格' : '本批暂无风险提醒'}${btn('clear','查看全部','link')}</div>` :
        `<div class="ds-scroll"><table class="ds-table"><thead><tr><th>原行</th><th>商品与 SKU</th><th class="num">活动价</th><th class="num">预计实收</th><th class="num">每件结余</th><th>判断与原因</th><th>操作</th></tr></thead>
        <tbody>${visible.slice(page * 100, page * 100 + 100).map(rowHtml).join('')}</tbody></table></div>
        ${pages > 1 ? `<div class="ds-tools b-paging">${btn('prev','上一页','','',page ? '' : 'disabled')}${page+1} / ${pages}${btn('next','下一页','','',page+1 === pages ? 'disabled' : '')}</div>` : ''}`;
    }
    function rowHtml(x) {
      const r = x.r;
      const style = x.loss ? 'b-red' : x.possible || x.missing || x.altRisk ? 'b-orange' : '';
      const main = x.full ? range(x.low, x.high, signed) : '—';
      return `<tr data-row="${x.i}" class="${r.trial !== null ? 'b-changed' : ''}">
        <td>${esc(r.line)}</td>
        <td class="b-name"><b>${esc([r.name, r.spec].filter(Boolean).join(' · ') || r.sku || '未识别规格')}</b>
          <small>${esc(r.sku || '缺 SKU')}${r.source.startsWith('成本库') ? ' · ' + (r.source === '成本库未匹配' ? '未匹配' : '成本库') : ''}</small></td>
        <td class="num" data-caption="活动价">${yuan(x.price) || '—'}${r.trial !== null ? '<small>已试价</small>' : ''}</td>
        <td class="num" data-caption="实收">${yuan(x.net) || '—'}${x.net !== null && x.via !== '直接采用' ? '<small>券后试算</small>' : ''}</td>
        <td class="num b-value ${x.loss ? 'ds-bad' : ''}" data-caption="每件结余">${main}</td>
        <td class="b-risk"><span class="b-pill ${style}">${x.status}</span>${x.reason ? '<small>' + esc(x.reason) + '</small>' : ''}</td>
        <td>${btn('edit','明细 / 试价','link',x.i,'aria-label="明细 / 试价 ' + esc(r.sku || r.line) + '"')}</td></tr>`;
    }
    function modal(title, body, target = '[data-b=cancel]') {
      const dlg = $('dialog');
      dlg.innerHTML = `<div class="b-heading"><h2 id="batchTitle">${esc(title)}</h2>${btn('cancel','关闭','plain')}</div>${body}`;
      if (!dlg.open) dlg.showModal();
      $(target)?.focus();
      dlg.scrollTop = 0;
    }
    const error = message => {
      const el = $('dialog[open] [data-error]') || $('[data-error]');
      if (el) { el.textContent = message; el.scrollIntoView({ block: 'nearest' }); }
      else api.toast(message);
    };
    const current = () => root.contains(mount);
    async function replace(next, title, isDemo, saved = false) {
      // 先核实再请用户决定是否替换。等待确认时其他窗口仍可能改价。
      const usesCatalog = !saved && !isDemo && next.some(r => r.source.startsWith('成本库 · '));
      if (usesCatalog) await api.assertFresh();
      if (!current()) return;
      if (dirty || (pending && (saved || isDemo))) {
        if (!await api.confirm('替换当前批次？','未保存的输入和试价会丢失。已保存的快照不变。','替换')) return;
        if (usesCatalog) await api.assertFresh();
      }
      if (!current()) return;
      $('dialog[open]')?.close();
      rows = next;
      name = title;
      demo = isDemo;
      query = note = '';
      history = [];
      page = 0;
      filter = 'all';
      pending = false;
      setDirty(!saved);
      draw();
      mount = $('[data-file]');
    }
    async function load(raw, mode) {
      const simulated = mode === 'ten' || mode === 'hundred';
      const ignored = [];
      const next = prepare(api.parse(raw), api, simulated, ignored);
      if (ignored.length && !await api.confirm('核对未识别列',
        '以下列不会参与核算或保存，请确认没有遗漏费用。' + ignored.slice(0,8).join('、').slice(0,220) +
        (ignored.length > 8 ? ' 等共 ' + ignored.length + ' 列' : ''), '忽略并继续')) return;
      return replace(next, simulated ? (mode === 'ten' ? '十行示例' : '百行示例') : '核算 ' + api.today(), simulated);
    }
    function edit(i) {
      const x = items[i], r = x.r;
      editing = i;
      const cost = range(r.lo, r.hi);
      const fields = [
        ['预计实收', (yuan(x.net) || '—') + ' · ' + x.via], ['固定商家券', yuan(r.coupon)],
        ['进货价', cost], ['运费 / 包装', (yuan(r.ship) || '—') + ' / ' + (yuan(r.pack) || '—')],
        ['另扣平台费', yuan(r.fee)], ['预计售后 / 推广', (yuan(r.after) || '未填') + ' / ' + (yuan(r.ad) || '未填')],
        ['投放前余量' + (r.after === null ? '（未计售后）' : ''), range(x.before,x.beforeMax,signed)],
        ['保本实收', range(x.minReceipt, x.maxReceipt)],
      ];
      if (x.altStatus) fields.push(['备用含运包成本',yuan(r.alt)], [x.altStatus, x.altRest === null ? '—' :
        (r.ad === null ? '投放前 ' : '') + (r.after === null ? '未计售后 ' : '') + signed(x.altRest)]);
      modal('第 ' + r.line + ' 行 · ' + (r.sku || '缺 SKU'), `<p class="b-identity">${esc([r.name,r.spec,r.act].filter(Boolean).join(' · '))}</p>
        ${legacyQuote(r) ? '<p class="b-error">旧快照试价沿用原成本，请先核实货源。</p>' : ''}
        <p class="b-help">原价 ${yuan(r.price) || '—'} · 原实收 ${yuan(r.direct) || '—'}。改价后按固定券重算，其他费用不变。</p>
        <div class="b-edit"><label>试算活动价（元／件）<input class="ds-input" data-price-edit inputmode="decimal" value="${yuan(x.price)}"></label>
          <div role="status" class="b-preview" data-preview></div></div>
        <div class="ds-actions">${btn('cancel','取消')}${btn('apply','仅应用到这一行','primary')}</div>
        <div class="b-breakdown">${fields.map(([k,v]) => '<div><span>' + esc(k) + '</span><b>' + esc(v || '—') + '</b></div>').join('')}</div>
        <p class="b-help">${r.vendor ? '表内供货商 · ' + esc(r.vendor) + '　' : ''}成本来源 · ${esc(r.source)}${r.links.length ? ' · 同值原行 ' + esc(r.links.join('、')) : ''}</p>`, '[data-price-edit]');
      $('[data-price-edit]').select();
      preview();
    }
    function preview() {
      const x = items[editing], r = x.r;
      const v = api.cents($('[data-price-edit]').value.trim());
      const issue = r.invalid ? '原行金额无效，请修正后重新导入。'
        : x.conflict || !r.sku || invalidId(r.sku) || invalidId(r.item) ? '请先核对来源行和编号。'
        : r.coupon === null ? '缺商家券金额，请在原表补齐后导入。'
        : !v || !isMoney(v) || v < r.coupon ? '请填大于零、不低于商家券的金额，最多两位小数。' : '';
      const trial = v === r.price ? null : v;
      const y = evaluate({ ...r, trial }, x.conflict);
      const previewing = !issue && trial !== r.trial;
      $('[data-preview]').textContent = issue || [(previewing ? '试算' : '') + '实收 ' + (yuan(y.net) || '—'), y.status,
        y.full && y.low !== null ? range(y.low,y.high,signed) : '',y.reason].filter(Boolean).join(' · ');
      $('.b-breakdown span').textContent = previewing ? '改前实收' : '预计实收';
      if (x.altStatus && previewing && y.altRest !== null && y.full) {
        $('[data-preview]').textContent += ' · 备用 ' + signed(y.altRest);
      }
      $('[data-b=apply]').disabled = !!issue || trial === r.trial;
      return issue ? undefined : trial;
    }
    function change(i, value, undo) {
      const r = rows[i];
      if (!undo) history.push({ i, old: r.trial });
      r.trial = value;
      note = (undo ? '已撤销' : '已更新') + ' · ' + r.sku + ' · 活动价 ' + (yuan(r.trial ?? r.price) || '—') + ' · ' + evaluate(r).status;
      setDirty(true);
      $('.ds-title p').textContent = name + ' · ' + count() + ' 个原行 · 未保存';
      const scroll = $('.ds-scroll')?.scrollTop || 0;
      update();
      if ($('.ds-scroll')) $('.ds-scroll').scrollTop = scroll;
      const target = $('[data-b=edit][data-arg="' + i + '"]') || (history.length ? $('[data-b=undo]') : $('[data-search]'));
      target.focus({preventScroll:true});
    }
    function showList() {
      const body = api.data.snapshots.map((s, i) => `<div class="b-saved">
        <div><strong>${esc(s.name)}</strong><small>${s.demo ? '模拟 · ' : ''}${esc(s.date)} · ${s.rows.length} 行 · ${s.rule}</small></div>
        <div class="ds-actions">${btn('remove','删除','danger',i)}${btn('open','打开副本','',i)}</div></div>`).join('');
      modal('批次快照', '<p class="b-help">仅当前店铺可见。打开时沿用当时的报价和试价，不重新匹配成本库。</p>' + (body || '<p>还没有保存批次。</p>'));
    }
    async function save() {
      const title = $('[data-name]').value.trim();
      if (!title) { error('请填批次名称'); $('[data-name]').focus(); return; }
      const snapshot = { id: api.uid(), name:title, date:api.today(), demo, rule:'R0.2', rows:structuredClone(rows) };
      const next = { snapshots:[snapshot, ...api.data.snapshots] };
      if (!valid(next)) { error('批次信息异常，请核对名称和输入。'); return; }
      if (!await api.save(next) || !current()) return;
      $('dialog').close();
      name = title;
      setDirty(false);
      note = '已保存快照 · ' + name;
      draw();
      mount = $('[data-file]');
      $('[data-b=list]').focus({preventScroll:true});
    }
    async function remove(index) {
      const snapshot = api.data.snapshots[index];
      if (!await api.confirm('删除批次快照？','将删除「' + snapshot.name + '」。当前试算不变，删除后无法找回。','删除')) return;
      const next = { snapshots:api.data.snapshots.filter(s => s.id !== snapshot.id) };
      if (!current() || !valid(next) || !await api.save(next) || !current()) return;
      setDirty(dirty || (!!rows.length && snapshot.name === name));
      if (rows.length && dirty) $('.ds-title p').textContent = name + ' · ' + count() + ' 个原行 · 未保存';
      $('[data-b=list]').textContent = '批次快照' + (next.snapshots.length ? ' ' + next.snapshots.length : '');
      showList();
    }
    async function action(b) {
      const arg = b.dataset.arg;
      switch (b.dataset.b) {
        case 'template': return api.download('批量核算模板.xlsx', [Object.values(labels)]);
        case 'paste': return load($('[data-paste]').value, 'paste');
        case 'pick': return $('[data-file]').click();
        case 'sample': return load(api.sample(arg), arg);
        case 'import': return modal('导入新批次', pasteBox() + '<div class="ds-tools b-buttons">' + sampleButtons() + '</div>', '[data-paste]');
        case 'cancel': return $('dialog').close();
        case 'clear': query = ''; $('[data-search]').value = ''; filter = 'all'; page = 0; update(); return;
        case 'filter':
          filter = arg; page = 0;
          for (const el of root.querySelectorAll('[data-b=filter]')) el.setAttribute('aria-pressed', String(el === b));
          display(); return;
        case 'next': case 'prev':
          page += b.dataset.b === 'next' ? 1 : -1;
          display(); $('.b-top').scrollIntoView({block:'nearest'}); return;
        case 'edit': return edit(Number(arg));
        case 'apply': {
          const value = preview();
          if (value === undefined || b.disabled) return;
          $('dialog').close();
          return change(editing, value, false);
        }
        case 'undo': {
          const last = history.pop();
          if (last) change(last.i, last.old, true);
          return;
        }
        case 'save': return modal('保存批次快照', `<div class="ds-form"><label class="ds-wide">批次名称<input data-name maxlength="60" value="${esc(name)}"></label></div>
          <p class="b-help">保存全部 ${items.length} 行，包括筛选隐藏的规格、当前试价和成本来源。原有快照保留。</p>
          <p data-error role="alert" class="b-error"></p><div class="ds-actions">${btn('cancel','取消')}${btn('commit','确认保存','primary')}</div>`, '[data-name]');
        case 'commit': return save();
        case 'list': return showList();
        case 'remove': return remove(Number(arg));
        case 'open': {
          const s = api.data.snapshots[Number(arg)];
          return replace(structuredClone(s.rows), s.name, s.demo, true);
        }
        case 'csv': case 'xlsx': {
          const scope = filters[filter][0] + (query.trim() ? ' · 搜索 ' + query.trim() : '');
          return api.download('人工核对表-' + api.today() + '-' + visible.length + '行.' + b.dataset.b, report(visible, name, scope));
        }
      }
    }
    async function run(task) {
      if (busy) return;
      busy = true;
      try { await task(); }
      catch (e) { if (current()) error(e.message || '处理失败，请检查输入。'); }
      finally { busy = false; }
    }
    root.onclick = e => {
      const b = e.target.closest('button[data-b]');
      if (b && !b.disabled) run(() => action(b));
    };
    root.oninput = e => {
      if (e.target.matches('[data-search]')) { query = e.target.value; page = 0; display(); }
      if (e.target.matches('[data-price-edit]')) preview();
      if (e.target.matches('[data-paste]')) { pending = !!e.target.value; setDirty(dirty); }
    };
    root.onchange = e => {
      if (!e.target.matches('[data-file]')) return;
      const file = e.target.files[0];
      e.target.value = '';
      if (file) run(async () => {
        const raw = await api.read(file);
        if (current() && (!rows.length || $('dialog[open] [data-paste]'))) {
          if (pending && !await api.confirm('替换粘贴内容？','读取文件后将使用文件中的数据。','使用文件')) return;
          await load(raw, 'file');
        }
      });
    };
    draw();
    let mount = $('[data-file]');
  }
  window.DS.register('batch', { initial, valid, prepare, analyze, report, render });
})();
