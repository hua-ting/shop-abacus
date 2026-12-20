// 00 核算回归。手算基准来自 01 的评审及额外构造的反例。
'use strict';
const assert = require('node:assert/strict');
require('./engine.js');
const base = {
  price: '38',
  qty: '1',
  orders: '50',
  coupon: '0',
  cost: '29',
  shipping: '2.90',
  packing: '0',
  feeMode: 'per',
  feeRate: '0.8',
  adMode: 'unknown',
  afterMode: 'unknown',
};
const calc = (patch) => ProfitEngine.calculate({ ...base, ...patch });
let cases = 0;
function check(patch, expected) {
  const actual = calc(patch);
  for (const [key, value] of Object.entries({ ok: true, ...expected })) {
    assert.equal(actual[key], value, JSON.stringify({ patch, key, value, actual }));
  }
  cases++;
}
const noExtras = { adMode: 'none', afterMode: 'none' };
check(
  {},
  {
    gross: 1900,
    net: 1900,
    purchase: 1450,
    shipping: 145,
    packing: 0,
    fee: 15,
    ad: null,
    after: null,
    profit: 290,
    margin: null,
    breakEvenRoi: 6.56,
    safeRoi: 6.56,
  },
);
check({ orders: '1' }, { profit: 5.8, fee: 0.3 });
check({ feeMode: 'total' }, { fee: 15.2, profit: 289.8, safeRoi: 6.56 });
check({ feeMode: 'included', feeRate: '' }, { fee: 0, profit: 305, safeRoi: 6.23 });
check({ price: '37', orders: '25' }, { fee: 7.5 });
check({ price: '39', orders: '25' }, { fee: 7.75 });
check({ ...noExtras, orders: '1', shipping: '8.69' }, { profit: 0.01, safeRoi: 3800 });
check({ ...noExtras, orders: '1', shipping: '8.70' }, { profit: 0, margin: 0, safeRoi: null });
check({ ...noExtras, orders: '1', shipping: '8.71' }, { profit: -0.01, safeRoi: null });
check(
  { qty: '2', orders: '1', coupon: '1.90', shipping: '4.50' },
  { net: 74.1, purchase: 58, fee: 0.59, profit: 11.01 },
);
check({ qty: '50', orders: '1' }, { gross: 1900, shipping: 2.9, fee: 15.2, profit: 431.9 });
check({ shipping: '2.10', packing: '0.80' }, { profit: 290 });
check({ adMode: 'roi', roi: '5' }, { ad: 380, beforeAd: 290, profit: -90, margin: null, safeRoi: 6.56 });
check({ adMode: 'roi', roi: '5', shipping: '3.9' }, { profit: -140 });
check({ adMode: 'roi', roi: '10', orders: '1' }, { ad: 3.8, profit: 2, after: null });
check(
  { adMode: 'roi', roi: '10', orders: '1', afterMode: 'fixed', after: '1' },
  { beforeAd: 4.8, profit: 1, safeRoi: 7.92 },
);
check(
  { adMode: 'fixed', ad: '3.8', afterMode: 'rate', returnRate: '5', loss: '20' },
  { beforeAd: 240, profit: 50, after: 50, ad: 190, safeRoi: 7.92 },
);
check(
  { ...noExtras, price: '10', orders: '1', cost: '6', shipping: '2', feeRate: '0' },
  { margin: 20, profit: 2 },
);
check({ coupon: '38', ...noExtras }, { net: 0, fee: 0, profit: -1595, margin: null, safeRoi: null });
check({ price: '0.50', orders: '1', feeRate: '1', cost: '0', shipping: '0' }, { profit: 0.49, fee: 0.01 });
check({ afterMode: 'rate', returnRate: '0.5', loss: '1' }, { after: 0.5, profit: 289.5 });
check({ shipping: '2.73', feeMode: 'total' }, { breakEvenRoi: 6.37, safeRoi: 6.38 });
check({ shipping: '2.73', feeMode: 'total', adMode: 'roi', roi: '6.37' }, { profit: -0.2 });
check({ shipping: '2.73', feeMode: 'total', adMode: 'roi', roi: '6.38' }, { profit: 0.3 });
check({ feeRate: '100', price: '1', cost: '0', shipping: '0' }, { profit: 0, safeRoi: null });
check({ feeRate: '0', price: '0.30', cost: '0.10', shipping: '0.20' }, { profit: 0 });
// 0.1.1：新建时优惠必填，显示的投产比可以原样回填。上限仅约束输入。
const nearZero = { ...noExtras, price: '32.20', orders: '1' };
check({ ...nearZero, coupon: '0' }, { fee: 0.26, profit: 0.04 });
check({ ...nearZero, coupon: '0.10' }, { fee: 0.26, profit: -0.06 });
check({ ...noExtras, orders: '1', shipping: '8.69', adMode: 'roi', roi: '3,800.00' },
  { beforeAd: 0.01, ad: 0.01, profit: 0, safeRoi: 3800 });
