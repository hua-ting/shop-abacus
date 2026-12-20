// 00 浏览器实测。在独立的离线 Edge 上打开交付物，测试仅使用虚构的本机方案。
'use strict';
const { chromium } = require(process.env.PW_PACKAGE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const url = pathToFileURL(
  process.env.TRIAL_FILE || path.resolve(__dirname, '../版本记录/0.3.1/店铺算盘-本机试用.html'),
).href;
const shots = process.env.TRIAL_SHOTS;
const bin = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
(async () => {
  const browser = await chromium.launch({
    executablePath: bin,
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  });
  const errors = [],
    requests = [];
  try {
    console.log(path.basename(bin) + ' ' + browser.version());
    const ctx = await browser.newContext({ offline: true, viewport: { width: 1366, height: 768 } });
    ctx.on('request', (r) => {
      if (!r.url().startsWith('file:')) requests.push(r.url());
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    p.on('dialog', (d) => d.accept());
    p.setDefaultTimeout(3200);
    const loc = (s) => p.locator(s);
    const click = (s) => loc(s).click();
    const fill = (id, v) => loc('#' + id).fill(v);
    const choose = (id, v) => loc('#' + id).selectOption(v);
    const val = async (id, value) => assert.equal(await loc('#' + id).inputValue(), value, id);
    const has = async (s, ...strings) => {
      const actual = (await loc(s).innerText()).replace(/\s/g, '');
      for (const x of strings) assert(actual.includes(x), s + ' expected ' + x + ' got ' + actual);
    };
    const sum = (...ss) => has('#summary', ...ss);
    const detail = (...ss) => has('#details', ...ss);
    const shot = async (name) => {
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        await p.mouse.move(2, 2);
        await p.screenshot({ path: path.resolve(shots, name + '.png'), fullPage: true, animations:'disabled' });
      }
    };
    const noScroll = async () => {
      const bad = await p.evaluate(() =>
        [
          'html',
          'body',
          '#summary',
          '#details',
          ...(document.querySelector('dialog').open ? ['#content'] : []),
        ].filter((s) => {
          const e = document.querySelector(s);
          return e.scrollWidth > e.clientWidth + 1;
        }),
      );
      assert.deepEqual(bad, []);
    };
    const reset = async () => {
      await click('#demo');
      if (await loc('#modal').isVisible()) await click('#proceed');
    };
    const region = async (name, amount) => {
      await click('#regionBtn');
      await fill('zName', name);
      await fill('zBase', amount);
      await click('#zApply');
    };
    await p.goto(url);
    await has('footer', 'v' + (process.env.TRIAL_VERSION || '0.3.1'));
    await val('coupon', '0');
    await sum('每笔账面余量', '¥5.80', '¥290.00', '6.56倍', '未计推广、售后', '每笔1件×50笔');
    await detail('−1,450.00', '−145.00', '−15.00', '未估算', '每笔推广最多可花¥5.80');
    await noScroll();
    await shot('01-试算首页');
    await choose('feeMode', 'unknown');
    await sum('平台费待核对');
    await detail('逐笔扣费¥290.00', '汇总扣费¥289.80', '金额已扣费¥305.00');
    await click('[data-fee="total"]');
    await sum('¥289.80', '平均每笔', '均值近似');
    await choose('feeMode', 'included');
    await sum('¥305.00', '6.23倍');
    await detail('已扣，不另计');
    await choose('feeMode', 'per');
    await fill('orders', '1');
    await sum('¥5.80', '共1件');
    console.log('01 example + 3 fee scenarios + single order');
    await fill('qty', '2');
    await sum('补全信息');
    await fill('shipping', '4.5');
    await fill('coupon', '1.9');
    await click('#confirmCheck');
    await sum('¥11.01', '每笔2件×1笔');
    await detail('74.10', '−0.59');
    await click('[data-price="regular"]');
    await val('coupon', '');
    await sum('补全信息');
    await fill('price', '40');
    await fill('coupon', '1');
    await sum('¥15.87');
    await detail('增加¥4.86');
    await click('[data-price="promo"]');
    await val('price', '38.00');
    await val('coupon', '1.9');
    await sum('¥11.01');
    await detail('减少¥4.86');
    await fill('price', '39');
    await sum('补全信息');
    await click('#confirmCheck');
    await sum('¥12.99');
    await click('#combined');
    await val('packing', '');
    await fill('shipping', '4');
    await fill('packing', '0.50');
    await click('#confirmCheck');
    await sum('¥12.99');
    await detail('快递−4.00', '包装−0.50');
    console.log('02 multi-item + separate price vouchers + freight review');
    await reset();
    await choose('adMode', 'roi');
    await sum('推广费待补全', '6.56倍');
    await fill('roi', '5');
    await sum('−¥1.80', '−¥90.00', '亏损风险', '未计售后');
    await detail('−380.00');
    await shot('02-投放后亏损');
    await fill('roi', '0');
    await detail('投产比须大于0');
    assert.equal(await loc('.heroNum').count(), 0);
    await fill('roi', '10');
    await sum('¥2.00');
    await choose('afterMode', 'rate');
    await fill('returnRate', '5');
    await sum('补全信息');
    await fill('loss', '20');
    await sum('¥1.00', '¥50.00', '7.92倍', '费用已填');
    await detail('预计利润率2.63%');
    await choose('afterMode', 'fixed');
    await fill('after', '1');
    await choose('adMode', 'fixed');
    await fill('ad', '3.80');
    await sum('¥50.00');
    await choose('adMode', 'none');
    await choose('afterMode', 'none');
    await sum('每笔预计利润', '¥290.00');
    await fill('shipping', '8.70');
    await sum('恰好保本', '无投放空间');
    await fill('shipping', '8.71');
    await sum('−¥0.01', '无投放空间');
    await fill('shipping', '2.73');
    await choose('feeMode', 'total');
    await sum('6.38倍');
    await detail('公式值6.37倍');
    await fill('shipping', '8.69');
    await sum('不足1分/笔', '¥0.30');
    await detail('0.01元投放也会亏损');
    console.log('03 promotion + after-sales + one-cent loss + rounding');
    await reset();
    await choose('adMode', 'roi');
    await fill('roi', '5');
    await region('地区甲', '3.90');
    await click('#confirmCheck');
    await sum('−¥2.80', '−¥140.00');
    await region('地区甲', '8.20');
    await has('#zErr', '不重复');
    await click('#cancel');
    await click('#regionBtn');
    await fill('zName', '地区乙');
    await choose('zType', 'weight');
    await fill('zBase', '2');
    await fill('zStep', '0.5');
    await fill('zExtra', '1');
    await click('#zApply');
    await click('#confirmCheck');
    await detail('整包重量');
    await fill('weight', '1');
    await val('shipping', '2.00');
    await fill('weight', '1.500');
    await val('shipping', '3.00');
    await fill('weight', '1.501');
    await val('shipping', '4.00');
    await choose('zone', 'max');
    await click('#confirmCheck');
    await sum('表内最高', '−¥145.00');
    await detail('地区甲−¥140.00', '地区乙−¥145.00');
    await fill('weight', '');
    await sum('补全信息');
    await fill('weight', '1');
    await val('shipping', '3.90');
    await sum('−¥140.00');
    await click('#regionBtn');
    await click('[data-change="0"]');
    await fill('zBase', '4.20');
    await click('#zApply');
    await click('#confirmCheck');
    await val('shipping', '4.20');
    await sum('−¥155.00');
    await click('#regionBtn');
    await click('[data-drop="0"]');
    await click('#proceed');
    await click('#close');
    await val('shipping', '');
    await sum('补全信息');
    await choose('zone', '0');
    await click('#confirmCheck');
    await sum('地区乙', '−¥45.00');
    console.log('04 regional quotes + weight rounding + highest + edit/delete');
    await fill('sku', '测试 <a> & “甲”');
    await click('#save');
    await click('#proceed');
    await has('#savedN', '1');
    await p.reload();
    await click('#saved');
    await has('#content', '测试<a>&“甲”');
    assert.equal(await loc('#content a').count(), 0);
    await click('[data-open="0"]');
    await sum('地区乙', '−¥45.00');
    await val('roi', '5');
    await val('weight', '1');
    await fill('orders', '8');
    const escFromConfirmation = async (origin) => {
      assert.equal(await p.evaluate(() => document.activeElement.id), 'cancel');
      await p.keyboard.press('Escape');
      await loc('#modal').waitFor({ state: 'hidden' });
      assert.equal(await p.evaluate(() => document.activeElement.id), origin);
      assert(await loc('#' + origin).isVisible());
      await val('orders', '8');
    };
    const savedBeforeEsc = await p.evaluate(() => localStorage.getItem('local-order-margin:v1'));
    for (const action of ['del', 'open']) {
      await click('#saved');
      await click('[data-' + action + '="0"]');
      await escFromConfirmation('saved');
    }
    await click('#empty');
    await escFromConfirmation('empty');
    assert.equal(await p.evaluate(() => localStorage.getItem('local-order-margin:v1')), savedBeforeEsc);
    console.log('U4 cancel focused, Esc restores opener and leaves stored plans and current draft intact');
    await click('#empty');
    await click('#cancel');
    await val('orders', '8');
    await click('#saved');
    await click('[data-open="0"]');
    await click('#proceed');
    await val('orders', '50');
    await click('#saved');
    await click('[data-del="0"]');
    await click('#proceed');
    await has('#content', '还没有保存');
    await click('#close');
    console.log('05 save + reload + restore snapshot + discard + delete');
    await click('#empty');
    await sum('补全信息');
    await val('orders', '1');
    await val('feeMode', 'unknown');
    await fill('cost', '29');
    await fill('price', '38');
    await fill('shipping', '2.9');
    await fill('packing', '0');
    await val('coupon', '');
    await detail('商家优惠', '请填优惠金额');
    assert.equal(await loc('[data-fee]').count(), 0);
    await fill('coupon', '0');
    await click('[data-fee="per"]');
    await sum('¥5.80');
    await fill('cost', '');
    await sum('补全信息');
    await click('[data-focus="cost"]');
    assert.equal(await loc('#cost').evaluate((e) => document.activeElement === e), true);
    await click('#save');
    await has('#toast', '请先完成');
    await fill('cost', '0');
    await sum('¥34.80');
    await click('#guide');
    await has('#content', '逐笔取分', '退货率', '账单');
    await p.keyboard.press('Escape');
    await reset();
    await click('#empty');
    await fill('price', '32.20');
    await fill('cost', '29');
    await fill('shipping', '2.90');
    await fill('packing', '0');
    await choose('feeMode', 'per');
    await choose('adMode', 'none');
    await choose('afterMode', 'none');
    await val('coupon', '');
    await sum('补全信息');
    await detail('商家优惠', '无优惠或已扣过请填0');
    assert.equal(await loc('.heroNum').count(), 0);
    await click('#save');
    await has('#toast', '请先完成');
    assert.equal(await loc('#modal').isVisible(), false);
    await fill('coupon', '0');
    await sum('费用已填', '¥0.04');
    await click('[data-price="promo"]');
    await val('coupon', '');
    await sum('补全信息');
    await fill('coupon', '0.10');
    await sum('−¥0.06');
    await detail('减少¥0.10');
    await click('[data-price="regular"]');
    await val('coupon', '0');
    await sum('¥0.04');
    await click('#save');
    await click('#proceed');
    await p.reload();
    await click('#saved');
    await click('[data-open="0"]');
    await val('coupon', '0');
    await sum('¥0.04');
    await detail('增加¥0.10');

    // 仅在隔离存储中构造 0.1 的无标记记录。旧零值要重填，非零值与原始记录仍保留。
    const storageKey = 'local-order-margin:v1';
    const legacy = await p.evaluate((key) => {
      const [old] = JSON.parse(localStorage.getItem(key));
      delete old.state.couponPolicy;
      const another = structuredClone(old);
      another.state.coupon = '0.10';
      another.state.otherCoupon = '0';
      another.amount = -0.06;
      const raw = JSON.stringify([old, another]);
      localStorage.setItem(key, raw);
      return raw;
    }, storageKey);
    await p.reload();
    await click('#saved');
    await click('[data-open="0"]');
    await val('coupon', '');
    await sum('补全信息');
    await has('#toast', '原方案已保留');
    await click('[data-price="promo"]');
    await val('coupon', '0.10');
    await sum('−¥0.06');
    await detail('暂不比较');
    await click('#saved');
    await click('[data-open="1"]');
    await click('#proceed');
    await val('coupon', '0.10');
    await sum('−¥0.06');
    await detail('暂不比较');
    await click('[data-price="promo"]');
    await val('coupon', '');
    await sum('补全信息');
    await fill('coupon', '0');
    await sum('¥0.04');
    await detail('增加¥0.10');
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), storageKey), legacy);
    console.log('J01 blank coupon, explicit zero +0.04, coupon 0.10 -0.06, switch, reopen and legacy copies');
    await reset();
    const zoneNames = () => loc('#zone option').allTextContents();
    const discard = async () => {
      await click('#empty');
      await has('#content', '放弃未保存的修改', '地区报价');
      await click('#proceed');
    };
    await region('临时报价', '9.90');
    await discard();
    assert.deepEqual(await zoneNames(), ['手动填写', '＋ 添加地区报价']);
    await reset();
    await region('地区甲', '2.40');
    await click('#confirmCheck');
    await region('地区乙', '2.70');
    await click('#confirmCheck');
    await click('#save');
    const beforeSave = await p.evaluate((key) => localStorage.getItem(key), storageKey);
    for (const blank of ['', '   ']) {
      await fill('saveName', blank);
      await click('#proceed');
      await has('#saveError', '请填写方案名称', '不能只填空格');
      assert.equal(await loc('#saveName').getAttribute('aria-invalid'), 'true');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'saveName');
      assert.equal(await p.evaluate((key) => localStorage.getItem(key), storageKey), beforeSave);
    }
    await fill('saveName', '已核对运费');
    assert.equal(await loc('#saveError').isVisible(), false);
    await click('#proceed');
    const savedZones = await p.evaluate((key) => localStorage.getItem(key), storageKey);
    assert.equal(JSON.parse(savedZones)[0].name, '已核对运费');
    console.log('save name: blank and whitespace blocked inline, corrected name saved');
    const editZone = async () => {
      await click('#regionBtn');
      await click('[data-change="0"]');
      await fill('zBase', '3.40');
      await click('#zApply');
      await click('#confirmCheck');
      await val('shipping', '3.40');
    };
    const checkSavedZones = async () => {
      assert.deepEqual(await zoneNames(), ['手动填写', '地区未定，取表内最高', '地区甲', '地区乙', '＋ 添加地区报价']);
      await choose('zone', '1');
      await val('shipping', '2.70');
      await choose('zone', '0');
      await val('shipping', '2.40');
    };
    await editZone();
    await click('#regionBtn');
    await click('[data-drop="1"]');
    await click('#proceed');
    await click('#close');
    await region('地区丙', '7.00');
    await click('#confirmCheck');
    await click('#empty');
    await click('#cancel');
    await val('shipping', '7.00');
    assert.deepEqual(await zoneNames(), ['手动填写', '地区未定，取表内最高', '地区甲', '地区丙', '＋ 添加地区报价']);
    await choose('zone', '0');
    await click('#confirmCheck');
    await val('shipping', '3.40');
    await sum('¥5.30', '¥265.00'); // 38 − 29 − 3.40 − 0.30
    await discard();
    await checkSavedZones();
    await fill('price', '38');
    await fill('coupon', '0');
    await fill('cost', '29');
    await fill('packing', '0');
    await choose('feeMode', 'per');
    await sum('¥6.30');
    await p.reload();
    await click('#saved');
    await click('[data-open="0"]');
    await editZone();
    await discard();
    await checkSavedZones();
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), storageKey), savedZones);
    console.log('zones: cancel keeps edits, discard restores saved 2.40/2.70 after add/edit/delete and reload');
    await reset();
    await p.evaluate(() => localStorage.setItem('local-order-margin:v1', '[{}]'));
    await click('#save');
    await click('#proceed');
    await has('#content', '未覆盖原数据');
    await click('#close');
    assert.equal(await p.evaluate(() => localStorage.getItem('local-order-margin:v1')), '[{}]');
    await p.evaluate(() => {
      localStorage.removeItem('local-order-margin:v1');
      Storage.prototype.setItem = () => {
        throw Error('storage disabled');
      };
    });
    await click('#save');
    await click('#proceed');
    await has('#modalTitle', '保存失败');
    await click('#close');
    await sum('¥290.00');
    console.log('06 new calculation + missing vs zero + errors + storage denial');
    await fill('orders', '1');
    await fill('shipping', '8.69');
    await choose('afterMode', 'none');
    const threshold = async () => (await loc('.numbers strong').last().innerText()).replace(/\s*倍$/, '');
    const shown = await threshold();
    assert.equal(shown, '3,800.00');
    await choose('adMode', 'roi');
    await fill('roi', shown);
    await sum('恰好保本', '¥0.00');
    await detail('推广费−0.01');
    for (const bad of ['38,00.00', '3,80.00', '3,,800.00', '3,800.0,0']) {
      await fill('roi', bad);
      await detail('千分位分组有误');
      assert.equal(await loc('.heroNum').count(), 0);
    }
    await fill('roi', '3800.00');
    await sum('恰好保本');
    console.log('J02 displayed 3,800.00 and 3800.00 both break even, malformed groups blocked');
    await choose('adMode', 'unknown');
    await fill('price', '10000');
    await fill('cost', '9917.09');
    await fill('shipping', '2.90');
    const overLimit = () => sum('1,000,000.00倍', '超出可填范围', '999999倍');
    await overLimit();
    await detail('每笔推广最多可花¥0.01');
    await choose('adMode', 'roi');
    await fill('roi', '');
    await sum('推广费待补全');
    await overLimit();
    await fill('roi', '1,000,000.00');
    await detail('不超过999999');
    await overLimit();
    await choose('adMode', 'fixed');
    await overLimit();
    await choose('adMode', 'roi');
    await fill('price', '9999.99');
    await fill('cost', '9917.08');
    await fill('roi', '999,999.00');
    await sum('999,999.00倍', '恰好保本');
    assert.equal(await loc('#summary .caution').count(), 0);
    console.log('J03 actual 1,000,000.00 + warning even with pending ad, exact cap 999,999.00 accepted');
    await reset();
    await choose('feeMode', 'total');
    await choose('adMode', 'none');
    await choose('afterMode', 'none');
    await fill('feeRate', '4');
    await fill('shipping', '0');
    await fill('cost', '0');
    await fill('price', '0.10');
    for (const [orders, gross, fee] of [['3', '0.30', '0.01'], ['10', '1.00', '0.04'], ['30', '3.00', '0.12']]) {
      await fill('orders', orders);
      await detail('商品金额' + gross, '平台手续费−' + fee);
      const bar = await loc('.bar').evaluate((el) => {
        const { left, width } = el.getBoundingClientRect();
        const segments = Array.from(el.children, (s) => s.getBoundingClientRect().width);
        const gap = parseFloat(getComputedStyle(el).columnGap);
        return { width, used: el.lastElementChild.getBoundingClientRect().right - left, segments, gap };
      });
      assert.equal(bar.segments.length, 2);
      assert(bar.width > 0 && Math.abs(bar.width - bar.used) <= 1, JSON.stringify(bar));
      assert(Math.abs(bar.segments[0] - (bar.width - bar.gap) * Number(fee) / Number(gross)) <= 1);
      console.log('V01 gross ' + gross, bar);
    }
    for (const [width, height] of [
      [1366, 768],
      [1093, 614],
      [851, 615],
      [768, 900],
      [390, 844],
      [320, 640],
    ]) {
      await p.setViewportSize({ width, height });
      await reset();
      assert.equal(await loc('#toast').isVisible(), false);
      await noScroll();
      const h = await loc('.numbers').boundingBox();
      assert(h.y + h.height < height, 'first screen ' + width);
      if (width === 1093 || width === 390) await shot('视口-' + width);
      await fill('price', '10000');
      await fill('cost', '9917.09');
      await overLimit();
      await noScroll();
      await choose('adMode', 'roi');
      await overLimit();
      await noScroll();
      await reset();
      await choose('afterMode', 'rate');
      await fill('returnRate', '3');
      await fill('loss', '15');
      await sum('¥5.35');
      await noScroll();
      await fill('orders', '9999');
      await fill('price', '999999.99');
      await noScroll();
      await click('#regionBtn');
      await fill('zName', '跨区运输报价名称长度测试甲乙丙丁戊己庚');
      await fill('zBase', '888.99');
      await click('#zApply');
      await click('#confirmCheck');
      await noScroll();
      await click('#regionBtn');
      await noScroll();
      await click('#close');
      if (width <= 850) {
        await click('#jump');
        await click('#jumpDetail');
      }
      await fill('price', '-10');
      await noScroll();
    }
    console.log('07 six viewport widths + long amounts + region + validation');
    await p.setViewportSize({ width: 1093, height: 525 });
    await reset();
    await choose('adMode', 'fixed');
    await loc('#ad').click();
    await fill('ad', '3.80');
    await sum('¥2.00');
    const shortView = await p.evaluate(() => {
      const aside = document.querySelector('aside');
      const amount = document.querySelector('.heroNum').getBoundingClientRect();
      const ad = document.getElementById('ad').getBoundingClientRect();
      return {
        amount: [amount.top, amount.bottom],
        ad: [ad.top, ad.bottom],
        client: aside.clientHeight,
        full: aside.scrollHeight,
        overflow: getComputedStyle(aside).overflowY,
      };
    });
    assert.equal(shortView.overflow, 'auto');
    assert(shortView.full > shortView.client && shortView.client <= 439);
    for (const [top, bottom] of [shortView.amount, shortView.ad])
      assert(top >= 0 && bottom <= 525 && bottom > top, JSON.stringify(shortView));
    await loc('aside').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    assert(await loc('aside').evaluate((el) => el.scrollTop > 0));
    await noScroll();
    console.log('08 1093x525 amount and ad visible together, details scroll independently', shortView);
    for (const [width, height] of [[1093, 525], [911, 425], [851, 425]]) {
      await p.setViewportSize({ width, height });
      await reset();
      await choose('adMode', 'roi');
      await fill('roi', '5');
      await choose('afterMode', 'rate');
      await fill('returnRate', '10');
      await loc('#loss').click();
      await fill('loss', '10');
      await sum('每笔预计亏损', '−¥2.80', '−¥140.00', '7.92倍');
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const rects = await p.evaluate(() => {
        const bounds = (selector) => {
          const { top, bottom } = document.querySelector(selector).getBoundingClientRect();
          return [top, bottom];
        };
        return {
          title: bounds('#summary h2'), amount: bounds('.heroNum'), totals: bounds('.numbers'),
          loss: bounds('#loss'), aside: bounds('aside'),
        };
      });
      for (const [top, bottom] of Object.values(rects)) {
        assert(top >= 0 && bottom <= height && bottom > top, JSON.stringify({ width, height, rects }));
      }
      assert(rects.title[0] >= rects.aside[0] && rects.totals[1] <= rects.aside[1]);
      await noScroll();
      console.log('U3 at bottom ' + width + 'x' + height, rects);
    }
    const checkFocus = async (id, ...words) => {
      await click('#save');
      await has('#toast', ...words);
      const focus = await p.evaluate(() => {
        const el = document.activeElement;
        const a = el.getBoundingClientRect(), t = document.getElementById('toast').getBoundingClientRect();
        return {
          id: el.id, top: a.top, bottom: a.bottom, toastTop: t.top, toastBottom: t.bottom,
          visible: a.top >= 0 && a.bottom <= innerHeight && t.top >= 0 && t.bottom <= innerHeight,
          separate: a.bottom <= t.top || t.bottom <= a.top,
        };
      });
      assert.equal(focus.id, id);
      assert(focus.visible && focus.separate, JSON.stringify(focus));
      await noScroll();
    };
    for (const [width, height] of [[390, 844], [320, 480]]) {
      await p.setViewportSize({ width, height });
      await reset();
      await click('#empty');
      await checkFocus('price', '售价');
      await fill('price', '38');
      await checkFocus('coupon', '商家优惠', '请填优惠金额');
      await fill('coupon', '0');
      await checkFocus('cost', '到仓进价');
      await reset();
      await fill('qty', '2');
      await checkFocus('confirmCheck', '费用核对', '整包重量');
      await click('#confirmCheck');
      assert.equal(await loc('#toast').isVisible(), false);
      await choose('adMode', 'roi');
      await checkFocus('roi', '投产比');
      await fill('roi', '3,80.00');
      await checkFocus('roi', '千分位分组有误');
      await fill('roi', '5');
      await choose('afterMode', 'rate');
      await fill('returnRate', '5');
      await checkFocus('loss', '退货净损失');
      await fill('loss', '10');
      // 每笔两件，76 − 58 − 2.90 − 0.61 − 15.20 − 0.50 = −1.21。
      await sum('每笔预计亏损', '−¥1.21', '−¥60.50');
    }
    console.log('09 narrow save prompts 390x844 + 320x480: first invalid field/review visible and unobstructed');
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log('PASS, offline, no external requests or page errors');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
