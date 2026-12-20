(() => {
  'use strict';
  // 只存整单分值。每个事件是一笔增量，平台记账是该事件的另一日期，不再次冲减订单。
  const O = 'orders', E = 'events';
  const costs = ['income', 'cost', 'shipping', 'packing', 'fee', 'ad'];
  const changes = ['refund', 'recovery', 'extra', 'rebate', 'comp'];
  const columns = {
    orders: {
      id: '订单号', date: '下单日', sku: '规格ID', qty: '件数', income: '售后前商家收入',
      cost: '整单货款', shipping: '整单另付运费', packing: '整单另付包装', fee: '整单平台费',
      ad: '整单推广费', basis: '成本依据', cash: '入账日', bank: '资金流水号',
    },
    events: {
      id: '事件流水号', order: '订单号', caseId: '售后号', date: '登记日', kind: '类型', status: '状态',
      effect: '生效日', cash: '入账日', bank: '资金流水号', ref: '冲正原事件号',
      refund: '商家承担退款', buyer: '买家退款额', extra: '额外支出', recovery: '回收货值或返款',
      rebate: '费用退回', comp: '已获补偿', reason: '退款原因', tracking: '退货物流代号',
      returned: '退回件数', inspect: '验货结果', detail: '原明细号',
    },
  };
  const options = {
    basis: ['实际', '估算', '待核'],
    kind: ['退款', '退货退款', '退件回收', '补发', '额外支出', '费用退回', '补偿', '冲正', '仅资金'],
    status: ['已生效', '申请中', '审核中', '已拒绝', '已取消', '待核'],
    inspect: ['', '待签收', '待验货', '可再售', '部分损坏', '报废', '供应商返款'],
  };
  const dates = ['date', 'effect', 'cash'];
  const moneyKeys = [...costs, ...changes, 'buyer'];
  const ids = ['id', 'order', 'bank', 'sku', 'caseId', 'ref', 'tracking', 'detail'];
  const keys = (t) => Object.keys(columns[t]);
  const initial = () => ({ orders: [], events: [], history: [] });
  const isDate = (s) => /^(?:19|20|21)\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const monthEnd = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
  const inMonth = (s, m) => !!s && s.startsWith(m + '-');
  const asYuan = (n) => n == null ? '' : n / 100;
  const value = (row, k) => moneyKeys.includes(k) && row[k] != null ? (row[k] / 100).toFixed(2) : row[k] ?? '';
  const signed = (r) => r.kind === '冲正' ? -1 : 1;
  const change = (r) => signed(r) * (r.recovery + r.comp + r.rebate - r.refund - r.extra);
  const ended = (r) => ['已拒绝', '已取消'].includes(r.status);
  const waiting = (r) => ['申请中', '审核中'].includes(r.status);
  const effective = (r) => r.status === '已生效' && !!r.effect && r.kind !== '仅资金';
  const textOk = (v) => typeof v === 'string' && v.length <= 100 && v === v.trim() && !/[\u0000-\u001f]/.test(v);
  const requireOk = (ok, why) => { if (!ok) throw new Error(why); };
  const exact = (o, names) => o && typeof o === 'object' && !Array.isArray(o) &&
    Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o, k));
  const types = [O, E];
  const isAmount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 9999999999;
  const relevant = {
    退款: 'refund', 退货退款: 'refund', 退件回收: 'recovery', 补发: 'extra', 额外支出: 'extra',
    费用退回: 'rebate', 补偿: 'comp', 仅资金: 'refund',
  };

  function checkRow(t, r) {
    const linked = t === O && r && Object.hasOwn(r, 'quote');
    requireOk(exact(r, [...keys(t), 'source', 'saved', ...(linked ? ['quote'] : [])]), '记录结构不符');
    requireOk(textOk(r.source) && r.source && isDate(r.saved), '缺来源或记录日期');
    for (const k of keys(t)) {
      const v = r[k], label = columns[t][k];
      if (moneyKeys.includes(k)) requireOk(v === null || isAmount(v), label + '需为 0～99999999.99 元，最多两位小数');
      else {
        requireOk(textOk(v), label + '格式不正确或过长');
        if (dates.includes(k) && (v || k === 'date')) requireOk(isDate(v), label + '请填有效日期 YYYY-MM-DD');
        if (ids.includes(k)) requireOk(!/^[+-]?[\d.]+e[+-]?\d+$/i.test(v), label + '疑似科学计数，请用原始文本');
        if (options[k]) requireOk(options[k].includes(v), label + '请选 ' + options[k].filter(Boolean).join('、'));
      }
    }
    requireOk(r.id, '缺少' + columns[t].id);
    requireOk(!!r.cash === !!r.bank, '平台入账日和资金流水号请同时填写或同时留空');
    if (t === O) {
      requireOk(/^[1-9]\d{0,5}$/.test(r.qty), '件数需为 1～999999 的整数');
      if (linked) {
        const q = r.quote;
        requireOk(exact(q,['sku','qty','unit']) && q.sku && q.sku === r.sku && q.qty === r.qty &&
          isAmount(q.unit) && q.unit * Number(q.qty) === r.cost, '成本库建议与当前规格、件数或货款不符，请重新核对');
      }
      requireOk(!r.cash || (r.cash >= r.date && r.income != null && r.fee != null), '登记销售入账需核对收入、手续费和入账日期');
      return;
    }
    requireOk(!r.returned || /^[1-9]\d{0,5}$/.test(r.returned), '退回件数请填正整数');
    requireOk((r.kind === '冲正') === !!r.ref && r.ref !== r.id, '冲正须填写另一条原事件号，其他类型留空');
    requireOk(!r.effect || effective(r), '仅已生效事件可填生效日');
    requireOk(r.status !== '已生效' || effective(r), '请填生效日，仅资金请选择待核');
    requireOk(!r.cash || (!waiting(r) && !ended(r)), '申请、拒绝或取消不能记账，实际撤回请另挂冲正');
    requireOk(r.kind !== '仅资金' || (r.cash && r.status === '待核'), '仅资金用于未核退款扣款，需填入账信息并选待核');
    requireOk(r.kind !== '仅资金' || (r.refund > 0 && !r.rebate && !r.comp && !r.extra && !r.recovery), '仅资金请只填本次平台退款扣款');
    if (effective(r) || r.cash) {
      if (r.kind === '冲正') requireOk(changes.some(k => r[k] > 0), '请填本次冲回的分项金额');
      else requireOk(r[relevant[r.kind]] !== null, '请填' + columns.events[relevant[r.kind]] + '，尚未确认请选待核并留空记账日');
      if (r.cash) requireOk([r.refund, r.comp, r.rebate].some(v => v > 0), '平台入账只含商家退款、费用退回和补偿');
    }
    if (r.kind !== '冲正') {
      requireOk(!r.recovery || !['待签收', '待验货', '报废'].includes(r.inspect), '待收、未验货或报废不可计入回收金额');
      requireOk(!r.recovery || r.kind !== '退款', '仅退款不可核回货值，请选退货退款或另记退件回收');
    }
  }

  function checkData(data) {
    requireOk(exact(data, [O, E, 'history']), '账本结构不符');
    const banks = new Set(), index = {};
    for (const t of [...types, 'history']) {
      requireOk(Array.isArray(data[t]) && data[t].length <= 50000, '每类最多 5 万行');
      index[t] = new Map();
      for (const r of data[t]) {
        if (t === 'history') {
          requireOk(exact(r, ['type','row','date']) && types.includes(r.type) && isDate(r.date), '修改记录不完整');
          checkRow(r.type, r.row);
          continue;
        }
        checkRow(t, r);
        requireOk(!index[t].has(r.id), '重复编号 ' + r.id);
        index[t].set(r.id, r);
        if (r.bank) {
          requireOk(!banks.has(r.bank), '资金流水号 ' + r.bank + ' 已使用，请核对重复入账');
          banks.add(r.bank);
        }
      }
    }
    const reversed = new Map();
    for (const r of data.events) {
      const o = index.orders.get(r.order);
      requireOk(!o || !r.effect || r.effect >= o.date, r.id + ' 生效日早于下单日');
      if (!r.ref) continue;
      const src = index.events.get(r.ref);
      requireOk(src && !src.ref && effective(src) && src.order && src.order === r.order &&
        (!r.effect || r.effect >= src.effect), r.id + ' 冲正须关联同一订单已生效的原事件，日期不能早于原事件');
      if (!effective(r) && !r.cash) continue;
      if (!reversed.has(r.ref)) reversed.set(r.ref, new Map());
      const sum = reversed.get(r.ref);
      for (const k of changes) {
        const n = (sum.get(k) || 0) + (r[k] ?? 0);
        requireOk(n <= (src[k] ?? 0), r.id + ' 的' + columns.events[k] + '累计冲正超过原额');
        sum.set(k, n);
      }
    }
    return true;
  }
  function valid(d) {
    try { return checkData(d); } catch { return false; }
  }

  // 一笔正回收从生效日起占用实物，累计全冲当天释放。校验写入时检查整个时间段，
  // 查历史时仅检查截至日仍有效的回收。保持 valid 对旧备份可读，不改存储结构。
  function recoveryOverlaps(events, cutoff, previous) {
    const reversed = new Map(), groups = new Map(), conflicts = new Map();
    const edits = new Set();
    if (previous) {
      const original = new Map(previous.map(r => [r.id, r]));
      for (const r of events) {
        const old = original.get(r.id);
        if (old === r) continue;
        if (old?.ref && old.recovery > 0) edits.add(old.ref);
        if (r.recovery > 0 && !r.ref) edits.add(r.id);
      }
      if (!edits.size) return conflicts;
    }
    for (const r of events) {
      if (!r.order || !effective(r) || !(r.recovery > 0) || (cutoff && r.effect > cutoff)) continue;
      if (r.ref) {
        const x = reversed.get(r.ref) || { amount:0, end:'' };
        x.amount += r.recovery;
        if (r.effect > x.end) x.end = r.effect;
        reversed.set(r.ref, x);
      } else {
        if (!groups.has(r.order)) groups.set(r.order, []);
        groups.get(r.order).push(r);
      }
    }
    for (const [order, rows] of groups) {
      if (rows.length < 2 || (previous && !rows.some(r => edits.has(r.id)))) continue;
      const seen = new Map();
      const maskFor = r => (r.detail ? 1 : 0) | (r.tracking ? 2 : 0) | (r.caseId ? 4 : 0);
      const shapes = new Set(rows.map(maskFor));
      if (!cutoff) rows.sort((a,b) => a.effect < b.effect ? -1 : a.effect > b.effect ? 1 : 0);
      for (const r of rows) {
        const undo = reversed.get(r.id);
        const end = undo?.amount === r.recovery ? undo.end : '9999-12-31';
        if (end <= (cutoff || r.effect)) continue;
        // 按双方都有的标识匹配。不同原明细或不同退件包可区分实物。
        // 没有共同的明细或包号时才依靠售后号，留空本身不能证明是两件。
        const mask = maskFor(r);
        const changed = !previous || edits.has(r.id);
        for (const other of shapes) {
          const common = mask & other;
          const key = JSON.stringify([Math.min(mask,other), Math.max(mask,other),
            common & 1 ? r.detail : '', common & 2 ? r.tracking : '', common === 4 ? r.caseId : '']);
          let pair = seen.get(key);
          if (!pair) { pair = new Map(); seen.set(key,pair); }
          // 每种标识组合只留结束最晚的原记录和改动记录，避免逐对扫描整单流水。
          const prior = pair.get(other * 2 + (changed ? 0 : 1));
          if (prior && prior.end > (cutoff || r.effect)) {
            conflicts.set(order, [prior.row, r]);
            break;
          }
          const store = mask * 2;
          if (!pair.has(store) || pair.get(store).end < end) pair.set(store,{ row:r, end });
          if (changed && (!pair.has(store+1) || pair.get(store+1).end < end)) pair.set(store+1,{ row:r, end });
        }
        if (conflicts.has(order)) break;
      }
    }
    return conflicts;
  }
  function checkWrite(next, data) {
    checkData(next);
    if (next.events === data.events) return;
    const conflicts = recoveryOverlaps(next.events, null, data.events);
    for (const [order, [a,b]] of conflicts) {
      throw Error('订单 ' + order + ' 的事件 ' + a.id + ' 和 ' + b.id +
        ' 疑似重复回收。同一退件只认一次货值或返款。不同实物请核对原明细号或退货物流代号，同包同明细可合并件数和金额。已记错请修改原记录或全额冲正后重录。');
    }
  }

  function toRow(t, fields, source, today) {
    const row = { source, saved: today };
    for (const k of keys(t)) {
      const s = String(fields[k] ?? '').trim();
      if (moneyKeys.includes(k)) {
        requireOk(!s || /^\d{1,8}(?:\.\d{1,2})?$/.test(s), columns[t][k] + '请填非负金额，最多 8 位整数和 2 位小数');
        row[k] = s ? Math.round(Number(s) * 100) : null;
      } else row[k] = s;
    }
    checkRow(t, row);
    return row;
  }

  // 旧模拟表只接受已知列，不能借表头混入并覆盖正式模板金额。
  const sampleColumns = {
    orders: '订单号 活动ID 规格ID 日期 件数 实际报价ID 发货方式 单件成交价 单件商家券 整单已扣券实收 整单货款 整单另付包装 整单另付运费 整单平台费 整单推广费',
    events: '流水ID 订单号 日期 类型 退给买家 退回货值或返款 另付费用 已获补偿',
  };
  function columnErrors(t, lines) {
    const normal = new Set([...Object.values(columns[t]), '来源', '录入或修改日']);
    const sample = new Set(sampleColumns[t].split(' '));
    const unknown = new Map();
    lines.forEach((line, i) => {
      const allowed = Object.hasOwn(line, t === O ? '整单已扣券实收' : '退给买家') ? sample : normal;
      for (const k of Object.keys(line)) {
        if (allowed.has(k)) continue;
        if (!unknown.has(k)) unknown.set(k, []);
        if (String(line[k] ?? '').trim() === '') continue;
        const ranges = unknown.get(k), last = ranges.at(-1);
        if (last && last[1] === i + 1) last[1]++;
        else ranges.push([i + 2, i + 2]);
      }
    });
    if (!unknown.size) return [];
    const messages = [];
    for (const [k, ranges] of unknown) {
      const rows = ranges.map(([a,b]) => a === b ? String(a) : a + '–' + b).join('、');
      messages.push('未识别列“' + k + '” · ' + (rows ? '第 ' + rows + ' 行有值' : '全列空白') +
        (/累计|快照/.test(k) ? '，请核实本次增量，不能导入累计值' : ''));
    }
    messages[0] += '。行号按非空行计，表头为第 1 行。保留原表，按模板整理副本。已扣过的不要再扣，确认另付且未计入的支出可在售后事件中另记“额外支出”。';
    return messages;
  }
  function imported(t, lines, data, today) {
    const invalid = columnErrors(t, lines);
    if (invalid.length) return { next:data, add:[], skipped:0, errors:invalid, simulation:false };
    const index = new Map(data[t].map(r => [r.id, r]));
    const add = [], errors = [];
    let skipped = 0, simulation = false;
    lines.forEach((line, i) => {
      try {
        const x = Object.fromEntries(keys(t).map(k => [k, line[columns[t][k]] ?? '']));
        const sim = t === O ? Object.hasOwn(line, '整单已扣券实收') : Object.hasOwn(line, '退给买家');
        if (sim) {
          simulation = true;
          requireOk(!line[columns[t].date] && !line['商家承担退款'] && !line['售后前商家收入'] &&
            !line['状态'] && !line['入账日'] && !line['生效日'], '混用了模拟和正式模板列，请分开核实口径');
          if (t === O) Object.assign(x, { income: line['整单已扣券实收'], date: line['日期'], basis: '实际' });
          else Object.assign(x, {
            id: line['流水ID'], date: line['日期'], effect: line['日期'], status: '已生效',
            kind: ({ 部分退款: '退款', 整单退货: '退货退款', 补发: '补发', 售后补偿: '补偿' })[line['类型']],
            buyer: line['退给买家'], refund: line['退给买家'], recovery: line['退回货值或返款'],
            extra: line['另付费用'],
          });
        }
        requireOk(!Object.keys(line).some(k => /累计|快照/.test(k)), '请先核实并换算本次增量，不能导入累计值');
        const r = toRow(t, x, (sim ? '模拟表' : '导入') + '第' + (i + 2) + '行', today);
        const old = index.get(r.id);
        if (old) {
          const diffs = keys(t).filter(k => old[k] !== r[k]);
          requireOk(!diffs.length, r.id + ' 同号冲突，请核对' + diffs.map(k => columns[t][k] +
            '（原 ' + (value(old, k) || '空') + '，新 ' + (value(r, k) || '空') + '）').join('、'));
          skipped++;
        } else { index.set(r.id, r); add.push(r); }
      } catch (e) { errors.push('第 ' + (i + 2) + ' 行 · ' + e.message); }
    });
    const next = { ...data, [t]: [...data[t], ...add] };
    try { checkWrite(next,data); } catch (e) { errors.push(e.message); }
    return { next, add, skipped, errors, simulation };
  }

  function demo() {
    const d = initial();
    const add = (t, x) => d[t].push(toRow(t, x, '虚构例题', x.date));
    for (const [id, date, qty, income, cost, shipping, fee, ad] of [
      ['A','2026-03-28',2,100,60,5,1,4], ['B','2026-04-04',1,40,24,4,0.4,2.6],
    ]) add(O, { id, date, sku: '示例'+id, qty, income, cost, shipping, packing: 1, fee, ad, basis: '实际', cash: date, bank: '销'+id });
    function record(id, date, kind, amounts, cash = date, order = 'A') {
      add(E, { id, order, date, kind, status: '已生效', effect: date, cash, bank: cash ? '账'+id : '', ...amounts });
    }
    record('R1','2026-03-30','退款',{ refund: 5, caseId:'S1', reason:'部分退款' });
    record('R2','2026-04-02','退货退款',{ refund: 50, caseId:'S2', reason:'退回一件', tracking:'包甲' });
    record('F1','2026-04-03','额外支出',{ extra:4, caseId:'S2', reason:'退回快递' },'');
    record('F2','2026-04-04','费用退回',{ rebate:0.5, caseId:'S2' });
    record('H1','2026-04-06','退件回收',{ recovery:30, returned:1, caseId:'S2', inspect:'可再售' },'');
    record('C1','2026-04-09','补偿',{ comp:2 });
    record('C2','2026-04-11','冲正',{ comp:2, ref:'C1' });
    record('R3','2026-04-28','退款',{ refund:3, caseId:'S3' },'2026-05-02','B');
    record('X','2026-04-29','仅资金',{ refund:6, status:'待核', effect:'' },'2026-04-29','');
    return d;
  }

  function report(data, month, cutoff) {
    const orders = [], events = [], funds = [], issues = [];
    const index = new Map(), cohorts = new Map(), checkedReturns = new Map();
    const conflicts = recoveryOverlaps(data.events, cutoff);
    let uncertainRecovery = false;
    const s = {
      refund:0, reversal:0, loss:0, returned:0, extra:0, rebate:0, comp:0, pending:0,
      debit:0, credit:0, unmatched:0, unmatchedDebit:0, matched:0, cash:0,
      profit:0, covered:0, received:0, paid:0, uncertain:0,
    };
    function issue(t, row, reason, amount = null) {
      issues.push({ t, row, reason, amount });
    }
    function post(t, row, order, matched, amount, refund) {
      if (!inMonth(row.cash, month) || row.cash > cutoff) return;
      funds.push({ t, row, order, matched, amount, refund });
      s.cash += amount;
      s.received += Math.max(0, amount);
      s.paid += Math.max(0, -amount);
      s.debit += Math.max(0, refund);
      s.credit += Math.max(0, -refund);
      if (matched) s.matched += amount;
      else {
        s.unmatched += amount;
        s.unmatchedDebit += Math.max(0, refund);
      }
    }
    for (const row of data.orders) {
      if (row.date > cutoff) continue;
      const missing = costs.filter(k => row[k] === null);
      const before = missing.length ? null : row.income - row.cost - row.shipping - row.packing - row.fee - row.ad;
      const o = { row, before, delta:0, thisMonth:0, refund:0, recovered:0, count:0, reasons:[], invalid:false };
      if (missing.length) o.reasons.push('缺' + missing.map(k => columns.orders[k]).join('、'));
      if (row.basis !== '实际') o.reasons.push('成本' + row.basis);
      if (!row.cash || row.cash > cutoff) o.reasons.push('销售未核入账');
      else post(O, row, row.id, true, row.income - row.fee, 0);
      orders.push(o);
      index.set(row.id, o);
    }
    for (const row of data.events) {
      if (!row.caseId || !effective(row) || row.effect > cutoff || row.recovery === null || row.ref) continue;
      if (!checkedReturns.has(row.order)) checkedReturns.set(row.order, new Set());
      checkedReturns.get(row.order).add(row.caseId);
    }
    for (const row of data.events) {
      const applied = effective(row) && row.effect <= cutoff;
      const paid = !!row.cash && row.cash <= cutoff;
      if (!applied && !paid && row.date > cutoff) continue;
      const o = index.get(row.order);
      const matched = !!o && applied;
      const reason = [];
      const conflict = conflicts.get(row.order);
      if (conflict?.includes(row)) {
        reason.push('疑似重复回收，请核对事件 ' + conflict[0].id + ' 与 ' + conflict[1].id);
      }
      const sign = signed(row);
      const refund = sign * (row.refund ?? 0);
      const amount = sign * ((row.comp ?? 0) + (row.rebate ?? 0)) - refund;
      const needsCash = [row.refund, row.comp, row.rebate].some(v => v > 0);
      if (paid) post(E, row, row.order, matched, amount, refund);
      if (!ended(row)) {
        if (!o) reason.push('未匹配原单');
        if (waiting(row)) reason.push(row.status);
        else if (!applied) reason.push(row.effect > cutoff ? '尚未生效' : '待核生效日或商家承担额');
        if (applied && !paid && needsCash) reason.push('生效未入账');
        if (['待签收','待验货'].includes(row.inspect)) reason.push(row.inspect);
        if (row.kind === '退货退款' && row.recovery === null &&
            !checkedReturns.get(row.order)?.has(row.caseId)) reason.push('退件回收待核');
      }
      if (matched) {
        o.delta += change(row);
        o.refund += refund;
        o.recovered += sign * (row.recovery ?? 0);
        o.count += sign * Number(row.returned || 0);
        if (!paid && refund) s.pending += refund;
        if (inMonth(row.effect, month)) {
          if (conflict && row.recovery > 0) uncertainRecovery = true;
          o.thisMonth += change(row);
          s.loss -= change(row);
          s.refund += Math.max(0, refund);
          s.reversal += Math.max(0, -refund);
          s.returned += sign * (row.recovery ?? 0);
          s.extra += sign * (row.extra ?? 0);
          s.rebate += sign * (row.rebate ?? 0);
          s.comp += sign * (row.comp ?? 0);
        }
      }
      if (reason.length) {
        issue(E, row, reason.join('、'), needsCash ? amount : null);
        if (o) o.reasons.push(row.id + ' ' + reason.join('、'));
      }
      events.push({ row, applied, paid, matched, delta: matched && !(conflict && row.recovery > 0) ? change(row) : null, reason: reason.join('、') });
    }
    for (const o of orders) {
      const r = o.row;
      const warnings = [];
      if (o.count > +r.qty || o.count < 0) warnings.push('退件数超范围');
      if (r.income !== null && o.refund > r.income) warnings.push('累计退款超收入');
      if (r.cost !== null && o.recovered > r.cost) warnings.push('回收超货款');
      if (conflicts.has(r.id)) {
        o.delta = o.thisMonth = o.recovered = null;
        warnings.push('疑似重复回收，待核实后再计暂余');
      }
      const own = [...o.reasons.filter(x => !x.includes(' ')), ...warnings];
      if (warnings.length) {
        o.invalid = true;
        o.reasons.push(...warnings);
      }
      o.profit = o.invalid || o.before === null || r.basis === '待核' ? null : o.before + o.delta;
      if (o.profit !== null) {
        s.profit += o.profit;
        s.covered++;
      }
      if (o.reasons.length) {
        if (own.length) issue(O, r, own.join('、'));
        s.uncertain++;
      }
      const period = r.date.slice(0,7);
      if (!cohorts.has(period)) cohorts.set(period,{ period, count:0, qty:0, covered:0, before:0, change:0, profit:0 });
      const c = cohorts.get(period);
      c.count++;
      c.qty += +r.qty;
      if (o.profit !== null) {
        c.covered++;
        c.before += o.before;
        c.change += o.thisMonth;
        c.profit += o.profit;
      }
    }
    if (!s.covered) s.profit = null;
    if (uncertainRecovery) s.loss = s.returned = null;
    if (!funds.length) s.cash = null;
    return { s, orders, events, funds, issues, cohorts: [...cohorts.values()].sort((a,b) => b.period.localeCompare(a.period)) };
  }

  function workbook(data, view, month, cutoff, shop, version) {
    const { s, orders, events, funds, issues } = view;
    const raw = (t, records) => [
      [...Object.values(columns[t]), '来源', '录入或修改日'],
      ...records.map(r => [...keys(t).map(k => moneyKeys.includes(k) ? asYuan(r[k]) : r[k]), r.source, r.saved]),
    ];
    return {
      月报: [
        ['店铺',shop], ['查询月',month], ['截至',cutoff], ['版本',version],
        ['范围','按当期记录重算，金额单位元。仅已提供的资金。订单为全部原单截至日累计，未含未匹配。'],
        ['本月平台净额',asYuan(s.cash)], ['已匹配净额',funds.length ? asYuan(s.matched) : ''], ['未匹配净额',funds.length ? asYuan(s.unmatched) : ''],
        ['平台流入合计',funds.length ? asYuan(s.received) : ''], ['平台流出合计',funds.length ? asYuan(s.paid) : ''],
        ['本月退款扣款',funds.length ? asYuan(s.debit) : ''], ['其中未匹配扣款',funds.length ? asYuan(s.unmatchedDebit) : ''], ['退款冲回入账',funds.length ? asYuan(s.credit) : ''],
        ['已关联生效退款',asYuan(s.refund)], ['生效冲回',asYuan(s.reversal)], ['截至日已关联未扣退款净额',asYuan(s.pending)],
        ['回收货值或返款',asYuan(s.returned)], ['额外支出',asYuan(s.extra)], ['费用退回',asYuan(s.rebate)],
        ['补偿净额',asYuan(s.comp)], ['本月已关联售后净损失',asYuan(s.loss)],
        ['原单累计暂余',asYuan(s.profit)], ['可计原单',s.covered], ['原单总数',orders.length], ['待核项',issues.length],
      ],
      下单月归属: [
        ['原下单月','总订单数','件数','可计订单数','可计售后前结余','可计当月变动','截至日可计暂余'],
        ...view.cohorts.map(c => [c.period,c.count,c.qty,c.covered,...[c.before,c.change,c.profit].map(n=>c.covered ? asYuan(n) : '')]),
      ],
      订单利润: [
        ['订单号','下单日','规格ID','售后前结余','本月售后变动','累计售后变动','截至日暂余','待核事项'],
        ...orders.map(o => [o.row.id,o.row.date,o.row.sku,asYuan(o.before),asYuan(o.thisMonth),asYuan(o.delta),asYuan(o.profit),o.reasons.join('、')]),
      ],
      订单原值: raw(O, orders.map(o => o.row)),
      售后事件: raw(E, events.map(e => e.row)),
      本月资金: [
        ['资金流水号','入账日','订单号','来源','来源编号','净额','退款扣款含冲回','关联'],
        ...funds.map(f => [f.row.bank,f.row.cash,f.order,f.t === O ? '销售减手续费' : f.row.kind,f.row.id,asYuan(f.amount),asYuan(f.refund),f.matched ? '已匹配' : '未匹配']),
      ],
      待核差额: [
        ['来源','编号','订单号','原因','平台变动或待入账额','原行'],
        ...issues.map(i => [i.t === O ? '订单' : '售后',i.row.id,i.t === O ? i.row.id : i.row.order,i.reason,asYuan(i.amount),i.row.source]),
      ],
      修改前记录: [
        ['修改日','类别','编号','修改前内容'],
        ...data.history.map(h => [h.date,h.type === O ? '订单' : '事件',h.row.id,
          keys(h.type).map(k => columns[h.type][k] + ' ' + value(h.row,k)).join(' · ')]),
      ],
    };
  }

  function render(root, api) {
    const esc = api.esc, money = api.money, find = s => root.querySelector(s);
    const title = t => t === O ? '订单' : '售后事件';
    const button = (cmd, label, cls = '', id = '') =>
      `<button type="button" class="${cls}" data-lg="${cmd}" data-id="${esc(id)}">${label}</button>`;
    const ledgerMonth = d => {
      let last = '';
      for (const row of [...d.orders,...d.events])
        for (const k of dates) if (row[k] && row[k] > last && row[k] <= api.today()) last = row[k];
      return (last || api.today()).slice(0,7);
    };
    let data = api.data, example = false, month = ledgerMonth(data), cutoff = monthEnd(month);
    let view, tab = O, filter = '', scope = 'all', page = 0, dirty = false, busy = false;
    let dialog, submit, action, upload, onEdit;
    const number = n => `<td class="num ${n < 0 ? 'ds-bad' : ''}">${money(n)}</td>`;
    const cell = s => `<td>${esc(s || '—')}</td>`;
    const edit = (t,row) => button('edit-' + t,'查看 / 修改','link',row.id);
    const mark = (yes) => { dirty = yes; api.dirty(yes); };
    const tabNames = { orders:'订单利润', events:'退款与退货', funds:'平台资金', issues:'待核', cohorts:'下单月归属', history:'修改记录' };

    function draw() {
      view = report(data, month, cutoff);
      const { s, orders, issues, funds } = view;
      const card = (name, amount, sub) => `<div class="ds-stat"><span>${name}</span><strong class="${amount < 0 ? 'ds-bad' : ''}">${money(amount)}</strong><small>${sub}</small></div>`;
      root.innerHTML = `<div class="ds-title"><div><h1>月度对账</h1>
        <p>${example ? '虚构示例 · 修改仅在本页有效，不写入店铺' : esc(api.shop) + ' · 按整单记账，同一笔退款只扣一次'}</p></div>
        <div class="ds-actions">${button('demo', example ? '退出示例' : '试用两月示例')}
        ${button('import','导入或粘贴')}${button('order','新增订单')}${button('event','登记售后','primary')}</div></div>
        <div class="ds-tools lg-period">
          <label>查询月 <input aria-label="查询月" type="month" min="1900-01" max="2199-12" value="${month}" data-lg-field="month"></label>
          <label>截至 <input aria-label="截至日" type="date" min="${month}-01" max="${monthEnd(month)}" value="${cutoff}" data-lg-field="cutoff"></label>
          ${button('prev','上月')}${button('next','下月')}${button('export','导出月报 XLSX','lg-export')}
        </div>
        <div class="ds-stats">
          ${card('本月平台净额',s.cash,funds.length ? '已匹配 ' + money(s.matched) + ' · 未匹配 ' + money(s.unmatched) : '尚无平台资金记录')}
          ${card('原单累计暂余',s.profit,'截至当日 · 可计 ' + s.covered + ' / ' + orders.length + ' 单')}
          ${card('本月已关联生效退款',s.refund,'本月冲回 ' + money(s.reversal) + ' · 累计待扣 ' + money(s.pending))}
          ${card('本月退款扣款',funds.length ? s.debit : null,funds.length ? '其中未匹配 ' + money(s.unmatchedDebit) + ' · 冲回 ' + money(s.credit) : '需提供实际入账记录')}
        </div>
        ${view.s.returned === null ? '<p class="ds-bad">疑似重复回收，本月回收与售后净损失暂不合计。请在待核清单核对原明细、退货包及冲正。</p>' : ''}
        <div class="ds-panel lg-body">
          <div class="lg-strip">${Object.entries(tabNames).map(([k,v]) =>
            `<button data-lg="tab" data-id="${k}" aria-pressed="${tab === k}">${v}${k === 'issues' ? ' ' + issues.length : ''}</button>`).join('')}</div>
          <div class="ds-tools">
            <select aria-label="明细范围" class="ds-input" data-lg-field="scope">
              <option value="all">全部截至日记录</option>
              <option value="month">${tab === O ? '本月下单' : tab === E ? '本月有变动' : '本月记录'}</option>
            </select>
            <input class="ds-input" data-lg-field="search" aria-label="搜索明细" placeholder="订单号、流水号或规格" value="${esc(filter)}">
            <small class="lg-count"></small>
          </div>
          <div class="lg-rows"></div>
          <p class="lg-note">本月按生效日计售后净损失 <b>${money(s.loss)}</b>，含新增支出 ${money(s.extra)}、回收 ${money(s.returned)}、退费 ${money(s.rebate)} 和净补偿 ${money(s.comp)}。另有 ${s.uncertain} 笔原单需核对。</p>
          <details><summary>金额口径与跨月规则</summary>
            <p>平台净额只含已登记入账流水，销售按收入减平台费，售后按费用退回与补偿减退款。未匹配也计入资金，不改订单。款项分次发生时按独立流水拆成增量，不能重复录入累计值。</p>
            <p>订单暂余按下单日归组，原收入减货款、发出运包、另扣手续费及推广，再减截至日已关联生效售后净损失。未入账的生效退款也扣一次，到账不再扣。未核及估算见待核清单。缺金额的原单不纳入累计暂余。</p>
            <p>查询月限制资金及当月生效额，原单累计包含之前月份。下方筛选只影响明细。月报按现有记录重算，请另存导出文件保留当时版本。未提供的流水不代表实际为零。</p>
          </details>
        </div><dialog class="ds-dialog" aria-labelledby="lg-heading"></dialog>`;
      dialog = find('dialog');
      dialog.oncancel = e => { e.preventDefault(); cancel(); };
      find('[data-lg-field=scope]').value = scope;
      find('[data-lg-field=scope]').hidden = ['funds','issues','cohorts'].includes(tab);
      find('[data-lg-field=search]').hidden = tab === 'cohorts';
      rows();
    }
    function rows() {
      const table = {
        orders:['订单号','下单日','规格 / 件数','售后前','当月变动','累计暂余','状态','操作'],
        events:['事件号','订单号','类型','生效日','入账日','订单变动','状态','操作'],
        funds:['流水号','入账日','订单号','类型','平台净额','匹配','操作'],
        issues:['类别','编号','原单','待核原因','涉及平台金额','操作'],
        cohorts:['原下单月','原单','件数','可计单数','可计售后前','可计当月变动','截至日可计暂余'],
        history:['修改日','来源','编号','修改前记录','操作'],
      };
      const source = tab === 'history' ? data.history : view[tab];
      const items = source.filter(x => {
        if (tab === 'cohorts') return true;
        const r = x.row;
        if (scope === 'month' && (tab === 'history' ? !inMonth(x.date,month) : tab === O ? !inMonth(r.date,month)
          : tab === E && !dates.some(k => inMonth(r[k],month) && r[k] <= cutoff))) return false;
        return !filter || [...ids,'reason','kind'].some(k => r[k]?.toLowerCase().includes(filter.toLowerCase()));
      }).reverse();
      const size = 40, pages = Math.max(1, Math.ceil(items.length/size));
      page = Math.max(0, Math.min(page,pages-1));
      const list = items.slice(page*size, page*size + size).map(x => {
        if (tab === 'cohorts') return '<tr>'+cell(x.period)+cell(x.count)+cell(x.qty)+cell(String(x.covered))+
          [x.before,x.change,x.profit].map(n=>number(x.covered ? n : null)).join('')+'</tr>';
        const r = x.row;
        let body;
        if (tab === O) body = cell(r.id) + cell(r.date) + cell((r.sku || '未填规格') + ' / ' + r.qty) +
          number(x.before) + number(x.thisMonth) + number(x.profit) + cell(x.reasons.length ? '待核 · '+x.reasons.length : '已列齐') +
          '<td>' + edit(O,r) + button('event','记售后','link',r.id) + '</td>';
        if (tab === E) body = cell(r.id)+cell(r.order)+cell(r.kind)+cell(r.effect)+cell(r.cash)+number(x.delta)+
          cell(x.reason || r.status)+'<td>'+edit(E,r)+'</td>';
        if (tab === 'funds') body = cell(r.bank)+cell(r.cash)+cell(x.order)+cell(r.kind || '销售减费')+number(x.amount)+
          cell(x.matched ? '已匹配' : '未匹配')+'<td>'+edit(x.t,r)+'</td>';
        if (tab === 'issues') body = cell(title(x.t))+cell(r.id)+cell(r.order || (x.t === O ? r.id : ''))+cell(x.reason)+
          number(x.amount)+'<td>'+edit(x.t,r)+'</td>';
        if (tab === 'history') body = cell(x.date)+cell(title(x.type))+cell(r.id)+cell(r.source)+
          '<td>'+button('old','查看旧值','link',String(data.history.indexOf(x)))+'</td>';
        return '<tr>'+body+'</tr>';
      });
      find('.lg-count').textContent = '共 ' + items.length + ' 条';
      find('.lg-rows').innerHTML = list.length ? `<div class="ds-scroll"><table class="ds-table"><thead><tr>${table[tab].map(h=>'<th>'+h+'</th>').join('')}</tr></thead>
        <tbody>${list.join('')}</tbody></table></div>${pages > 1 ? '<div class="ds-tools lg-pages">'+button('back','上一页')+(page+1)+' / '+pages+button('forward','下一页')+'</div>' : ''}` :
        `<div class="lg-empty">${!data.orders.length && !data.events.length ? '从一笔订单开始，或先试用两月示例。' :
          tab === 'funds' ? '此范围没有已登记的入账流水。' : '当前范围没有记录，请检查日期或搜索条件。'}</div>`;
    }
    function popup(name, body, label) {
      submit = action = upload = onEdit = null;
      dialog.innerHTML = `<div class="lg-row"><h2 id="lg-heading">${name}</h2>${button('cancel','关闭','plain')}</div>
        ${body}<div class="lg-error ds-bad" role="alert"></div>
        <div class="ds-actions lg-end">${button('cancel','取消')}${label ? button('submit',label,'primary') : ''}</div>`;
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    }
    async function cancel() {
      if (busy || (dirty && !(await api.confirm('放弃本次填写？','尚未保存的内容将丢失。','放弃')))) return;
      dialog.close();
      mark(false);
    }
    function fail(msg) {
      if (dialog.open) {
        const el = find('.lg-error');
        el.textContent = msg;
        el.scrollIntoView({block:'nearest'});
      } else api.toast(msg);
    }
    async function commit(next, t, date, msg) {
      checkWrite(next,data);
      if (!example && !(await api.save(next))) {
        fail('保存未完成，输入仍保留。请核查本机存储后重试。');
        return;
      }
      const empty = !data.orders.length && !data.events.length;
      data = next;
      mark(false);
      dialog.close();
      if (date && (empty || date > cutoff)) {
        month = date.slice(0,7);
        cutoff = monthEnd(month);
      }
      tab = t; scope = 'all'; page = 0; filter = '';
      draw();
      api.toast(example ? '已更新示例副本，未写入店铺' : msg);
    }
    const field = (t, k, v, locked) => {
      const name = columns[t][k], attrs = `name="${k}"${locked ? ' disabled' : ''}`;
      const ph = moneyKeys.includes(k) ? '元' : k === 'id' ? '填写唯一代号' : k === 'order' ? '可稍后匹配' : '';
      const mode = moneyKeys.includes(k) ? 'decimal' : ['qty','returned'].includes(k) ? 'numeric' : 'text';
      return `<label>${name}${['id','date','qty'].includes(k) ? ' *' : ''}${options[k]
        ? `<select ${attrs}>${options[k].map(x=>`<option value="${x}"${x === v ? ' selected' : ''}>${x || '未登记'}</option>`).join('')}</select>`
        : `<input ${attrs} type="${dates.includes(k) ? 'date' : 'text'}" inputmode="${mode}" maxlength="100" placeholder="${ph}" value="${esc(v)}">`}</label>`;
    };
    function editor(t, old, order = '', readonly = false) {
      const start = { order, qty: '1', date:api.today(), status:'待核', kind:'退款', basis:'实际' };
      const block = names => names.split(' ').map(k=>field(t,k,old ? value(old,k) : start[k] || '', readonly || (old && k === 'id'))).join('');
      const note = s => '<p class="ds-wide lg-note">'+s+'</p>';
      const o = t === O;
      const related = old && (o ? view.orders.find(x=>x.row.id === old.id)?.reasons.join('、') : view.events.find(x=>x.row.id === old.id)?.reason);
      const body = `<div class="ds-form">
        ${note(old ? esc(old.source)+' · 录入或修改于 '+esc(old.saved) + (!readonly && related ? ' · '+esc(related) : '') : '仅用脱敏代号。金额单位元，带 * 必填。')}
        ${o ? block('id date sku qty') +
          (!readonly ? '<div class="ds-wide">'+(api.version !== '0.2' ? button('suggest','按规格查询成本建议','link') : '')+'<span class="lg-suggest" role="status"></span></div>' : '') +
          note('一行一整单。收入已扣商家券，尚未扣售后与下列费用。各项填整单总额，确认没有才填 0。无法还原的收入留空。') +
          block('income cost shipping packing fee ad basis') +
          note('销售入账按收入减另扣平台费，其他支出在平台外。仅在同笔入账已核对时填写日期及唯一流水号。') + block('cash bank')
          : block('id order caseId date kind status') +
          note('生效日影响订单，平台入账日只影响资金。申请中不记账。仅有退款扣款时选“仅资金、待核”，之后修改同一条补配。') +
          block('effect cash bank ref') +
          note('只填这次增量，未涉及的分项留空。买家退款额仅备查。商家承担金额不明选待核。冲正填原事件号及冲回分项正数。') +
          block('refund buyer extra recovery rebate comp') +
          note('同一退件只能回收一次。不同实物请填可区分的原明细号或退货物流代号，同包同明细可合并登记。额外支出及回收不进平台资金。') +
          block('reason tracking returned inspect detail')}
        </div>`;
      popup((readonly ? '修改前的' : old ? '修改' : '新增') + title(t), body, readonly ? '' : '保存'+title(t));
      const input = k => find('[name="'+k+'"]');
      if (readonly) return;
      if (!old) input('id').focus();
      let suggestion, adopted = old?.quote, stale = false;
      if (adopted) find('.lg-suggest').textContent = '已采用成本库快照，每件 '+money(adopted.unit)+' × '+adopted.qty+' 件。';
      const matches = q => q.sku === input('sku').value.trim() && q.qty === input('qty').value.trim();
      action = async cmd => {
        if (cmd === 'suggest' || cmd === 'use') {
          try { await api.assertFresh(); }
          catch (err) {
            if (suggestion) find('.lg-suggest').textContent = '';
            suggestion = null;
            return fail(err.message || '无法核实本店最新价格，请保留输入并刷新后重试。');
          }
        }
        if (cmd === 'suggest') {
          const p = api.lookup(input('sku').value.trim());
          const qty = input('qty').value.trim();
          const c = p && api.cents(p.cost);
          suggestion = null;
          if (input('cost').value.trim()) return fail('货款已有输入，不会覆盖。');
          if (c == null || !/^[1-9]\d{0,5}$/.test(qty) || !isAmount(c * +qty)) return fail('请核对件数、规格和在用成本。');
          suggestion = { sku:input('sku').value.trim(), qty, unit:c };
          find('.lg-suggest').innerHTML = ' '+esc(p.name)+' · 每件 '+money(c)+' × '+qty+' '+button('use','采用 '+money(c * +qty),'link');
        }
        if (cmd === 'use' && suggestion && matches(suggestion) && !input('cost').value.trim()) {
          adopted = suggestion;
          stale = false;
          input('cost').value = (adopted.unit * Number(adopted.qty) / 100).toFixed(2);
          input('basis').value = '估算';
          find('.lg-error').textContent = '';
          mark(true);
          find('.lg-suggest').textContent = '已采用估算，保存前请按实际费用核对。';
        }
      };
      onEdit = el => {
        if (['qty','sku','cost'].includes(el.name) && find('.lg-suggest')) {
          suggestion = null;
          if (el.name === 'cost') {
            adopted = null;
            if (el.value.trim()) stale = false;
          } else if (adopted && !matches(adopted)) {
            adopted = null;
            stale = true;
            input('cost').value = '';
            input('basis').value = '待核';
          }
          find('.lg-suggest').textContent = stale ? '规格或件数已变，原建议货款已清空。请重新查询并采用，或手填整单货款。' : '';
        }
      };
      submit = async () => {
        if (stale || (adopted && !matches(adopted))) return fail('规格或件数已变，请重新采用成本建议或手填整单货款。');
        const x = Object.fromEntries(keys(t).map(k=>[k,input(k).value]));
        const row = toRow(t,x,old ? old.source : '手填',api.today());
        if (adopted) row.quote = adopted;
        if (t === E && old?.cash && (!row.cash || ended(row) || waiting(row)))
          return fail('原事件已有平台入账，请保留原流水，实际撤回请另记冲正。');
        if (!old && data[t].some(r=>r.id === row.id)) return fail('该编号已存在，请在明细中查看或修改。');
        const next = { ...data, [t]: old ? data[t].map(r=>r === old ? row : r) : [...data[t], row] };
        if (old) {
          if (keys(t).every(k=>old[k] === row[k]) && JSON.stringify(old.quote) === JSON.stringify(row.quote)) { mark(false); dialog.close(); return; }
          next.history = [...data.history, { type:t, row:old, date:api.today() }];
        }
        await commit(next,t,row.date,'已保存'+title(t));
      };
    }

    function importer() {
      popup('导入或粘贴', `<p class="lg-note">按表头读取 UTF-8 CSV、TSV 或 XLSX 首表。每批仅一种记录。仅用脱敏列和本次增量，编号设为文本。遇到未识别列将停止整批导入。</p>
        <div class="ds-tools">
          <select class="ds-input" name="table" aria-label="表格类型"><option value="orders">订单</option><option value="events">售后事件</option></select>
          ${button('template','下载模板')}${button('headers','填入表头')}
        </div>
        <div class="ds-form">
          <label class="ds-wide">选择本机文件<input type="file" accept=".csv,.tsv,.xlsx,.txt" name="file"></label>
          <label class="ds-wide">或粘贴含表头的表格<textarea rows="6" name="paste" placeholder="从表格复制，在这里粘贴"></textarea></label>
        </div>
        <p class="lg-note lg-instructions"></p>
        ${button('preview','检查数据')}<div class="lg-preview" role="status"></div>`,'确认导入');
      const area = find('[name=paste]'), select = find('[name=table]'), preview = find('.lg-preview');
      const confirm = find('[data-lg=submit]');
      let candidate;
      function clear() {
        candidate = null;
        confirm.disabled = true;
        preview.textContent = find('.lg-error').textContent = '';
        find('.lg-instructions').textContent = select.value === O
          ? '填售后前已扣券收入。按整单填所有费用，无费用填 0。成本依据填实际、估算或待核。'
          : '登记日必填。申请中、审核中、已拒绝、已取消、待核不影响订单。已生效须填生效日。平台入账须填唯一资金流水号。';
      }
      clear();
      onEdit = clear;
      upload = async file => {
        clear();
        const previous = area.value;
        const text = await api.read(file);
        if (area.value !== previous) return fail('读取时粘贴区已变动，保留当前内容，请重新选择文件。');
        area.value = text;
        mark(true);
        inspect();
      };
      function inspect() {
        clear();
        const t = select.value;
        const lines = api.parse(area.value);
        const result = imported(t,lines,data,api.today());
        const { add, skipped, errors, simulation } = result;
        const brief = add.slice(0,4).map(r=>`<li>${esc(r.id)} · ${r.date} · ${t === O ? '收入 '+money(r.income) : esc(r.kind)+' '+esc(r.status)}</li>`).join('');
        preview.innerHTML = `<b>${lines.length} 行 · 新增 ${add.length} · 跳过重复 ${skipped} · 错误 ${errors.length}</b>
          ${simulation ? '<p class="ds-warn">检测到开发样本格式。仅限虚构样本，按买家退款全由商家承担、售后当日生效处理，未提供平台入账。请确认口径后再导入。</p>' : ''}
          <ul>${brief}</ul>${errors.length ? '<p class="ds-bad">整批未写入。请在副本中核对，已有记录可在明细中修改。</p><div class="lg-errors">'+errors.map(x=>'<p>'+esc(x)+'</p>').join('')+'</div>' : ''}`;
        preview.scrollIntoView({block:'nearest'});
        if (add.length && !errors.length) {
          candidate = result;
          confirm.disabled = false;
        }
      }
      action = async cmd => {
        const t = select.value;
        if (cmd === 'preview') inspect();
        if (cmd === 'template') {
          const head = Object.values(columns[t]);
          await api.download(title(t)+'模板.xlsx',[head]);
        }
        if (cmd === 'headers') {
          if (area.value && !await api.confirm('替换粘贴区？','现有输入将由空表头替换。','替换')) return;
          clear();
          area.value = Object.values(columns[t]).join('\t')+'\n';
          mark(true);
          area.focus();
        }
      };
      submit = async () => {
        if (!candidate) return fail('请先检查输入');
        const { next, add, skipped } = candidate;
        const latest = add.reduce((m,r) => r.date > m ? r.date : m,'');
        await commit(next,select.value,latest,'已新增 '+add.length+' 条，跳过重复 '+skipped+' 条');
      };
    }
    function setMonth(m) {
      if (!/^((19|20|21)\d{2})-(0[1-9]|1[012])$/.test(m)) return;
      month = m;
      cutoff = monthEnd(month);
      page = 0;
      draw();
    }
    root.oninput = e => {
      const el = e.target;
      if (el.dataset.lgField === 'search') {
        filter = el.value.trim(); page = 0; rows();
      } else if (dialog.contains(el) && el.name) {
        mark(true);
        find('.lg-error').textContent = '';
        onEdit?.(el);
      }
    };
    root.onchange = async e => {
      const el = e.target;
      if (el.dataset.lgField === 'month') {
        if (el.value && el.validity.valid) setMonth(el.value);
        else el.value = month;
      }
      if (el.dataset.lgField === 'cutoff') {
        if (isDate(el.value) && inMonth(el.value, month)) {
          cutoff = el.value; page = 0; draw();
        } else { el.value = cutoff; api.toast('请选择查询月内的截止日期'); }
      }
      if (el.dataset.lgField === 'scope') { scope = el.value; page = 0; rows(); }
      if (el.name === 'file' && el.files.length && upload) {
        busy = true;
        try { await upload(el.files[0]); } catch (err) { fail(err.message); }
        finally { busy = false; el.value = ''; }
      }
    };
    root.onclick = async e => {
      const b = e.target.closest('[data-lg]');
      if (!b || busy) return;
      const cmd = b.dataset.lg, id = b.dataset.id;
      if (cmd === 'cancel') return cancel();
      busy = true;
      try {
        if (dialog.open) {
          if (cmd === 'submit') await submit?.();
          else await action?.(cmd);
          return;
        }
        if (cmd === 'demo') {
          example = !example;
          data = example ? demo() : api.data;
          filter = ''; tab = O; scope = 'all';
          setMonth(example ? '2026-04' : ledgerMonth(data));
        } else if (cmd === 'tab') {
          tab = id; scope = 'all'; filter = ''; page = 0; draw();
        } else if (cmd === 'prev' || cmd === 'next') {
          const dt = new Date(month+'-01');
          dt.setUTCMonth(dt.getUTCMonth()+(cmd === 'prev' ? -1 : 1));
          setMonth(dt.toISOString().slice(0,7));
        } else if (cmd === 'back' || cmd === 'forward') {
          page += cmd === 'back' ? -1 : 1; rows();
        } else if (cmd === 'order') editor(O);
        else if (cmd === 'event') editor(E,null,id);
        else if (cmd === 'old') {
          const h = data.history[+id];
          editor(h.type,h.row,'',true);
        } else if (cmd.startsWith('edit-')) {
          const t = cmd.slice(5);
          editor(t,data[t].find(r=>r.id === id));
        } else if (cmd === 'import') importer();
        else if (cmd === 'export') {
          const name = example ? '虚构示例' : api.shop;
          await api.book(name+'-月度对账-'+cutoff+'.xlsx',workbook(data,view,month,cutoff,name,api.version));
        }
      } catch (err) { fail(err.message); }
      finally { busy = false; }
    };
    draw();
  }

  window.DS.register('ledger', { initial, valid, render, demo, report, imported, workbook, toRow });
})();

