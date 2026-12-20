(() => {
  'use strict';

  // 金额按分，百分数和投产比输入放大一万倍。中间乘积可能超出安全整数。
  const SCALE = 10000n;
  const PERCENT = 100n * SCALE;
  const round = (n, d) => (n + d / 2n) / d; // 仅用于非负分子、正分母
  const ceil = (n, d) => (n + d - 1n) / d;

  function invalid(errors) {
    return {
      ok: false,
      errors,
      gross: null,
      net: null,
      purchase: null,
      shipping: null,
      packing: null,
      fee: null,
      beforeAd: null,
      ad: null,
      after: null,
      profit: null,
      margin: null,
      breakEvenRoi: null,
      safeRoi: null,
    };
  }

  function compute(input) {
    const errors = {};
    function read(key, places, lower, upper, hint) {
      const raw = input[key];
      let value = typeof raw === 'string' ? raw.trim() : '';
      if (!value) {
        errors[key] = raw == null || typeof raw === 'string' ? '请填写此项' : hint;
        if (key === 'coupon') errors.coupon = '请填优惠金额，无优惠或已扣过请填 0';
        return null;
      }
      // 只允许投产比粘贴页面显示的千分位。校验分组后再去逗号，仍按原精度和上限处理。
      if (key === 'roi' && value.includes(',')) {
        if (!/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(value)) {
          errors.roi = '千分位分组有误，请按 3,800.00 或 3800.00 填写';
          return null;
        }
        value = value.replaceAll(',', '');
      }
      const parts = /^(\d+)(?:\.(\d+))?$/.exec(value);
      if (!parts || (parts[2] || '').length > places) {
        errors[key] = hint;
        return null;
      }
      // 先按文本排除超长整数，避免对明显溢出的数字做大整数转换。
      const whole = parts[1].replace(/^0+/, '') || '0';
      if (whole.length <= 6) {
        const scaled = BigInt(whole + (parts[2] || '').padEnd(places, '0'));
        if (scaled >= lower && scaled <= upper) return scaled;
      }
      errors[key] = hint;
      return null;
    }

    const money = (key) =>
      read(
        key,
        2,
        key === 'price' ? 1n : 0n,
        99999999n,
        key === 'price' ? '请输入 0.01～999999.99 元，最多两位小数' : '请输入 0～999999.99 元，最多两位小数',
      );
    const count = (key) => read(key, 0, 1n, 9999n, '请输入 1～9999 的整数');
    const rate = (key) => read(key, 4, 0n, PERCENT, '请输入 0～100 的百分数，最多四位小数');
    const price = money('price');
    const qty = count('qty');
    const orders = count('orders');
    const cost = money('cost');
    const freight = money('shipping');
    const pack = money('packing');
    const coupon = money('coupon');
    if (price !== null && qty !== null && coupon !== null && coupon > price * qty) {
      errors.coupon = '每笔商家券不能超过该笔商品总价';
    }

    const { feeMode, adMode, afterMode } = input;
    let feeRate, roi, adPerOrder, afterPerOrder;
    if (feeMode === 'per' || feeMode === 'total') feeRate = rate('feeRate');
    else if (feeMode !== 'included') errors.feeMode = '请确认平台费是否已扣和扣费方式';

    switch (adMode) {
      case 'roi':
        roi = read('roi', 4, 1n, 999999n * SCALE, '投产比须大于 0 且不超过 999999，最多四位小数');
        break;
      case 'fixed':
        adPerOrder = money('ad');
        break;
      case 'none':
        adPerOrder = 0n;
        break;
      case 'unknown':
        adPerOrder = null;
        break;
      default:
        errors.adMode = '请选择推广费口径';
    }
    switch (afterMode) {
      case 'rate': {
        const returnRate = rate('returnRate');
        const loss = money('loss');
        if (returnRate !== null && loss !== null) afterPerOrder = round(returnRate * loss, PERCENT);
        break;
      }
      case 'fixed':
        afterPerOrder = money('after');
        break;
      case 'none':
        afterPerOrder = 0n;
        break;
      case 'unknown':
        afterPerOrder = null;
        break;
      default:
        errors.afterMode = '请选择售后损耗口径';
    }
    if (Object.keys(errors).length) return invalid(errors);

    const gross = price * qty * orders;
    const base = price * qty - coupon;
    const net = base * orders;
    const purchase = cost * qty * orders;
    const shipping = freight * orders;
    const packing = pack * orders;
    let fee = 0n;
    if (feeMode === 'per') fee = round(base * feeRate, PERCENT) * orders;
    if (feeMode === 'total') fee = round(net * feeRate, PERCENT);
    if (adMode === 'roi') adPerOrder = round(base * SCALE, roi);
    const ad = adPerOrder === null ? null : adPerOrder * orders;
    const after = afterPerOrder === null ? null : afterPerOrder * orders;
    // 未知项只在已知余量中略过，仍用 null 区分未知与明确为零。
    const beforeAd = net - purchase - shipping - packing - fee - (after ?? 0n);
    const profit = beforeAd - (ad ?? 0n);

    let breakEvenRoi = null;
    let safeRoi = null;
    if (net > 0n && beforeAd > 0n) {
      const minimum = ceil(net * 100n, beforeAd);
      breakEvenRoi = Number(minimum) / 100;
      // 汇总扣费后每笔可用金额可能有分以下尾数。广告四舍五入不得超过可用的整分。
      // 对两位投产比 r / 100，须满足 base * 100 / r < 整分预算 + 0.5，等号会进一分。
      const budget = beforeAd / orders;
      const roundedMinimum = (base * 200n) / (2n * budget + 1n) + 1n;
      safeRoi = Number(roundedMinimum > minimum ? roundedMinimum : minimum) / 100;
    }

    const amounts = { gross, net, purchase, shipping, packing, fee, beforeAd, ad, after, profit };
    for (const [name, cents] of Object.entries(amounts)) {
      if (cents === null) continue;
      const yuan = Number(cents) / 100;
      // 返回类型固定为 number。若换算成元后已不能按分还原，拒绝给出失真的金额。
      if (!Number.isSafeInteger(Number(cents)) || BigInt(yuan.toFixed(2).replace('.', '')) !== cents) {
        const key = name === 'ad' && adMode === 'roi' ? 'roi' : 'orders';
        return invalid({ [key]: '结果过大，无法精确到分，请减少笔数、件数或调整金额' });
      }
      amounts[name] = yuan;
    }
    const margin = net > 0n && ad !== null && after !== null ? (Number(profit) * 100) / Number(net) : null;
    return { ok: true, errors, ...amounts, margin, breakEvenRoi, safeRoi };
  }

  function calculate(input) {
    try {
      if (!input || typeof input !== 'object' || Array.isArray(input))
        return invalid({ input: '请提供核算数据' });
      return compute(input);
    } catch {
      return invalid({ input: '无法读取核算数据，请检查输入' });
    }
  }

  globalThis.ProfitEngine = { calculate };
})();