check({ adMode: 'roi', roi: ' 12,345.6789 ' }, { ad: 0, profit: 290 });
check({ orders: '1', price: '10000', cost: '9917.09' },
  { beforeAd: 0.01, breakEvenRoi: 1000000, safeRoi: 1000000 });
check({ orders: '1', price: '9999.99', cost: '9917.08', adMode: 'roi', roi: '999,999.00' },
  { ad: 0.01, profit: 0, safeRoi: 999999 });
const failures = [
  ['price', ''],
  ['price', '0'],
  ['price', '38.009'],
  ['price', '+2'],
  ['cost', '-1'],
  ['cost', ''],
  ['coupon', '38.01'],
  ['coupon', ''],
  ['coupon', '  '],
  ['coupon', undefined],
  ['packing', ''],
  ['shipping', ' '],
  ['shipping', '1,222'],
  ['qty', '0'],
  ['qty', '1.5'],
  ['orders', '10000'],
  ['orders', '1e2'],
  ['feeMode', 'unknown'],
  ['feeRate', '100.001'],
  ['feeRate', ''],
  ['feeRate', '0.00001'],
  ['adMode', 'invalid'],
  ['ad', '', { adMode: 'fixed' }],
  ['roi', '0', { adMode: 'roi' }],
  ['roi', '', { adMode: 'roi' }],
  ['roi', '3.12567', { adMode: 'roi' }],
  ...['3,80.00', '38,00', '3,,800', '3,800,', ',800', '3800,000', '3,800.0,0',
    '3,800.00001', '3,800e0', '3, 800', '0,380', '999,999.0001', '1,000,000.00', '1000000']
    .map((v) => ['roi', v, { adMode: 'roi' }]),
  ['returnRate', '101', { afterMode: 'rate', loss: '10' }],
  ['loss', '', { afterMode: 'rate', returnRate: '5' }],
  ['after', '-0.01', { afterMode: 'fixed' }],
  ['afterMode', 'invalid'],
  ['price', '8'.repeat(2048)],
  ['price', 'Infinity'],
];
for (const [field, value, extra] of failures) {
  const r = calc({ ...extra, [field]: value });
  assert(!r.ok && r.errors[field] && r.profit === null && r.safeRoi === null, field);
}
assert(!calc({ qty: '9999', orders: '9999', price: '999999.99' }).ok);
assert(!ProfitEngine.calculate(null).ok);
console.log(cases + ' hand-calculated cases, ' + (failures.length + 2) + ' rejected inputs passed');
// 有整分可用时，把显示的两位门槛填回去，逐笔推算不应亏损。
let thresholds = 0;
for (const feeMode of ['per', 'total']) {
  for (let shipping = 0; shipping < 870; shipping++) {
    const i = { feeMode, shipping: (shipping / 100).toFixed(2) };
    const r = calc(i);
    assert(r.ok && r.safeRoi >= r.breakEvenRoi && r.beforeAd > 0);
    const roi = r.safeRoi.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const at = calc({ ...i, adMode: 'roi', roi });
    assert(at.ok && at.profit >= 0, JSON.stringify({ i, r, at }));
    thresholds++;
  }
}
console.log(thresholds + ' break-even checks passed');
