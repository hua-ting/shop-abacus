// 商品成本库 · 金额在库内为整数分。报价与运包整组采用，历史版本只追加。
(() => {
  'use strict';
  const MAX = 99999999;
  const SIZE = 30;
  const limits = { sku: 80, name: 120, spec: 120, part: 80, code: 80, note: 400, source: 100 };
  const meta = { sku: 'SKU', name: '商品名', spec: '规格', part: '货号', code: '商家编码' };
  const priceKeys = {
    source: '供应商', cost: '到仓单价', shipping: '另付运费', packing: '另付包装',
    shipIncluded: '已含到买家运费', packIncluded: '已含包装',
  };
  const quoteColumns = (prefix) => Object.fromEntries(Object.entries(priceKeys).map(([k,v]) =>
    [prefix + k, (prefix ? '备选' : '') + v]));
  const columns = { ...meta, ...quoteColumns(''), ...quoteColumns('b_'), updated: '更新日期', note: '备注', active: '状态' };
  const aliases = {
    sku: ['SKU编号','SKU ID','SKU编码','规格ID','SKU ID（文本）','sku'],
    name: ['商品名称','品名'], spec: ['规格名','商品规格'], code: ['商家编码-规格维度'],
    source: ['常用供应商','常用供货商','供货商'], cost: ['进价','进货价','到仓价','到仓成本','到仓单价（元）'],
    shipping: ['运费','另付快递','快递费'], packing: ['包装','包装费','另付包装费'],
    shipIncluded: ['含运费','含到买家运费'], packIncluded: ['含包装'],
    b_cost: ['备选进价','备用进价'], b_source: ['备选供货商','备用供货商'],
    updated: ['报价日期','日期'],
  };
  const keys = (v, fields) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v,k));
  const clean = (s, k) => typeof s === 'string' && s === s.trim() && s.length <= limits[k] &&
    !/[\u0000-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u.test(s);
  const identifier = s => Boolean(s) && !/^[+-]?(?:\d+\.?\d*|\.\d+)e[+-]?\d+$/i.test(s);
  function dateOK(s) {
    if (typeof s !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(s)) return false;
    const day = new Date(s + 'T00:00:00Z');
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === s;
  }
  const moneyOK = n => Number.isSafeInteger(n) && n >= 0 && n <= MAX;
  function quoteOK(q) {
    return keys(q,Object.keys(priceKeys)) && clean(q.source,'source') && moneyOK(q.cost) &&
      [['shipping','shipIncluded'],['packing','packIncluded']].every(([k,flag]) =>
        typeof q[flag] === 'boolean' && (q[flag] ? q[k] === 0 : q[k] === null || moneyOK(q[k])));
  }
  function versionOK(v) {
    return keys(v,['name','spec','part','code','note','updated','main','alt']) &&
      ['name','spec','part','code','note'].every(k => clean(v[k],k)) &&
      (!v.code || identifier(v.code)) && (!v.part || identifier(v.part)) &&
      dateOK(v.updated) && quoteOK(v.main) && (v.alt === null || quoteOK(v.alt));
  }
  function valid(data) {
    if (!keys(data,['items']) || !Array.isArray(data.items)) return false;
    const seen = new Set();
    for (const item of data.items) {
      if (!keys(item,['sku','active','versions']) || !clean(item.sku,'sku') || !identifier(item.sku) ||
          seen.has(item.sku) || typeof item.active !== 'boolean' || !Array.isArray(item.versions) ||
          !item.versions.length) return false;
      for (const version of item.versions) if (!versionOK(version)) return false;
      seen.add(item.sku);
    }
    return true;
  }
  const current = item => item.versions[item.versions.length - 1];
  const chosen = v => v.alt && v.alt.cost > v.main.cost ? v.alt : v.main;
  const origin = (v,q) => q === v.alt ? '备选' : '常用';
  const yuan = n => n === null ? '' : (n/100).toFixed(2);
  const complete = q => q.shipping !== null && q.packing !== null;
  function product(item) {
    const v = current(item), q = chosen(v);
    return { sku:item.sku, name:v.name, spec:v.spec, cost:yuan(q.cost), shipping:yuan(q.shipping),
      packing:yuan(q.packing), source:q.source || origin(v,q), updated:v.updated };
  }
  function lookup(data,sku) {
    const item = data.items.find(i => i.active && i.sku === sku);
    return item ? product(item) : null;
  }
  const products = data => data.items.filter(i => i.active).map(product);
  const yes = value => value ? '是' : '否';
  function values(item,v) {
    const cells = { ...v, sku:item.sku, active:item.active ? '在用' : '停用' };
    for (const [prefix,q] of [['',v.main],['b_',v.alt]]) {
      for (const k of Object.keys(priceKeys)) {
        cells[prefix+k] = !q ? '' : k === 'source' ? q.source :
          k.endsWith('Included') ? yes(q[k]) : q[k] === null ? '' : q[k]/100;
      }
    }
    return Object.keys(columns).map(k => cells[k]);
  }

  function render(root,api) {
    const $ = selector => root.querySelector(selector);
    const e = api.esc, money = api.money;
    const button = (cmd,label,cls='',attrs='') =>
      `<button type="button" data-cat="${cmd}" class="${cls}" ${attrs}>${label}</button>`;
    const titleIcon = name => api.icon(name);
    const header = Object.values(columns);
    let page = 0, busy = false, touched = false, editing = null, pending = null, previewPage = 0;
    let filter = 'active', search = '';
    root.innerHTML = `
      <div class="ds-title">
        <div><h1>商品成本库</h1><p>按 SKU 管理到仓单价和运包，试算时带入当前报价。</p></div>
        <div class="ds-actions">
          ${button('example','示例')}${button('template','下载模板')}${button('import','批量导入')}
          ${button('export','导出成本库')}${button('new',titleIcon('plus')+'新增 SKU','primary')}
        </div>
      </div>
      <div class="ds-panel cat-library">
        <div class="cat-toolbar">
          <div class="cat-filters" aria-label="筛选商品"></div>
          <input class="ds-input cat-search" aria-label="搜索商品、SKU、规格、货号、商家编码、供应商或备注" type="search" placeholder="搜索 SKU、商品、规格、货号或供应商">
        </div>
        <div class="ds-bad cat-stale" role="alert" hidden></div>
        <div class="cat-list"></div>
      </div>
      <dialog class="ds-dialog cat-modal" aria-labelledby="cat-title"></dialog>`;
    const modal = $('dialog.cat-modal');
    const searchBox = $('.cat-search');
    const field = k => modal.querySelector(`[name="${k}"]`);
    const rowKey = item => `data-key="${e(item.sku)}"`;
    const hint = (text,cls='') => `<small class="${cls}">${e(text)}</small>`;
    const incomplete = i => i.active && !complete(chosen(current(i)));
    function pager(index,total,kind) {
      const left = index * SIZE, end = Math.min(left+SIZE,total);
      return `<div class="cat-pager"><small aria-live="polite">${left+1}–${end} / ${total} 条</small>
        ${total > SIZE ? button(kind+'Prev','上一页','',index ? '' : 'disabled')+
          button(kind+'Next','下一页','',end < total ? '' : 'disabled') : ''}</div>`;
    }
    function fee(q,k,flag) {
      return q[flag] ? '已含' : q[k] === null ? '<span class="ds-warn">待补</span>' : e(money(q[k]));
    }
    function row(item) {
      const v=current(item), q=chosen(v), key=rowKey(item);
      return `<tr>
        <td class="cat-product"><strong>${e(v.name || item.sku)}</strong>${v.note.startsWith('虚构示例')?' <span class="cat-sample-tag">示例</span>':''}
          ${hint([v.name && item.sku,v.spec].filter(Boolean).join(' · '))}
          ${v.part || v.code ? hint([v.part && '货号 '+v.part,v.code && '编码 '+v.code].filter(Boolean).join(' · ')) : ''}
        </td>
        <td class="cat-source">${e(q.source || '未填供应商')}
          ${v.alt ? hint(origin(v,q)+(v.alt.cost===v.main.cost ? ' · 同价' : ' · 取高价'),'cat-emphasis') : ''}
        </td>
        <td class="num cat-cost"><strong>${e(money(q.cost))}</strong></td>
        <td class="num">${fee(q,'shipping','shipIncluded')}</td>
        <td class="num">${fee(q,'packing','packIncluded')}</td>
        <td class="cat-date">${e(v.updated)}${!item.active ? hint('已停用','ds-warn') : ''}</td>
        <td><div class="cat-row-actions">
          ${item.active ? button('try','试算','link',key) : ''}
          ${button('edit','编辑','link',key)}${button('history','历史','link',key)}
          ${button('toggle',item.active?'停用':'恢复','plain',key)}
        </div></td></tr>`;
    }
    function draw() {
      const items=api.data.items, active=items.filter(i=>i.active);
      const groups = { active:['在用',active], pending:['待补运包',active.filter(incomplete)],
        inactive:['已停用',items.filter(i=>!i.active)], all:['全部',items] };
      $('.cat-filters').innerHTML = Object.entries(groups).map(([key,[label,list]]) =>
        button('filter',label+' '+list.length,'',`data-filter="${key}" aria-pressed="${key===filter}"`)).join('');
      const words = search.trim().toLowerCase().split(/\s+/);
      const found = groups[filter][1].filter(i=>{
        const v=current(i);
        const line = [i.sku,v.name,v.spec,v.part,v.code,v.main.source,v.alt?.source,v.note].join(' ').toLowerCase();
        return words.every(w=>line.includes(w));
      });
      page = Math.max(0,Math.min(page, Math.ceil(found.length/SIZE)-1));
      $('[data-cat="export"]').disabled = !items.length;
      $('.cat-list').innerHTML = found.length ? `
        <div class="ds-scroll cat-table"><table class="ds-table"><thead><tr>
          <th>商品 / SKU · 规格</th><th>采用供应商</th><th class="num">到仓单价</th>
          <th class="num">另付运费</th><th class="num">另付包装</th><th>更新日期</th><th>操作</th>
        </tr></thead><tbody>${found.slice(page*SIZE,(page+1)*SIZE).map(row).join('')}</tbody></table></div>
        <div class="cat-foot"><small>两份有效报价取较高单价，同价用常用。运包跟随同一来源，按一件一单核对。</small>
        ${pager(page,found.length,'list')}</div>` :
        `<div class="cat-empty">${titleIcon(items.length?'list-details':'package')}
          <h2>${items.length ? '没有符合条件的 SKU' : '添加第一份商品报价'}</h2>
          <p>${items.length?'可修改关键词或切换筛选条件。':'准备好 SKU 和每件到仓价即可开始。运费和包装可以稍后补充。'}</p>
          ${items.length?button('clear','查看全部'):button('example','预览 10 行示例')}</div>`;
    }
    function show(title,body,actions,wide=false) {
      touched=false;
      modal.classList.toggle('cat-wide',wide);
      modal.innerHTML=`<div class="cat-top"><h2 id="cat-title">${e(title)}</h2>
        ${button('close',titleIcon('x'),'iconOnly plain','aria-label="关闭"')}</div>
        <div class="cat-body">${body}</div>
        <div class="cat-bottom"><div class="cat-error" role="alert"></div>
          <div class="cat-end">${actions}</div></div>`;
      modal.showModal();
    }
    function warn(text,key) {
      const area = modal.querySelector('.cat-error');
      if (area) area.textContent=text;
      if (key && field(key)) {
        const el=field(key);
        el.setAttribute('aria-invalid','true');
        el.focus();
      }
    }
    function dirty() {
      touched=true;
      api.dirty(true);
      warn('');
    }
    function closeModal() {
      if (modal.open) modal.close();
      modal.innerHTML='';
      editing = pending = null;
      touched=false;
      api.dirty(false);
    }
    async function dismiss() {
      if (!busy && (!touched || await api.confirm('放弃未保存的内容？','关闭后将放弃本次填写或导入的内容。','放弃'))) closeModal();
    }
    modal.oncancel=event=>{event.preventDefault(); void dismiss();};
    async function commit(items,message,after) {
      const data={items};
      if (!valid(data)) throw new Error('商品数据不完整，未保存。请检查编号、日期和金额。');
      busy=true;
      modal.querySelector('.cat-body')?.setAttribute('inert','');
      try {
        if (!(await api.save(data))) {
          if(modal.open) warn('本次保存未完成，输入仍保留。'+(api.saveError||'请检查本机存储后重试。'));
          return;
        }
        closeModal();
        after();
        draw();
        api.toast(message);
      } finally {
        busy=false;
        modal.querySelector('.cat-body')?.removeAttribute('inert');
      }
    }
    function invalid(message,key) {
      throw Object.assign(new Error(message),{key});
    }
    function readVersion(cells) {
      for (const k of [...Object.keys(meta),'note']) {
        if(!clean(cells[k],k)) invalid(columns[k]+'最多 '+limits[k]+' 个字符，不可含换行或控制字符',k);
        if((k==='sku'||(['part','code'].includes(k)&&cells[k]))&&!identifier(cells[k]))
          invalid(cells[k] ? columns[k]+' 疑似科学计数，请核对原始文本' : '请填写本店唯一的 SKU',k);
      }
      if(!dateOK(cells.updated)||cells.updated>api.today()) invalid('更新日期请用 YYYY-MM-DD，不能晚于今天','updated');
      function parseQuote(prefix) {
        const q={};
        for (const k of Object.keys(priceKeys)) {
          const key=prefix+k, val=cells[key];
          if (k==='source') {
            if (!clean(val,'source')) invalid(columns[key]+'最多 100 个字符，不可含换行或控制字符',key);
            q[k]=val;
          } else if (k.endsWith('Included')) {
            if (!['','是','否','1','0'].includes(val)) invalid(columns[key]+'请填是或否',key);
            q[k]=val==='是'||val==='1';
          } else {
            if (val===''&&k==='cost') invalid('缺少'+columns[key]+'，请填金额，确认零成本才填 0',key);
            q[k]=val==='' ? null : api.cents(val);
            if (val!==''&&!moneyOK(q[k])) invalid(columns[key]+'应为 0～999999.99 元，最多两位小数',key);
          }
        }
        for (const [k,flag] of [['shipping','shipIncluded'],['packing','packIncluded']]) {
          if (!q[flag]) continue;
          if (q[k]!==null&&q[k]!==0) invalid(columns[prefix+k]+'与已含选项冲突',prefix+k);
          q[k]=0;
        }
        return q;
      }
      const {sku,name,spec,part,code,note,updated}=cells;
      const hasAlt=Object.keys(priceKeys).some(k=>k.endsWith('Included') ?
        !['','否','0'].includes(cells['b_'+k]) : Boolean(cells['b_'+k]));
      const main=parseQuote(''), alt=hasAlt ? parseQuote('b_') : null;
      return {sku,version:{name,spec,part,code,note,updated,main,alt}};
    }
    const input=(k,val='',placeholder='',attrs='',label=columns[k])=>
      `<label>${label}<input name="${k}" value="${e(val)}" placeholder="${e(placeholder)}" ${attrs}></label>`;
    function quoteFields(prefix,q) {
      const num='inputmode="decimal"';
      const charge=(k,flag,label)=>`<div class="cat-charge">
        ${input(prefix+k,q && !q[flag] ? yuan(q[k]) : '','未知留空',num,label)}
        <label><input type="checkbox" name="${prefix+flag}" ${q?.[flag]?'checked':''}>
          ${priceKeys[flag]}</label></div>`;
      return `<div class="cat-quote">
        ${input(prefix+'source',q?.source,'可选','','供应商')}
        ${input(prefix+'cost',q ? yuan(q.cost) : '','必填，元 / 件',num,'到仓单价（元 / 件）')}
        ${charge('shipping','shipIncluded','另付运费（元 / 单）')}
        ${charge('packing','packIncluded','另付包装（元 / 单）')}
      </div>`;
    }
    function readEditor() {
      const cells={};
      for (const k of Object.keys(columns)) {
        const el=field(k);
        if (!el || (k.startsWith('b_')&&!field('useAlt').checked)) cells[k]='';
        else if (el.type==='checkbox') cells[k]=yes(el.checked);
        else cells[k]=el.disabled ? '' : el.value.trim();
      }
      const result=readVersion(cells);
      if (field('useAlt').checked && !result.version.alt) invalid('请填备选到仓单价，或取消备选报价','b_cost');
      if (!editing&&api.data.items.some(i=>i.sku===result.sku)) invalid('SKU 已存在，请编辑原记录或恢复停用的 SKU','sku');
      return result;
    }
    function refreshQuote() {
      const alt=field('useAlt').checked;
      $('.cat-alt').hidden=!alt;
      for (const prefix of ['','b_']) {
        field(prefix+'shipping').disabled=field(prefix+'shipIncluded').checked;
        field(prefix+'packing').disabled=field(prefix+'packIncluded').checked;
      }
      const summary=$('.cat-result');
      try {
        const {version:v}=readEditor(), q=chosen(v);
        summary.textContent='采用'+origin(v,q)+' · '+(q.source || '未填供应商')+' · 到仓 '+money(q.cost)+
          (complete(q)?'，一件发出合计 '+money(q.cost+q.shipping+q.packing):'，运包待补');
      } catch {
        summary.textContent='请核对 SKU、日期和单价。运包留空表示未知，确认无需另付可填 0。';
      }
    }
    function edit(item) {
      editing=item;
      const v=item?current(item):{};
      show(item?'编辑 SKU':'新增 SKU',`
        <div class="ds-form cat-fields">
          ${input('sku',item?.sku,'本店唯一，保留前导零',item?'readonly':'autofocus',item?'SKU（固定编号）':'SKU（必填）')}
          ${input('name',v.name,'如 膨胀螺丝')}
          ${input('spec',v.spec,'如 8 mm / 10 只装')}
          ${input('part',v.part,'可选')}
          ${input('code',v.code,'可不填')}
          ${input('updated',v.updated || api.today(),'',`type="date" max="${e(api.today())}"`,'更新日期（两份报价共用）')}
        </div>
        <h3>常用报价</h3>
        ${quoteFields('',v.main)}
        <label class="cat-switch"><input name="useAlt" type="checkbox" ${v.alt?'checked':''}>同时使用备选报价</label>
        <small>只填写当前有效报价。取较高到仓价及其运包，同价用常用。取消勾选后仅用常用报价。</small>
        <div class="cat-alt">${quoteFields('b_',v.alt)}</div>
        <div class="cat-note">${input('note',v.note,'记录报价条件、适用地区等')}</div>
      `,`<div class="cat-result" aria-live="polite"></div>${button('close','取消')}${button('save','保存 SKU','primary')}`);
      refreshQuote();
      if (item) field('name').focus();
    }
    function reveal(active) {
      filter=active?'active':'inactive'; search=searchBox.value=''; page=0;
    }
    async function saveEditor() {
      const {sku,version}=readEditor();
      const item={sku,active:editing?.active??true,versions:[...(editing?.versions||[]),version]};
      if (editing && JSON.stringify(current(editing))===JSON.stringify(version)) {
        closeModal(); api.toast('没有变更'); return;
      }
      if (editing) {
        const prev=current(editing);
        const changes=['main','alt'].filter(k=>prev[k] && version[k] && prev[k].source!==version[k].source);
        if (changes.length) {
          const lines=changes.map(k=>{
            const q=version[k];
            const amount=(value,included)=>included?'已含':value===null?'待补':money(value);
            return `${origin(version,q)} · ${q.source||'未填供应商'}，到仓 ${money(q.cost)}，运费${amount(q.shipping,q.shipIncluded)}，包装${amount(q.packing,q.packIncluded)}`;
          });
          if(!await api.confirm('供应商已更换，请核对新报价和包含项',lines.join('\n'),'已核对，保存')) return;
        }
      }
      await commit([item,...api.data.items.filter(i=>i.sku!==sku)],'已保存 '+sku,()=>reveal(item.active));
    }
    function history(item) {
      const rows=item.versions.map((v,index)=>{
        const q=chosen(v);
        return `<div class="cat-record"><h3>${e(v.updated)} · 第 ${index+1} 版${v===current(item)?' · 当前':''}</h3>
          ${hint([v.name,v.spec,v.part,v.code].filter(Boolean).join(' · '))}
          ${[v.main,v.alt].filter(Boolean).map(x=>`
            <div class="cat-price-line ${q===x?'cat-emphasis':''}">
              <b>${origin(v,x)}${q===x?'（采用）':''} ${e(x.source)}</b> 到仓 ${e(money(x.cost))}
              · 运费 ${fee(x,'shipping','shipIncluded')} · 包装 ${fee(x,'packing','packIncluded')}
            </div>`).join('')}${v.note?hint('备注 · '+v.note):''}</div>`;
      }).reverse().join('');
      show('价格历史 · '+item.sku,rows,button('close','关闭','primary'));
    }
    function download(template) {
      if(template) return api.download('商品成本模板.xlsx',[header]);
      const now=[header], past=[['版本','是否当前',...header.slice(0,-1),'采用报价','采用单价']];
      for (const item of api.data.items) {
        now.push(values(item,current(item)));
        item.versions.forEach((v,index)=>{
          const q=chosen(v);
          past.push([index+1,yes(v===current(item)),...values(item,v).slice(0,-1),origin(v,q),q.cost/100]);
        });
      }
      api.book('商品成本库-'+api.today()+'.xlsx',{'商品成本':now,'价格历史':past});
    }
    function sample() {
      const rows=api.parse(api.sample('ten')).map(r=>{
        const alt=r['备用含运包成本'];
        const cells={sku:r['规格ID'],name:r['商品名'],spec:r['规格名'],code:r['商家编码'],
          source:r['常用供货商'],cost:r['进货上限'],shipping:r['另付运费'],packing:r['另付包装'],
          shipIncluded:yes(r['规格ID']==='K0005'),packIncluded:yes(r['规格ID']==='K0005'),
          b_source:r['备用供货商'],b_cost:alt,b_shipIncluded:alt?'是':'',b_packIncluded:alt?'是':'',
          note:r['规格ID']==='K0006'?'虚构示例 · 区间取上限':'虚构示例',updated:'2026-03-01'};
        return Object.keys(columns).map(k=>cells[k]||'');
      });
      return [header,...rows].map(r=>r.join('\t')).join('\n');
    }
    function importBox(example) {
      show(example?'示例预览 · 10 行虚构数据':'批量导入',`
        <p>仅新增本店没有的 SKU。必填 SKU 和到仓单价，未填日期按今天。已停用和重复的编号不会覆盖。</p>
        <div class="cat-filebar">${button('file','选择文件')}${button('template','下载模板','link')}
          <input type="file" accept=".xlsx,.csv,.tsv,.txt" hidden>
          <small>Excel 首张表或 UTF-8 CSV / TSV</small></div>
        <details class="cat-input-block" ${example?'':'open'}>
          <summary>${example?'查看或修改示例原表':'或粘贴含表头的表格'}</summary>
          <textarea name="paste" aria-label="含表头的表格" rows="4" spellcheck="false" wrap="off" placeholder="SKU&#9;商品名&#9;到仓单价&#9;另付运费&#9;另付包装"></textarea>
        </details>
        <small>运包按单填，未知留空。已含项填“是”，不得再填非零费用。请勿粘贴个人信息。</small>
        <div class="cat-preview"></div>`,
        button('close','取消')+button('preview','预览')+button('insert','确认导入','primary','disabled'),true);
      if(example) {
        field('paste').value=sample();
        preview();
      }
    }
    function clearPreview() {
      pending=null;
      $('.cat-preview').innerHTML='';
      const confirm=$('[data-cat="insert"]');
      confirm.disabled=true;
      confirm.textContent='确认导入';
    }
    function preview() {
      clearPreview();
      warn('');
      const rows=api.parse(field('paste').value);
      if(!rows.length) invalid('请添加至少一行商品数据','paste');
      const names=Object.keys(rows[0]), mapping={};
      for (const [k,label] of Object.entries(columns)) {
        const hits=names.filter(n=>n===label || aliases[k]?.includes(n));
        if(hits.length>1) invalid('有多个列对应“'+label+'”，请只保留一个','paste');
        if(hits.length) mapping[k]=hits[0];
      }
      if(!mapping.sku||!mapping.cost) invalid('缺少 SKU 或到仓单价列，请检查表头','paste');
      const unmapped=names.filter(n=>!Object.values(mapping).includes(n));
      if(unmapped.length) invalid('无法识别列“'+unmapped.join('、')+'”，请按模板调整，避免漏记费用','paste');
      const counts=new Map(), existing=new Set(api.data.items.map(i=>i.sku));
      for (const row of rows) {
        const sku=row[mapping.sku];
        counts.set(sku,(counts.get(sku)||0)+1);
      }
      const entries=rows.map((r,index)=>{
        const cells=Object.fromEntries(Object.keys(columns).map(k=>[k,mapping[k]?r[mapping[k]]:'']));
        if(!cells.updated) cells.updated=api.today();
        const line={index:index+2,sku:cells.sku,name:cells.name};
        try {
          if(cells.sku&&counts.get(cells.sku)>1) invalid('表内 SKU 重复，整组跳过');
          if(existing.has(cells.sku)) invalid('库内已有该 SKU，请单独编辑');
          if(!['','在用','停用','已停用'].includes(cells.active)) invalid('状态须为在用或停用');
          const {sku,version}=readVersion(cells);
          line.item={sku,versions:[version],active:!cells.active.includes('停用')};
        } catch (err) { line.issue=err.message; }
        return line;
      });
      pending={entries, additions:entries.filter(l=>l.item).map(l=>l.item),onlyIssues:false};
      previewPage=0;
      drawPreview();
      if(entries.length && $('.cat-preview').getBoundingClientRect().top > $('.cat-bottom').getBoundingClientRect().top-125) {
        $('.cat-preview').scrollIntoView({block:'start'});
      }
    }
    function drawPreview() {
      const {entries,additions}=pending;
      const shown=pending.onlyIssues ? entries.filter(l=>l.issue) : entries;
      const confirm=$('[data-cat="insert"]');
      confirm.disabled=!additions.length;
      confirm.textContent='确认导入 '+additions.length+' 条';
      $('.cat-preview').innerHTML=`<div class="cat-foot"><strong>可新增 ${additions.length} 条 · 跳过 ${entries.length-additions.length} 条</strong>
        ${entries.length>additions.length && additions.length ? button('issues',pending.onlyIssues?'查看全部':'只看跳过','link'):''}
        ${pager(previewPage,shown.length,'preview')}</div>
        <div class="ds-scroll"><table class="ds-table"><thead><tr><th>行</th><th>SKU / 商品</th><th>采用来源</th><th>到仓</th><th>运费</th><th>包装</th><th>处理</th></tr></thead>
          <tbody>${shown.slice(previewPage*SIZE,(previewPage+1)*SIZE).map(l=>{
            const v=l.item&&current(l.item),q=v&&chosen(v);
            return `<tr><td>${l.index}</td><td class="cat-product">${e(l.sku)}${hint(l.name)}</td>
              ${l.issue ? `<td colspan="5" class="ds-bad">跳过 · ${e(l.issue)}</td>` :
                `<td class="cat-source">${e(q.source)}${hint(origin(v,q))}</td><td>${e(money(q.cost))}</td>
                  <td>${fee(q,'shipping','shipIncluded')}</td><td>${fee(q,'packing','packIncluded')}</td>
                  <td>${l.item.active?'新增':'新增为停用'}</td>`}</tr>`;
          }).join('')}</tbody></table></div>`;
    }
    async function insert() {
      if(!pending?.additions.length) return;
      const {entries,additions}=pending;
      const skipped=entries.length-additions.length;
      if (!await api.confirm('导入到'+api.shop+'？',`新增 ${additions.length} 条，跳过 ${skipped} 条。原有 SKU 保持不变。`,'确认导入')) return;
      await commit([...additions,...api.data.items],`已新增 ${additions.length} 条，跳过 ${skipped} 条`,()=>{
        reveal(true); if (additions.some(i=>!i.active)) filter='all';
      });
    }
    root.oninput=ev=>{
      const el=ev.target;
      if(el===searchBox) {
        page=0; search=el.value; draw();
      } else if(modal.contains(el)&&el.type!=='file') {
        el.removeAttribute('aria-invalid'); dirty();
        if(el===field('paste')) clearPreview();
        else {
          if(el===field('updated')) el.dataset.manual='yes';
          if(editing && !field('updated').dataset.manual &&
             (el.closest('.cat-quote')||el===field('useAlt'))) field('updated').value=api.today();
          refreshQuote();
        }
      }
    };
    root.onchange=async ev=>{
      const el=ev.target;
      if(el.type!=='file'||!el.files[0]) return;
      const file=el.files[0];
      el.value='';
      if(touched && !await api.confirm('替换导入内容？','将以文件内容替换本次粘贴的表格。','替换')) return;
      busy=true;
      field('paste').readOnly=true;
      clearPreview();
      try {
        const content=await api.read(file);
        field('paste').value=content;
        dirty();
        preview();
        $('.cat-input-block').open=false;
      } catch(err) { $('.cat-input-block').open=true; warn(err.message); }
      finally {busy=false;field('paste').readOnly=false;}
    };
    root.onclick=async ev=>{
      const btn=ev.target.closest('button[data-cat]');
      if(!btn||busy) return;
      const {cat:cmd,key}=btn.dataset;
      const item=key!==undefined ? api.data.items.find(i=>i.sku===key) : null;
      try {
        switch(cmd) {
          case 'new': edit(null); break;
          case 'edit': edit(item); break;
          case 'history': history(item); break;
          case 'save': await saveEditor(); break;
          case 'toggle': {
            const action=item.active?'停用':'恢复';
            if (!await api.confirm(action+' SKU '+key+'？',item.active?'停用后不再匹配新试算，历史价格保留。':'恢复后将按当前报价参与匹配。',action)) return;
            await commit(api.data.items.map(i=>i===item?{...i,active:!i.active}:i),'已'+action+' '+key,()=>{});
            break;
          }
          case 'try': {
            const alert=$('.cat-stale');
            busy=true;
            try {
              alert.hidden=true;
              await api.tryOrder(key);
            } catch(err) {
              if(alert.isConnected) {
                alert.textContent=err.message;
                alert.hidden=false;
                alert.scrollIntoView({block:'nearest'});
              }
            } finally { busy=false; }
            break;
          }
          case 'close': await dismiss(); break;
          case 'export': await download(false); break;
          case 'template': await download(true); break;
          case 'clear': reveal(true); filter='all'; draw(); break;
          case 'filter': filter=btn.dataset.filter;page=0;draw();break;
          case 'listPrev': case 'listNext': page+=cmd==='listPrev'?-1:1;draw();break;
          case 'previewPrev': case 'previewNext': previewPage+=cmd==='previewPrev'?-1:1;drawPreview();break;
          case 'example': case 'import': importBox(cmd==='example');break;
          case 'file': modal.querySelector('input[type=file]').click();break;
          case 'preview': preview(); break;
          case 'issues': pending.onlyIssues=!pending.onlyIssues;previewPage=0;drawPreview();break;
          case 'insert': await insert();break;
        }
      } catch(err) {
        if (modal.open) warn(err.message,err.key);
        else api.toast(err.message||'操作未完成');
      }
    };
    draw();
  }
  window.DS.register('catalog',{initial:()=>({items:[]}),valid,render,lookup,products});
})();
