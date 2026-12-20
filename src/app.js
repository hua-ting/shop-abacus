(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const text = (id, value) => {
    $(id).textContent = value;
  };
  const show = (id, yes) => {
    $(id).hidden = !yes;
  };
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s],
    );
  const icon = (name) => '<i aria-hidden="true">' + (icons[name] || '') + '</i>';
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icons[el.dataset.icon];
    el.setAttribute('aria-hidden', 'true');
  });
  const fields =
    'price qty orders coupon sku cost zone shipping packing weight feeMode feeRate adMode afterMode ad roi after returnRate loss'.split(
      ' ',
    );
  const labels = {
    price: '售价',
    qty: '每笔件数',
    orders: '订单笔数',
    coupon: '商家优惠',
    cost: '到仓进价',
    shipping: '运费',
    packing: '包装费',
    feeRate: '费率',
    feeMode: '手续费',
    weight: '计费重量',
    roi: '投产比',
    ad: '推广费',
    after: '售后损耗',
    returnRate: '退货率',
    loss: '退货净损失',
  };
  const C = ProfitEngine.calculate;
  const fmt = (n, d = 2) => n.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (n) => (n < 0 ? '−' : '') + '¥' + fmt(Math.abs(n));
  const cents = (s) => (/^\d{1,6}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null);
  const weight = (s) =>
    /^\d{1,5}(\.\d{1,3})?$/.test(s) && Number(s) > 0 ? Math.round(Number(s) * 1000) : null;
  const canSpendCent = (r, orders) => Math.round(r.beforeAd * 100) >= orders;
  function roiWarning(r, orders) {
    if (!r?.ok || r.safeRoi === null || r.safeRoi <= 999999) return '';
    const threshold = canSpendCent(r, orders) ? '' : ' ' + fmt(r.safeRoi) + ' 倍';
    return '<p class="caution">保本投产比' + threshold + '超出可填范围，上限为 999999 倍。</p>';
  }
  let key = 'local-order-margin:v1';
  const form = $('form');
  const demo = () => ({
    price: '38.00',
    qty: '1',
    orders: '50',
    cost: '29.00',
    shipping: '2.90',
    packing: '0',
    combined: true,
    coupon: '0',
    couponPolicy: 'explicit',
    sku: '商品甲 · 单件装',
    zone: 'manual',
    weight: '',
    feeRate: '0.8',
    feeMode: 'per',
    adMode: 'unknown',
    afterMode: 'unknown',
    pricing: 'promo',
    otherPrice: '',
    manual: '2.90',
    zones: [],
    demo: true,
  });
  const empty = () => ({
    ...demo(),
    price: '',
    coupon: '',
    orders: '1',
    cost: '',
    packing: '',
    shipping: '',
    combined: false,
    manual: '',
    sku: '',
    pricing: 'regular',
    feeMode: 'unknown',
    demo: false,
  });
  let state,
    confirmedZones,
    checkShip = false,
    checkCoupon = false,
    timer,
    dirty = false;
  function notify(s, target) {
    clearTimeout(timer);
    text('toast', s);
    $('toast').classList.remove('above');
    show('toast', true);
    if (target && target.getBoundingClientRect().bottom + 12 > $('toast').getBoundingClientRect().top)
      $('toast').classList.add('above');
    timer = setTimeout(() => show('toast', false), 2800);
  }
  function open(title, html) {
    $('content').onclick = null;
    text('modalTitle', title);
    $('content').innerHTML = html;
    if (!$('modal').open) $('modal').showModal();
    $('modal').scrollTop = 0;
  }
  function close() {
    $('modal').close();
  }
  $('close').onclick = close;
  $('modal').addEventListener('click', (e) => {
    const b = $('modal').getBoundingClientRect();
    if (
      e.target === $('modal') &&
      (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    )
      close();
  });
  function areaName() {
    return state.zone === 'manual'
      ? '手填运费'
      : state.zone === 'max'
        ? '按表内最高运费估算'
        : state.zones[+state.zone]?.name || '未选择';
  }
  function shippingFor(z) {
    if (z.type === 'fixed') return cents(z.base);
    const w = weight(state.weight);
    if (!w) return null;
    return cents(z.base) + Math.ceil(Math.max(0, w - weight(z.first)) / weight(z.step)) * cents(z.extra);
  }
  function fillZones() {
    $('zone').innerHTML =
      '<option value="manual">手动填写</option>' +
      (state.zones.length ? '<option value="max">地区未定，取表内最高</option>' : '') +
      state.zones.map((z, i) => '<option value="' + i + '">' + esc(z.name) + '</option>').join('') +
      '<option value="new">＋ 添加地区报价</option>';
    $('zone').value = state.zone;
  }
  function restore(s) {
    clearTimeout(timer);
    show('toast', false);
    state = structuredClone(s);
    confirmedZones = structuredClone(state.zones);
    // 0.1 的零优惠可能来自默认值或价型间复制。仅在工作副本中要求重新填写。
    if (state.couponPolicy !== 'explicit') {
      let needsCoupon = false;
      for (const name of ['coupon', 'otherCoupon']) {
        const value = state[name];
        if (value != null && Number(value) === 0 && String(value).trim() !== '') {
          state[name] = '';
          needsCoupon = true;
        }
      }
      state.couponPolicy = 'explicit';
      if (needsCoupon) notify('旧方案中的零优惠需重新填写，原方案已保留');
    }
    checkShip = checkCoupon = false;
    dirty = false;
    fillZones();
    for (const k of fields) $(k).value = state[k] ?? '';
    $('combined').checked = state.combined;
    render();
  }
  function current() {
    const input = { ...state, packing: state.combined ? '0' : state.packing };
    return input;
  }
  function update() {
    show('example', state.demo);
    text('example', state.adjusted ? '示例已调整' : '示例数据');
    document
      .querySelectorAll('[data-price]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.price === state.pricing)));
    text(
      'priceLabel',
      state.feeMode === 'included'
        ? '扣费后金额 / 件'
        : state.pricing === 'promo'
          ? '活动价 / 件'
          : '日常售价 / 件',
    );
    text(
      'couponHelp',
      '仅填还需另扣的商家优惠，无优惠或已扣过填 0。' +
        (state.otherPrice != null && state.otherPrice !== '' ? '两种价格分别记优惠，其他条件共用。' : ''),
    );
    const selection =
      state.zone === 'manual' ? [] : state.zone === 'max' ? state.zones : [state.zones[+state.zone]];
    const weighed = selection.some((z) => z?.type === 'weight');
    show('weightLabel', weighed);
    const rates = selection.map(shippingFor);
    const high = rates.length && !rates.includes(null) ? Math.max(...rates) : null;
    const chosen = selection[rates.indexOf(high)];
    state.shipping = selection.length ? (high === null ? '' : (high / 100).toFixed(2)) : state.manual;
    if ($('shipping').value !== state.shipping) $('shipping').value = state.shipping;
    $('shipping').readOnly = !!selection.length;
    show('packLabel', !state.combined);
    text('shipLabel', state.combined ? '运包合计 / 笔' : '快递费 / 笔');
    $('shipFields').classList.toggle('single', state.combined && !weighed);
    text(
      'shipHint',
      weighed && !weight(state.weight)
        ? '输入整包重量后核算运费'
        : state.zone === 'max'
          ? '表内最高 · ' + (chosen?.name || '待核对')
          : state.combined
            ? '包装不再另扣'
            : '多件同包只扣一次',
    );
    show('feeLabel', state.feeMode !== 'included');
    text(
      'feeNotice',
      {
        included: '请核对两种价格是否均已扣费。倍数按扣费后金额估算，需与推广归因口径核对。',
        unknown: '信息齐全后可比较三种情景，请按账单确认。',
        total: '按全部订单的券后总额计费，最后四舍五入到分。',
        per:
          '按每笔券后金额计费，四舍五入到分。' +
          (Number(state.feeRate) === 0.8 ? '0.8% 为示例费率，可改。' : ''),
      }[state.feeMode],
    );
    show('adFields', ['roi', 'fixed'].includes(state.adMode));
    show('adLabel', state.adMode === 'fixed');
    show('roiLabel', state.adMode === 'roi');
    show('afterFields', ['rate', 'fixed'].includes(state.afterMode));
    show('afterLabel', state.afterMode === 'fixed');
    for (const k of ['returnLabel', 'lossLabel', 'afterNote']) show(k, state.afterMode === 'rate');
    show('recheck', checkShip || checkCoupon);
    text(
      'recheckText',
      [checkShip ? '请核对整包重量、运费及是否含包装' : '', checkCoupon ? '请确认当前优惠仍适用' : '']
        .filter(Boolean)
        .join('。'),
    );
    return weighed && !weight(state.weight);
  }
  function checked() {
    const r = C(current());
    if (state.zone !== 'manual' && state.shipping === '') {
      delete r.errors.shipping;
      r.errors.weight = '请输入大于 0 的整包重量，最多三位小数';
      r.ok = false;
    }
    if (checkShip || checkCoupon) {
      r.ok = false;
      r.errors.confirmCheck = '请核对费用后继续';
    }
    return r;
  }
  function render() {
    update();
    const v = current(),
      r = checked(),
      orders = +state.orders;
    fields.forEach((k) => $(k).setAttribute('aria-invalid', String(!!r.errors[k] && k !== 'feeMode')));
    const summary = $('summary'),
      details = $('details');
    summary.className = 'summary';
    const partial = [
      state.adMode === 'unknown' ? '推广' : '',
      state.afterMode === 'unknown' ? '售后' : '',
    ].filter(Boolean);
    const lead = partial.length ? '未计' + partial.join('、') : '已计推广和售后';
    const basis = esc(areaName()) + ' · 每笔 ' + esc(state.qty) + ' 件 × ' + esc(state.orders) + ' 笔';
    if (!r.ok) {
      const scenarios = ['per', 'total', 'included'].map((feeMode) => C({ ...v, feeMode }));
      const canCompare =
        state.feeMode === 'unknown' && !checkShip && !checkCoupon && scenarios.every((x) => x.ok);
      const errors = { ...r.errors };
      if (state.feeMode === 'unknown' && scenarios[0].errors.feeRate)
        errors.feeRate = scenarios[0].errors.feeRate;
      const items = Object.entries(errors)
        .map(
          ([k, x]) =>
            '<button class="plain" data-focus="' +
            k +
            '">' +
            esc((labels[k] ? labels[k] + ' · ' : '') + x) +
            icon('arrow-right') +
            '</button>',
        )
        .join('');
      const onlyAdMissing =
        !checkShip && !checkCoupon && Object.keys(errors).every((k) => k === 'ad' || k === 'roi');
      const baseline = onlyAdMissing ? C({ ...v, adMode: 'unknown' }) : null;
      const info = baseline?.ok
        ? '按当前输入，整批投放前' +
          (baseline.beforeAd >= 0 ? '余 ' : '差 ') +
          money(Math.abs(baseline.beforeAd)) +
          '，' +
          (!canSpendCent(baseline, orders) || baseline.safeRoi === null
            ? '无整分投放空间'
            : '保本投产比约 ' + fmt(baseline.safeRoi) + ' 倍') +
          (state.afterMode === 'unknown' ? '（未计售后）' : '')
        : '不会沿用上一次试算的结果';
      summary.innerHTML =
        '<h2>' +
        icon('calculator') +
        (canCompare ? '平台费待核对' : baseline?.ok ? '推广费待补全' : '补全信息后试算') +
        '</h2><div class="meta">' +
        info +
        '</div>' +
        roiWarning(baseline, orders);
      details.innerHTML = canCompare
        ? '<h2>按不同扣费方式比较</h2><p class="note">下方为整批余量，' +
          lead +
          '。选择符合实际的方式继续。</p>' +
          scenarios
            .map(
              (o, i) =>
                '<button class="scenario" data-fee="' +
                ['per', 'total', 'included'][i] +
                '">' +
                ['逐笔扣费', '汇总扣费', '金额已扣费'][i] +
                '<strong>' +
                money(o.profit) +
                '</strong></button>',
            )
            .join('')
        : '<div class="invalid">' + items + '</div>';
      return;
    }
    const avg = r.profit / orders,
      neg = r.profit < 0;
    const displayed = avg !== 0 && Math.abs(avg) < 0.005 ? '不足 0.01' : fmt(Math.abs(avg));
    const approximate = Math.round(r.profit * 100) % orders !== 0;
    const label =
      (approximate ? '平均' : '') +
      '每笔' +
      (neg
        ? partial.length
          ? '已知缺口'
          : '预计亏损'
        : partial.length
          ? '账面余量'
          : r.profit === 0
            ? '恰好保本'
            : '预计利润');
    const badge = neg ? '亏损风险' : partial.length ? lead : '费用已填';
    if (neg) summary.classList.add('negative');
    const safe = r.safeRoi,
      cap = Number(BigInt(Math.round(r.beforeAd * 100)) / BigInt(orders)) / 100;
    const advert =
      safe === null
        ? r.beforeAd <= 0
          ? '无投放空间'
          : '无有效收入'
        : !canSpendCent(r, orders)
          ? '不足 1 分 / 笔'
          : fmt(safe) + ' 倍';
    const info =
      state.afterMode === 'unknown' ? '未计售后' : state.afterMode === 'rate' ? '已按退货率预留' : '已计售后';
    summary.innerHTML =
      '<div class="pair"><h2>' +
      label +
      '</h2><span class="badge ' +
      (neg ? 'loss' : partial.length ? '' : 'good') +
      '">' +
      badge +
      '</span></div>' +
      '<div class="heroNum ' +
      (neg ? 'bad' : '') +
      '"><b>' +
      (neg ? '−' : '') +
      '¥</b>' +
      displayed +
      '</div>' +
      '<div class="meta">' +
      basis +
      '，共 ' +
      fmt(orders * Number(state.qty), 0) +
      ' 件</div>' +
      '<div class="numbers"><div><div class="totalLabel">' +
      orders +
      ' 笔' +
      (partial.length ? '合计余量' : '预计合计') +
      '</div><strong>' +
      money(r.profit) +
      '</strong></div><div><div class="totalLabel">保本投产比' +
      (state.afterMode === 'unknown' ? ' · 未计售后' : '') +
      '</div><strong>' +
      advert +
      '</strong></div></div>' +
      roiWarning(r, orders) +
      (neg && partial.length
        ? '<div class="badline">' + lead + '，已有缺口。请先核对售价和费用。</div>'
        : '') +
      (approximate ? '<p class="note">每笔为均值近似数，合计按实际取分方式计算。</p>' : '');
    const pieces = [
      ['进货', r.purchase, '#354ec1'],
      [state.combined ? '运包合计' : '快递', r.shipping, '#8093e1'],
      ...(!state.combined ? [['包装', r.packing, '#b4bfea']] : []),
      ['平台手续费', r.fee, '#8996aa'],
      ['推广费', r.ad, '#945bb4'],
      ['售后损耗', r.after, '#c69244'],
    ];
    const bar = [...pieces, ['余量', Math.max(0, r.profit), '#22a38b']].filter((x) => x[1] > 0);
    const line = (a, b, c = '', cls = '') =>
      '<div class="feeLine ' +
      cls +
      '"><span>' +
      (c ? '<i class="swatch" style="background:' + c + '"></i>' : '') +
      a +
      '</span><strong class="' +
      (cls === 'total' && neg ? 'bad' : '') +
      '">' +
      b +
      '</strong></div>';
    let html =
      '<div class="row"><h2>整批收支明细</h2><span class="muted">单位 · 元</span></div>' +
      (bar.length
        ? '<div class="bar" aria-hidden="true">' +
          bar.map((x) => '<i style="background:' + x[2] + ';flex-grow:' + Math.round(x[1] * 100) + '"></i>').join('') +
          '</div>'
        : '') +
      line(state.feeMode === 'included' ? '已扣费金额' : '商品金额', fmt(r.gross)) +
      (+state.coupon > 0 ? line('商家优惠', '−' + fmt(r.gross - r.net)) + line('券后金额', fmt(r.net)) : '') +
      pieces
        .map(([a, b, c]) =>
          line(
            a,
            b === null
              ? '未估算'
              : a === '平台手续费' && state.feeMode === 'included'
                ? '已扣，不另计'
                : (b > 0 ? '−' : '') + fmt(b),
            c,
          ),
        )
        .join('') +
      line(
        partial.length ? '已知费用后余量' : '预计账面利润',
        money(r.profit),
        neg ? '#b02d29' : '#22a38b',
        'total',
      );
    if (r.margin !== null) html += line('预计利润率', fmt(r.margin) + '%');
    const maxText =
      r.beforeAd < 0
        ? '投放前整批已差 ' + money(-r.beforeAd) + '，暂时没有可用推广预算。'
        : r.beforeAd === 0
          ? '投放前恰好保本，推广空间为 0。'
          : cap === 0
            ? '每笔投放前平均不足 1 分，按每笔 0.01 元投放也会亏损。'
            : '在当前条件下，每笔推广最多可花 <strong>' + money(cap) + '</strong>。';
    html +=
      '<div class="footNote">' +
      info +
      '。' +
      maxText +
      (cap > 0 && r.safeRoi !== r.breakEvenRoi
        ? ' 公式值 ' + fmt(r.breakEvenRoi) + ' 倍，已上调到逐笔取分后可保本的倍数。'
        : '') +
      '</div>';
    if (state.feeMode === 'included') html += '<p class="caution">保本投产比按已扣费金额估算。</p>';
    if (state.otherPrice) {
      const other = C({ ...v, price: state.otherPrice, coupon: state.otherCoupon });
      if (other.ok && !state.otherCheck)
        html +=
          '<div class="compare">对比' +
          (state.pricing === 'promo' ? '日常价' : '活动价') +
          ' ' +
          money(+state.otherPrice) +
          '（每笔优惠 ' +
          money(Number(state.otherCoupon)) +
          '），整批' +
          (r.profit >= other.profit ? '增加 ' : '减少 ') +
          '<b>' +
          money(Math.abs(r.profit - other.profit)) +
          '</b></div>';
      else html += '<div class="compare">另一组售价或优惠待核对，暂不比较。</div>';
    }
    if (state.zones.length) {
      const entries = state.zones
        .map((z) => {
          const rate = shippingFor(z);
          const o = rate === null ? null : C({ ...v, shipping: (rate / 100).toFixed(2) });
          return line(esc(z.name), o?.ok ? money(o.profit) : '待核对重量或报价');
        })
        .join('');
      html +=
        '<div class="footNote"><h3>换地区后 · 整批' +
        (partial.length ? '余量' : '利润') +
        '</h3>' +
        entries +
        '</div>';
    }
    details.innerHTML = html;
  }
  function change(e) {
    show('toast', false);
    const el = e.target,
      k = el.id;
    if (k === 'zone' && el.value === 'new') {
      el.value = state.zone;
      zoneEditor();
      return;
    }
    if (!fields.includes(k) && k !== 'combined') return;
    if (k === 'shipping' && state.zone === 'manual') state.manual = el.value;
    if (k === 'combined') {
      state.combined = el.checked;
      if (!state.combined && state.packing === '0') state.packing = $('packing').value = '';
      checkShip = checkShip || state.shipping !== '';
    } else state[k] = el.value;
    if (k === 'qty' && state.shipping !== '') checkShip = true;
    if (k === 'qty' && Number(state.otherCoupon) > 0) state.otherCheck = true;
    if (['price', 'qty'].includes(k) && Number(state.coupon) > 0) checkCoupon = true;
    if (k === 'coupon') checkCoupon = false;
    if (k === 'zone' && state.combined) checkShip = true;
    state.adjusted = dirty = true;
    render();
  }
  form.addEventListener('input', (e) => {
    if (e.target.tagName !== 'SELECT' && e.target.type !== 'checkbox') change(e);
  });
  form.addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') change(e);
  });
  form.onsubmit = (e) => e.preventDefault();
  $('confirmCheck').onclick = () => {
    show('toast', false);
    checkShip = checkCoupon = false;
    render();
  };
  $('modes').onclick = (e) => {
    const mode = e.target.closest('button')?.dataset.price;
    if (!mode || mode === state.pricing) return;
    const firstSwitch = state.otherCoupon === undefined && !state.otherPrice;
    [state.price, state.otherPrice] = [firstSwitch ? state.price : state.otherPrice, state.price];
    [state.coupon, state.otherCoupon] = [state.otherCoupon ?? '', state.coupon];
    [checkCoupon, state.otherCheck] = [!!state.otherCheck, checkCoupon];
    state.pricing = mode;
    $('price').value = state.price;
    $('coupon').value = state.coupon;
    state.adjusted = dirty = true;
    render();
    $('price').select();
  };
  $('details').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.focus) {
      $(b.dataset.focus)?.focus();
      return;
    }
    if (b.dataset.fee) {
      $('feeMode').value = b.dataset.fee;
      change({ target: $('feeMode') });
    }
  };
  function ask(title, msg, go, word = '继续') {
    open(
      title,
      '<p>' +
        esc(msg) +
        '</p><div class="actions"><button id="cancel">取消</button><button class="primary" id="proceed">' +
        word +
        '</button></div>',
    );
    $('cancel').onclick = close;
    // 从列表进入确认时复用了已打开的弹窗，需要重新安放焦点。
    $('cancel').focus();
    $('proceed').onclick = () => {
      close();
      go();
    };
  }
  function reset(s) {
    const fn = () => {
      close();
      restore(s);
      window.scrollTo({ top: 0 });
    };
    if (dirty) ask('替换当前试算？', '将放弃未保存的修改，包括地区报价的增删和调整。要保留这些修改，请先保存方案。', fn);
    else fn();
  }
  $('demo').onclick = () => reset(demo());
  $('empty').onclick = () => {
    const v = empty();
    // 新建只能继承上次载入或成功保存的报价，不能带入即将放弃的编辑。
    v.zones = structuredClone(confirmedZones);
    reset(v);
  };
  function validSnapshot(x) {
    const s = x?.state;
    if (typeof x?.name !== 'string' || !Number.isFinite(x.amount) || !s || !Array.isArray(s.zones))
      return false;
    if (!['manual', 'max'].includes(s.zone) && !s.zones[Number(s.zone)]) return false;
    return s.zones.every(
      (z) =>
        typeof z?.name === 'string' &&
        cents(z.base) !== null &&
        (z.type === 'fixed' ||
          (z.type === 'weight' && weight(z.first) && weight(z.step) && cents(z.extra) !== null)),
    );
  }
  function getSaved() {
    try {
      const a = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(a) && a.every(validSnapshot)) return a;
    } catch {}
    return null;
  }
  function countSaved() {
    const n = getSaved()?.length;
    text('savedN', n ? String(n) : '');
  }
  function writeSaved(a) {
    try {
      localStorage.setItem(key, JSON.stringify(a));
      countSaved();
      return true;
    } catch {
      open('本机保存失败', '<p>当前浏览器可能限制了本地存储。输入还保留在当前页面，未写入方案。</p>');
      return false;
    }
  }
  $('save').onclick = () => {
    const r = checked();
    if (!r.ok) {
      // 按页面顺序定位，避免窄屏用户需要往返翻找结果区的错误列表。
      const field = Array.from(form.elements).find(
        (el) => Object.hasOwn(r.errors, el.id) && el.getClientRects().length,
      );
      if (!field) return notify('请先完成费用核对并修正输入');
      const target = field.id === 'shipping' && field.readOnly ? $('zone') : field;
      const message = field.id === 'confirmCheck'
        ? '费用核对 · ' + $('recheckText').textContent
        : '填写 · ' + (labels[field.id] || '输入') + ' · ' + r.errors[field.id];
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      notify('请先完成' + message, target);
      return;
    }
    open(
      '保存为新方案',
      '<label>方案名称<span class="field"><input id="saveName" maxlength="48" required aria-describedby="saveError" value="' +
        esc(state.sku || '试算 · ' + areaName()) +
        '"></span></label><div class="badline" id="saveError" role="status" hidden></div><p class="note">只存到这台电脑当前浏览器的本地空间。移动文件、切换浏览器或清理数据后可能无法找回。不要填写订单号或个人信息。</p><div class="actions"><button id="cancel">取消</button><button class="primary" id="proceed">保存到本机</button></div>',
    );
    $('cancel').onclick = close;
    $('saveName').select();
    $('saveName').oninput = () => {
      if ($('saveName').value.trim()) {
        $('saveName').removeAttribute('aria-invalid');
        show('saveError', false);
      }
    };
    $('proceed').onclick = () => {
      const name = $('saveName').value.trim();
      if (!name) {
        $('saveName').setAttribute('aria-invalid', 'true');
        text('saveError', '请填写方案名称，不能只填空格。');
        show('saveError', true);
        $('saveName').focus();
        return;
      }
      const a = getSaved();
      if (!a) {
        open('暂时无法读取本机方案', '<p>未覆盖原数据。请检查浏览器存储权限。</p>');
        return;
      }
      a.unshift({
        name,
        time: new Date().toLocaleString('zh-CN', { hour12: false }),
        state,
        amount: r.profit,
        partial: r.ad === null || r.after === null,
      });
      if (writeSaved(a)) {
        confirmedZones = structuredClone(state.zones);
        close();
        dirty = false;
        notify('已保存，可在“我的方案”中打开');
      }
    };
  };
  function shelf() {
    const all = getSaved();
    open(
      '我的方案',
      all?.length
        ? '<p class="note">打开副本继续试算，原方案保留。仅当前浏览器可见。</p>' +
            all
              .map(
                (x, i) =>
                  '<div class="entry"><h3>' +
                  esc(x.name) +
                  '</h3><p class="note">' +
                  esc(x.time) +
                  ' · ' +
                  esc(x.state.orders) +
                  ' 笔 · ' +
                  (x.partial ? '已知余量' : '预计利润') +
                  ' ' +
                  money(x.amount) +
                  '</p><div class="actions"><button class="danger" data-del="' +
                  i +
                  '">删除</button><button data-open="' +
                  i +
                  '">打开副本</button></div></div>',
              )
              .join('')
        : all
          ? '<p>还没有保存的方案。</p><p class="note">填写完一组数值后，点击“保存方案”即可在本机留存，包括地区报价。</p>'
          : '<p>浏览器存储不可用，仍可在本页试算。</p>',
    );
    $('content').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.open !== undefined) {
        $('content').onclick = null;
        reset(all[+b.dataset.open].state);
      }
      if (b.dataset.del !== undefined) {
        const i = +b.dataset.del;
        $('content').onclick = null;
        ask(
          '删除方案？',
          '将删除“' + all[i].name + '”。这不会改变页面里的试算数据。',
          () => {
            const current = getSaved();
            if (JSON.stringify(all) !== JSON.stringify(current)) {
              notify('列表已变化，请重新核对');
              shelf();
              return;
            }
            all.splice(i, 1);
            if (writeSaved(all)) shelf();
          },
          '确认删除',
        );
      }
    };
  }
  $('saved').onclick = shelf;
  function zoneEditor(edit = -1) {
    const list = state.zones,
      z = list[edit] || { name: '', type: 'fixed', base: '', first: '1', step: '1', extra: '' };
    open(
      '地区运费表',
      '<p class="note">填自己的快递报价。每项按一笔一包计算，名称可含快递商。所有报价应统一是否含包装费。</p>' +
        list
          .map(
            (x, i) =>
              '<div class="entry"><div class="row"><div><b>' +
              esc(x.name) +
              '</b><br><small>' +
              (x.type === 'weight'
                ? '首 ' +
                  esc(x.first) +
                  ' kg ' +
                  money(+x.base) +
                  '，每续 ' +
                  esc(x.step) +
                  ' kg 加 ' +
                  money(+x.extra)
                : money(+x.base) + ' / 笔') +
              '</small></div><div class="tools"><button data-use="' +
              i +
              '">使用</button><button data-change="' +
              i +
              '" class="plain iconOnly" aria-label="编辑地区">' +
              icon('edit') +
              '</button><button data-drop="' +
              i +
              '" class="plain iconOnly danger" aria-label="移除地区">' +
              icon('trash') +
              '</button></div></div></div>',
          )
          .join('') +
        '<h3>' +
        (edit < 0 ? '添加地区报价' : '编辑地区报价') +
        '</h3><div class="grid two">' +
        '<label>地区 / 快递商<span class="field"><input id="zName" maxlength="18" placeholder="如 华东 · 快递甲" value="' +
        esc(z.name) +
        '"></span></label>' +
        '<label>计费方式<select id="zType"><option value="fixed">固定金额</option><option value="weight">首重与续重</option></select></label>' +
        '<label><span id="rateTitle"></span><span class="field"><input id="zBase" inputmode="decimal" value="' +
        esc(z.base) +
        '"></span></label>' +
        [
          ['zFirst', '首重（kg）', z.first],
          ['zStep', '续重单位（kg）', z.step],
          ['zExtra', '每单位续费（元）', z.extra],
        ]
          .map(
            ([id, title, value]) =>
              '<label class="weighted">' +
              title +
              '<span class="field"><input id="' +
              id +
              '" inputmode="decimal" value="' +
              esc(value) +
              '"></span></label>',
          )
          .join('') +
        '</div><div class="badline" role="status" id="zErr"></div><p class="note" id="zHelp">超首重的部分按续重单位向上取整。偏远附加费可并入首费。</p><div class="actions"><button id="cancel">取消</button><button class="primary" id="zApply">应用到试算</button></div>',
    );
    $('zType').value = z.type;
    const refresh = () => {
      const weighted = $('zType').value === 'weight';
      text('rateTitle', weighted ? '首重费用（元）' : '每笔费用（元）');
      show('zHelp', weighted);
      document.querySelectorAll('.weighted').forEach((el) => (el.hidden = !weighted));
    };
    refresh();
    $('zType').onchange = refresh;
    const apply = (i) => {
      close();
      fillZones();
      $('zone').value = String(i);
      change({ target: $('zone') });
    };
    $('content')
      .querySelectorAll('[data-use]')
      .forEach((b) => (b.onclick = () => apply(b.dataset.use)));
    $('content')
      .querySelectorAll('[data-change]')
      .forEach(
        (b) =>
          (b.onclick = () => {
            zoneEditor(+b.dataset.change);
            $('zName').focus();
          }),
      );
    $('content')
      .querySelectorAll('[data-drop]')
      .forEach(
        (b) =>
          (b.onclick = () => {
            const i = +b.dataset.drop;
            ask(
              '移除这条报价？',
              '从当前试算移除“' + list[i].name + '”，已保存的方案不受影响。',
              () => {
                list.splice(i, 1);
                if (state.zone === String(i) || (!list.length && state.zone === 'max')) {
                  state.zone = 'manual';
                  state.manual = '';
                } else if (+state.zone > i) state.zone = String(+state.zone - 1);
                dirty = true;
                fillZones();
                render();
                zoneEditor();
              },
              '移除',
            );
          }),
      );
    $('cancel').onclick = close;
    $('zApply').onclick = () => {
      const a = {
        name: $('zName').value.trim(),
        type: $('zType').value,
        base: $('zBase').value.trim(),
        first: $('zFirst').value.trim(),
        step: $('zStep').value.trim(),
        extra: $('zExtra').value.trim(),
      };
      if (!a.name || list.some((x, i) => i !== edit && x.name === a.name))
        return text('zErr', '请输入不重复的地区名称');
      if (
        cents(a.base) === null ||
        (a.type === 'weight' && (!weight(a.first) || !weight(a.step) || cents(a.extra) === null))
      )
        return text('zErr', '费用需为 0～999999.99 元，重量须大于 0 且最多三位小数。');
      const i = edit < 0 ? list.length : edit;
      list[i] = a;
      apply(i);
    };
  }
  $('regionBtn').onclick = () => zoneEditor();
  function guide() {
    open(
      '使用与计算口径',
      '<h3>一笔订单可以有多件商品</h3><p>只合算同规格、同售价、同优惠、同地区运费的订单。每笔件数影响货款和销售额。订单笔数放大整批结果。不同快递或价格请分开试算。</p>' +
        '<h3>示例按 50 笔等额订单演示</h3><p>把 1,900 元视作 50 笔合计，每笔一件 38 元。每件进价 29 元，整包运费和包装共 2.90 元。假设另扣 0.8% 手续费，逐笔取分扣 15 元，汇总取分扣 15.20 元。若金额已扣费，选“所填金额已扣费”。实际费用请核对账单。</p>' +
        '<h3>先填售价与商家承担的优惠</h3><p>券后每笔金额 = 售价 × 每笔件数 − 仍需另扣的商家优惠。已扣券时优惠填 0。切换价格后请确认优惠仍然适用。平台费按券后金额估算，费率可改。已扣费时请填同口径的到手单价。</p>' +
        '<h3>换收件地区算运费</h3><p>按一笔一包录入每个地区的固定或首续重价格。整包计费重量包含包装和多件商品。未知地区可取已录报价中的最高运费。运费已含包装时不会另扣包装。</p>' +
        '<h3>如何读保本投产比</h3><p>投放前余量 = 券后金额 − 货款 − 运包 − 另扣平台费 − 已填售后预留。保本投产比用券后金额除以投放前余量，向上保留两位，必要时上调以防每笔广告费取分后亏损。投放前余量不为正时不报倍数。</p>' +
        '<p>按投产比估算时，广告费 = 每笔券后金额 ÷ 预计投产比。按退货率预留时，每笔损耗 = 退货率 × 每次额外净损失。逐笔按分四舍五入。推广或售后未填时只给已知余量，默认未摊工资、仓租。结果仅作试算，不能当作最终结算或整店净利。</p>' +
        '<h3>本机使用</h3><p>方案存在当前浏览器。移动文件或清除浏览数据可能导致无法恢复。试算不会改价、报名或投广告。</p>',
    );
  }
  $('guide').onclick = guide;
  $('formula').onclick = guide;
  for (const [button, id] of [
    ['jump', 'summary'],
    ['jumpDetail', 'details'],
  ]) {
    $(button).onclick = () => {
      const el = $(id);
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'start' });
    };
  }
  $('modal').addEventListener('close', () => {
    if (!$('modal').open) $('content').onclick = null;
  });
  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.DSSingle = {
    dirty: () => dirty,
    saved: getSaved,
    valid: a => Array.isArray(a) && a.every(validSnapshot),
    switchTo(storeKey) {
      if (key === storeKey) return;
      key = storeKey;
      countSaved();
      restore(empty());
    },
    load(values) {
      const next = { ...empty(), pricing: 'promo', manual: '', zones: structuredClone(confirmedZones) };
      for (const k of fields) {
        if (!['zone','weight'].includes(k) && values[k] != null) next[k] = String(values[k]);
      }
      next.manual = next.shipping;
      next.pricing = values.pricing === 'regular' ? 'regular' : 'promo';
      restore(next);
      dirty = true;
      $('price').focus({preventScroll:true});
    }
  };
  countSaved();
  restore(demo());
})();
