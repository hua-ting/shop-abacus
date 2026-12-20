// Per-store workspace. Database changes use a revision check in a single IndexedDB transaction.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const clone = structuredClone;
  const version = window.DSVersion;
  const modules = new Map();
  const routes = {
    single: ['利润试算', 'calculator'],
    ledger: ['月度对账', 'receipt'],
    catalog: ['商品成本库', 'package'],
    batch: ['批量核算', 'list-details'],
  };
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const icon = (name) => '<i aria-hidden="true">' + (icons[name] || '') + '</i>';
  const today = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const uid = () => crypto.randomUUID();
  const cents = (raw) => {
    const v = String(raw ?? '').trim();
    if (!/^\d{1,11}(?:\.\d{1,2})?$/.test(v)) return null;
    const [n, f = ''] = v.split('.');
    return Number(n) * 100 + Number(f.padEnd(2, '0'));
  };
  const money = (n) =>
    !Number.isSafeInteger(n)
      ? '—'
      : (n < 0 ? '−' : '') +
        '¥' +
        (Math.abs(n) / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const singleKey = (id) => 'local-order-margin:v1' + (id === 'home' ? '' : ':' + id);
  let active = 'single',
    current,
    base,
    dirty = false,
    locked = false,
    sequence = 0,
    db,
    ready,
    timer;
  const keys = () => ['single', ...Object.keys(routes).filter((x) => modules.has(x))];
  const emptyShop = (name, id = uid()) => ({ id, name, rev: 0, parts: {} });
  current = emptyShop('我的店铺', 'home');
  const messageNode = $('ds-message');
  function toast(s) {
    clearTimeout(timer);
    const n = messageNode;
    (Array.from(document.querySelectorAll('dialog[open]')).at(-1) || document.body).append(n);
    n.textContent = s;
    n.hidden = false;
    timer = setTimeout(() => {
      n.hidden = true;
      document.body.append(n);
    }, 4300);
  }
  function warn(text) {
    const el = $('ds-warning');
    el.textContent = text;
    el.hidden = !text;
  }
  function confirm(title, msg, label = '确认') {
    const d = $('ds-confirm');
    if (d.open) return Promise.resolve(false);
    d.innerHTML =
      '<h2 id="ds-confirm-title">' +
      esc(title) +
      '</h2><p class="ds-explain">' +
      esc(msg) +
      '</p><div class="ds-actions"><button autofocus>取消</button><button class="primary">' +
      esc(label) +
      '</button></div>';
    return new Promise((resolve) => {
      const [no, yes] = d.querySelectorAll('button');
      d.returnValue = '';
      no.onclick = () => d.close('cancel');
      yes.onclick = () => d.close('yes');
      d.onclose = () => resolve(d.returnValue === 'yes');
      d.showModal();
    });
  }
  function connect() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('ds-storebooks-1', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('shops', { keyPath: 'id' });
      req.onsuccess = () => {
        db = req.result;
        db.onversionchange = () => {
          db.close();
          db = null;
          warn('本机数据库已更新，请重新打开文件。');
        };
        resolve();
      };
      req.onerror = req.onblocked = () => reject(new Error('浏览器无法打开本机数据库'));
    });
  }
  function readAll() {
    return new Promise((resolve, reject) => {
      const r = db.transaction('shops').objectStore('shops').getAll();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  function readShop(id) {
    return new Promise((resolve, reject) => {
      if (!db) return reject(new Error('暂时无法读取本店记录，请保留输入，检查本机存储后重试'));
      const r = db.transaction('shops').objectStore('shops').get(id);
      r.onsuccess = () => r.result ? resolve(r.result) : reject(new Error('找不到本店记录，请保留输入并重新打开网页'));
      r.onerror = () => reject(new Error('读取本店记录失败，请保留输入并重试'));
    });
  }
  function commit(record, create = false) {
    if (!db) throw new Error('本机数据存储不可用，请换用正常窗口并允许本地存储');
    return new Promise((resolve, reject) => {
      const tx = db.transaction('shops', 'readwrite'),
        store = tx.objectStore('shops');
      let problem;
      tx.oncomplete = () => resolve(record);
      tx.onabort = () => reject(new Error(problem || '本机写入失败，原数据未更改。请检查存储空间。'));
      const req = create ? store.getAll() : store.get(record.id);
      req.onsuccess = () => {
        const prev = req.result;
        if (
          create
            ? prev.some((x) => x.id === record.id || x.name === record.name)
            : !prev || prev.rev !== record.rev
        ) {
          problem = create
            ? '该店铺代号已存在，请换一个'
            : '此店铺已在另一窗口更新。为避免覆盖，请保留当前输入并重新打开网页';
          tx.abort();
          return;
        }
        record.rev++;
        store.put(record);
      };
    });
  }
  function dataOf(k, rec = current) {
    if (rec.parts[k] !== undefined) return rec.parts[k];
    return modules.get(k).initial();
  }
  function checked(k, data) {
    if (!data || typeof data !== 'object' || modules.get(k).valid(data) !== true)
      throw Error(routes[k][0] + '格式不完整，未写入本机');
  }
  function safeJSON(s) {
    return JSON.parse(s, (k, v) => {
      if (['__proto__', 'prototype', 'constructor'].includes(k)) throw Error('备份中有不支持的键名');
      return v;
    });
  }
  async function init() {
    try {
      await connect();
      let list = await readAll();
      if (!list.some((x) => x.id === 'home')) {
        try {
          await commit(current, true);
        } catch (e) {
          if (!(await readAll()).some((x) => x.id === 'home')) throw e;
        }
        list = await readAll();
      }
      let last;
      try {
        last = localStorage.getItem('ds-active-store-v1');
      } catch {}
      current = list.find((x) => x.id === last) || list.find((x) => x.id === 'home');
      updateShop();
    } catch (e) {
      db = null;
      warn('本机数据库不可用，不能保存新模块数据。利润试算仍可使用。请在允许本地存储的普通浏览器窗口打开。');
    }
  }
  function updateShop() {
    DSSingle.switchTo(singleKey(current.id));
    setCapacity(jsonSize(current.parts));
    $('ds-current').textContent = current.name;
    $('ds-store').title = '当前店铺 · ' + current.name;
    try {
      localStorage.setItem('ds-active-store-v1', current.id);
    } catch {}
  }
  async function canLeave(all = false) {
    if (locked) {
      toast('正在写入，请稍后重试');
      return false;
    }
    if (!dirty && !(all && DSSingle.dirty())) return true;
    return confirm(
      '放弃未保存的修改？',
      '已保存的本机记录会保留。离开后，当前未保存的录入内容将丢失。',
      '放弃修改',
    );
  }
  function apiFor(k) {
    const epoch = sequence;
    async function assertFresh() {
      const origin = current;
      const changed = () => epoch !== sequence || current !== origin || locked;
      if (changed()) throw Error('页面已切换或正在保存，未取价，请核对当前店铺后重试。');
      const latest = await readShop(origin.id);
      if (changed()) throw Error('页面已切换或正在保存，未取价，请核对当前店铺后重试。');
      if (latest.rev !== origin.rev)
        throw Error('本店已在另一窗口更新，报价可能已过期。未带入报价，请保留草稿并重新打开网页核对。');
    }
    const api = {
      ...DSFiles,
      shop: current.name,
      version,
      data: clone(dataOf(k)),
      icon,
      esc,
      today,
      uid,
      money,
      cents,
      confirm,
      toast,
      go,
      assertFresh,
      sample: (name) => DSSamples[name] || '',
      lookup: (sku) =>
        modules.has('catalog')
          ? clone(modules.get('catalog').lookup(dataOf('catalog'), String(sku ?? '').trim()))
          : null,
      products: () =>
        modules.has('catalog') ? clone(modules.get('catalog').products(dataOf('catalog'))) : [],
      dirty: (value) => {
        if (epoch === sequence) dirty = !!value;
      },
      async save(value) {
        api.saveError = '';
        if (epoch !== sequence || locked) {
          toast('页面已切换或正在保存，请重新核对');
          return false;
        }
        locked = true;
        try {
          const copy = safeJSON(JSON.stringify(value));
          checked(k, copy);
          const rec = { ...current, parts: { ...current.parts, [k]: copy } };
          const size = checkGrowth(rec, current);
          current = await commit(rec);
          setCapacity(size);
          api.data = value;
          dirty = false;
          return true;
        } catch (e) {
          api.saveError = e.message || '保存失败，原始数据保留';
          toast(api.saveError);
          return false;
        } finally {
          locked = false;
        }
      },
      async tryOrder(sku) {
        // A draft may stay behind the catalog. Check before prompting, and again if
        // another page could have committed while the user considered the prompt.
        const quote = async () => {
          await assertFresh();
          if (panel.open) return null;
          const product = api.lookup(sku);
          if (!product) throw Error('此 SKU 已停用或没有可用报价。未带入试算，请重新核对。');
          return product;
        };
        if (epoch !== sequence || locked) return false;
        let p = await quote();
        if (!p) return false;
        if (dirty || DSSingle.dirty()) {
          if (!(await canLeave(true))) return false;
          p = await quote();
          if (!p) return false;
        }
        enter('single');
        DSSingle.load({sku:p.sku,cost:p.cost,shipping:p.shipping,packing:p.packing,
          qty:'1',orders:'1',price:'',coupon:''});
        return true;
      },
    };
    return api;
  }
  function enter(k) {
    if (!keys().includes(k)) return;
    if (active !== 'single') {
      const old = $('ds-' + active);
      old.onclick = old.oninput = old.onchange = old.onsubmit = old.onkeydown = null;
      old.replaceChildren();
    }
    dirty = false;
    sequence++;
    active = k;
    for (const name of Object.keys(routes)) $('ds-' + name).hidden = name !== k;
    document
      .querySelectorAll('#ds-nav button')
      .forEach((b) => b.setAttribute('aria-current', b.dataset.module === k ? 'page' : 'false'));
    document.title = routes[k][0] + ' · 店铺算盘 v' + version;
    if (k !== 'single') {
      const root = $('ds-' + k);
      root.onclick = root.oninput = root.onchange = root.onsubmit = root.onkeydown = null;
      try {
        base = apiFor(k);
        modules.get(k).render(root, base);
      } catch (e) {
        root.innerHTML =
          '<div class="ds-panel ds-bad">当前页面未能加载，请先备份原记录。' + esc(e.message) + '</div>';
        console.error(e);
      }
    }
    window.scrollTo(0, 0);
  }
  async function go(k) {
    await ready;
    if (k === active || !keys().includes(k)) return;
    if (await canLeave()) enter(k);
  }
  const panel = $('ds-dialog');
  function popup(title, html) {
    panel.innerHTML =
      '<div class="ds-split"><h2 id="ds-dialog-title">' +
      esc(title) +
      '</h2><button class="plain iconOnly" aria-label="关闭窗口">' +
      icon('x') +
      '</button></div>' +
      html +
      '<p class="ds-bad ds-error" role="alert"></p>';
    panel.querySelector('.iconOnly').onclick = () => panel.close();
    if (!panel.open) panel.showModal();
    panel.scrollTop = 0;
  }
  function fail(s) {
    panel.querySelector('.ds-error').textContent = s;
  }
  function naming(name) {
    if (!name || name.length > 30 || /[\u0000-\u001f]/.test(name))
      throw Error('请填写 1 至 30 个字符的店铺代号');
  }
  async function switchBook(record) {
    if (!(await canLeave(true))) return;
    panel.close();
    current = record;
    updateShop();
    enter(active);
    toast('已切换到「' + record.name + '」');
  }
  async function stores() {
    await ready;
    if (!db) return toast('当前浏览器无法使用本机数据库');
    const all = await readAll();
    popup(
      '店铺资料',
      '<p class="ds-explain">同一台电脑可按店铺代号分别保存利润方案、账单和报价。这里不连接真实店铺。</p>' +
        '<div class="ds-store-list">' +
        all
          .map(
            (s, i) =>
              '<button data-dstore="' +
              i +
              '" ' +
              (current.id === s.id ? 'disabled' : '') +
              '>' +
              icon('building-store') +
              '<span>' +
              esc(s.name) +
              '</span>' +
              (current.id === s.id ? '当前店铺' : '切换') +
              '</button>',
          )
          .join('') +
        '</div>' +
        '<div class="ds-line"><label class="ds-grow">新增本机店铺<input class="ds-input" id="ds-name" maxlength="30" placeholder="例如 五金一店"></label><button id="ds-create" class="primary">新建并切换</button></div>',
    );
    panel
      .querySelectorAll('[data-dstore]')
      .forEach((b) => (b.onclick = () => switchBook(all[+b.dataset.dstore])));
    $('ds-create').onclick = async () => {
      try {
        const name = $('ds-name').value.trim();
        naming(name);
        if (!(await canLeave(true))) return;
        const rec = await commit(emptyShop(name), true);
        current = rec;
        panel.close();
        updateShop();
        enter(active);
        toast('已创建「' + name + '」');
      } catch (e) {
        fail(e.message);
      }
    };
  }
  async function hash(text) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('');
  }
  // Decimal UTF-8 bytes. Keep room for localStorage plans and the envelope.
  // Old shops larger than the growth budget can still be read, backed up and reduced.
  const PARTS_LIMIT = 80000000, FILE_LIMIT = 96000000;
  const jsonSize = (value) => new Blob([JSON.stringify(value)]).size;
  const tooLarge = '备份超过 96 MB，无法在本版完整恢复。请保留原文件与原浏览器数据，另存各模块明细并联系维护者处理。';
  const capacity = '本店月账、商品和批次合计超过 80 MB，未保存。请保留当前输入和原表，先备份并验证原店，暂停追加。';
  const envelope = (shop, parts, saved) => ({
    type: 'ds-store', schema: 1, version, created: new Date().toISOString(), shop, parts, saved,
  });
  function setCapacity(bytes) {
    // The legacy single-plan editor saves independently to localStorage.
    // An oversized migrated shop no longer has the normal headroom for new plans.
    const full = bytes > PARTS_LIMIT;
    $('save').disabled = full;
    const message = '本店业务数据已超过 80 MB，暂停新增方案和追加记录。可查看历史、下载备份或缩减已有数据。';
    if (full) warn(message);
    else if ($('ds-warning').textContent === message) $('ds-warning').hidden = true;
  }
  function checkGrowth(next, previous) {
    const bytes = jsonSize(next.parts);
    if (bytes > PARTS_LIMIT && bytes >= jsonSize(previous.parts)) throw Error(capacity);
    const saved = DSSingle.saved();
    if (saved && packedSize(next.name, bytes, saved) > FILE_LIMIT) throw Error(tooLarge);
    return bytes;
  }
  function packedSize(name, partBytes, saved) {
    // Substitute the measured parts bytes for the two bytes of the empty object.
    return jsonSize({ ...envelope(name, {}, saved), checksum: '0'.repeat(64) }) - 2 + partBytes;
  }
  async function readBackup(file) {
    if (file.size > FILE_LIMIT) throw Error(tooLarge);
    const { checksum, ...v } = safeJSON(await file.text());
    if (v.type !== 'ds-store' || v.schema !== 1 || checksum !== (await hash(JSON.stringify(v))))
      throw Error('校验失败，文件可能被更改或损坏');
    if (!DSSingle.valid(v.saved) || typeof v.shop !== 'string' ||
        !v.parts || Array.isArray(v.parts) || typeof v.parts !== 'object')
      throw Error('备份结构不完整');
    for (const [k, part] of Object.entries(v.parts)) {
      if (!modules.has(k)) throw Error('备份含当前版本不支持的数据，请使用新版');
      checked(k, part);
    }
    return v;
  }
  async function backups() {
    await ready;
    popup(
      '本机备份与恢复',
      '<div class="ds-back-card"><strong>' +
        esc(current.name) +
        '</strong><p>保存本店在浏览器中已写入的数据。未保存的编辑、其他店铺和试算示例不会自动加入。</p><button id="ds-export" class="primary">' +
        icon('device-floppy') +
        '下载本店备份</button></div>' +
        '<h3>从备份恢复到新店铺</h3><p class="ds-explain">选择店铺算盘导出的 JSON 备份，最多 96 MB。恢复时创建一个新副本，已有店铺保持原样。文件含本机业务数据，请妥善保管。</p>' +
        '<p class="ds-explain">每店月账、商品和批次合计可新增至 80 MB。下载前会校验完整文件，迁移前仍请在目标环境试恢复。</p>' +
        '<input type="file" accept=".json" class="ds-input" id="ds-load"><div id="ds-restore-area" hidden><div class="ds-line"><label class="ds-grow">恢复为新的店铺代号<input class="ds-input" id="ds-rname" maxlength="30"></label><button id="ds-restore" class="primary">确认恢复</button></div></div>',
    );
    const exportButton = $('ds-export'), load = $('ds-load'), restoreButton = $('ds-restore');
    const inDialog = () => panel.open && load.isConnected;
    exportButton.onclick = async () => {
      fail('');
      exportButton.disabled = load.disabled = restoreButton.disabled = true;
      exportButton.textContent = '正在生成并校验备份…';
      try {
        if (!db || locked) throw Error('请等本机存储就绪后再备份');
        const newest = await readShop(current.id);
        if (!inDialog() || newest.id !== current.id) return;
        const saved = DSSingle.saved();
        if (!saved) throw Error('无法读取单笔方案，暂不导出不完整的备份');
        const value = envelope(newest.name, newest.parts, saved);
        const body = JSON.stringify(value);
        if (new Blob([body]).size > FILE_LIMIT) throw Error(tooLarge);
        const checksum = await hash(body);
        const blob = new Blob([body.slice(0,-1), ',"checksum":"', checksum, '"}'], {type:'application/json'});
        // Validate the actual download with the same size, checksum and module checks as restore.
        await readBackup(blob);
        if (!inDialog()) return;
        DSFiles.file('店铺算盘-' + newest.name + '-' + today() + '.json', blob, 'application/json');
        panel.close();
      } catch (e) {
        if (inDialog()) fail('未下载，原数据保留。' + e.message);
      } finally {
        exportButton.disabled = load.disabled = restoreButton.disabled = false;
        exportButton.textContent = '下载本店备份';
      }
    };
    let candidate, partBytes;
    load.onchange = async () => {
      fail('');
      candidate = null;
      $('ds-restore-area').hidden = true;
      const f = load.files[0];
      try {
        if (!f) return;
        const v = await readBackup(f);
        if (!inDialog() || f !== load.files[0]) return;
        partBytes = jsonSize(v.parts);
        candidate = v;
        $('ds-rname').value = v.shop.slice(0, 20) + ' · 恢复副本';
        $('ds-restore-area').hidden = false;
        if (partBytes > PARTS_LIMIT)
          fail('此旧店业务数据已超过 80 MB，恢复后可查看、再次备份或缩减，不能继续追加。');
      } catch (e) {
        if (inDialog() && load.files[0] === f)
          fail('未恢复，原数据保留。' + (e instanceof SyntaxError ? '文件格式无效' : e.message));
      }
    };
    $('ds-restore').onclick = async () => {
      let newKey, writing = false;
      try {
        const name = $('ds-rname').value.trim();
        naming(name);
        if (!candidate || !db) throw Error('请检查本机存储并重新选择备份');
        const source = candidate;
        if (packedSize(name, partBytes, source.saved) > FILE_LIMIT)
          throw Error('新店再次备份将超过 96 MB。请缩短店铺代号，保留原备份后重试。');
        if (!(await canLeave(true)) || !inDialog() || source !== candidate || locked) return;
        writing = locked = true;
        exportButton.disabled = load.disabled = restoreButton.disabled = true;
        const rec = emptyShop(name);
        rec.parts = source.parts;
        newKey = singleKey(rec.id);
        localStorage.setItem(newKey, JSON.stringify(source.saved));
        await commit(rec, true);
        newKey = null;
        current = rec;
        panel.close();
        updateShop();
        enter(active);
        toast('已从备份恢复到新副本');
      } catch (e) {
        if (newKey)
          try {
            localStorage.removeItem(newKey);
          } catch {}
        if (inDialog()) fail('原数据保留。' + e.message);
      } finally {
        if (writing) {
          locked = false;
          exportButton.disabled = load.disabled = restoreButton.disabled = false;
        }
      }
    };
  }
  window.DS = {
    register(key, mod) {
      if (!Object.hasOwn(routes, key) || modules.has(key) || key === 'single') throw Error('页面注册冲突');
      modules.set(key, mod);
    },
    start() {
      $('ds-nav').innerHTML = keys()
        .map(
          (k) =>
            '<button data-module="' +
            k +
            '" aria-current="' +
            (k === 'single' ? 'page' : 'false') +
            '">' +
            icon(routes[k][1]) +
            routes[k][0] +
            '</button>',
        )
        .join('');
      $('ds-nav').onclick = (e) => {
        const b = e.target.closest('button');
        if (b) go(b.dataset.module);
      };
      $('ds-store').onclick = stores;
      $('ds-backup').onclick = backups;
      window.addEventListener('beforeunload', (e) => {
        if (dirty || locked) {
          e.preventDefault();
          e.returnValue = true;
        }
      });
      // Protect the original default shop until the last selected shop has loaded.
      $('ds-single').inert = true;
      ready = init().finally(() => {
        $('ds-single').inert = false;
      });
      return ready;
    },
  };
})();
