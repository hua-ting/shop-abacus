// node 本机试用-0.3.1/batch.test.cjs [--edge]  只用模拟资料，预览页和记录写入 0.3.1/02-证据。
'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const evidence = path.resolve(__dirname, '../版本记录/0.3.1/02-证据');
const samples = path.resolve(__dirname, '../开发前准备/02-模拟店铺');
const csv = name => path.join(samples, name + '.csv');
let batch;
global.window = { DS:{ register(key, m) { assert.equal(key, 'batch'); batch = m; } } };
require('./files.js');
require('./batch.js');
const { parse } = window.DSFiles;
const read = name => parse(fs.readFileSync(csv(name), 'utf8'));
const api = { cents: v => /^\d{1,11}(?:\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null, lookup: () => null };
const findings = [];
const record = (title, detail) => { findings.push({title,detail}); console.log(title,detail); };
const vals = (data, k) => Object.fromEntries(data.map(x => [x[k], x]));
const answers = read('3-核对答案/报名逐行答案');
function verify(rows, expected) {
  const items = batch.analyze(rows);
  const [head,...body] = batch.report(items, '自动验算','全部');
  assert.equal(items.length, expected.length);
  const amount = n => n === '' ? '' : Number(n);
  body.forEach((row, index) => {
    assert.equal(row.length, head.length);
    const value = Object.fromEntries(head.map((k,i)=>[k,row[i]]));
    const ref = expected[index];
    assert.equal(value.SKU, ref.规格ID);
    assert.equal(value.原行号, ref.行号);
    for (const k of ['主状态','需关注','备用提示','实收来源']) assert.equal(value[k], ref[k], ref.规格ID + k);
    for (const k of ['采用实收','结余下限','结余上限','保本实收下限','保本实收上限','备用结余','备用投放前余量',
      '未计售后余量下限','未计售后余量上限','备用未计售后余量','投放前余量下限','投放前余量上限']) {
      assert.equal(value[k], amount(ref[k.replace('投放前余量下','保本推广余量下').replace('投放前余量上','保本推广余量上')]), ref.规格ID + k);
    }
  });
  return items.filter(x => x.risk).map(x => Number(x.r.line));
}
function rules() {
  const ten = batch.prepare(read('1-活动前/十行试算'),api,true);
  const hundred = batch.prepare(read('1-活动前/百行试算'),api,true);
  const tenAlerts = verify(ten, answers.slice(0,10));
  assert.deepEqual(tenAlerts,[2,3,6,8,10]);
  const hundredAlerts = verify(hundred, answers.slice(0,100));
  assert.equal(hundredAlerts.length,44);
  record('十行和百行逐行核对',{tenAlerts,hundredAlerts});
  // 测试中按有效期组装 1,000 条独立条件。产品本身仍只读单张试算表。
  const dates = vals(read('1-活动前/活动'),'活动ID'), products = vals(read('1-活动前/规格'),'规格ID');
  const quotes = read('1-活动前/报价版本');
  const inputs = read('1-活动前/报名行').map(r => {
    const date = dates[r.活动ID].报名核对日, prod = products[r.规格ID];
    const quote = vendor => quotes.find(q=>q.规格ID === r.规格ID && vendor===q.供货商ID && q.生效日<=date && q.截止日>=date);
    const a = quote(prod.常用供货商), b = quote(prod.备用供货商);
    return {...r, 进货下限:a.报价下限, 进货上限:a.报价上限,另付运费:a.另付运费,另付包装:a.另付包装,
      备用供货商:prod.备用供货商,备用含运包成本:b ? ((api.cents(b.报价上限)+api.cents(b.另付运费)+api.cents(b.另付包装))/100).toFixed(2) : ''};
  });
  const all = verify(batch.prepare(inputs,api,true),answers);
  record('十场逐行核对（含备用、区间及部分结果）',{rows:inputs.length,alerts:all.length});
  const r=ten[1];
  for(const [price, expected] of [[3079,-1],[3080,0],[3081,1]]) {
    const x=batch.analyze([{...r,trial:price}])[0];
    assert.equal(x.low,expected);assert.equal(x.net,price-300);
  }
  assert.equal(batch.analyze([{...r, direct:2000}])[0].net,null);
  assert.equal(batch.analyze([{...r,ad:null,after:null}])[0].full,false);
  assert.equal(batch.analyze([{...r,ad:0}])[0].low,410);
  assert.equal(batch.analyze([{...r,lo:1600,hi:1710}])[0].status,'预计保本');
  assert.equal(batch.analyze(ten)[2].limit,1710);
  const mixed = read('4-异常输入/混合异常行');
  const conflict=batch.prepare(mixed.slice(0,16),api);
  assert.deepEqual(conflict[0].links,['11']);
  assert.equal(batch.analyze(conflict).filter(x=>x.conflict).length,4);
  const bad=batch.analyze(batch.prepare(mixed,api));
  assert.equal(bad.at(-2).status,'待核对');
  assert.match(bad.at(-2).reason,/金额无效/);
  assert.match(bad.at(-1).reason,/上下限颠倒/);
  const mixed108=read('../12-批量验收/1-输入/混合-108行');
  const checked=batch.analyze(batch.prepare(mixed108,api));
  const get=n=>checked.find(x=>x.r.line===String(n));
  assert.equal(checked.length,107);
  assert.deepEqual(get(1).r.links,['101']);
  assert.match(get(2).reason,/-0\.90/);
  assert.match(get(102).reason,/-0\.40/);
  assert.equal(get(103).r.sku,'K9999');
  assert.match(get(104).reason,/缺 SKU/);
  assert.match(get(105).reason,/失真/);
  assert.match(get(106).reason,/27\.90/);
  assert.match(get(107).reason,/无效/);
  assert.match(get(108).reason,/颠倒/);
  assert.deepEqual(verify(batch.prepare(mixed108.slice(0,100),api),answers.slice(0,100)),hundredAlerts);
  record('混合108行，按原表前100行重新导入恢复基准',{重复引用:get(1).r.links,冲突:get(102).reason,缺编号:get(104).reason,改价未改实收:get(106).reason,非法金额:get(107).reason,边界倒置:get(108).reason});
  const big=batch.analyze(batch.prepare(read('../12-批量验收/1-输入/大表M-10000行'),api,true));
  assert.equal(big.length,10000);
  assert.equal(big.filter(x=>x.risk).length,4400);
  record('万行核算逻辑（未计界面）',{total:big.length,risk:4400});
  const snap={id:'a-1',date:'2026-12-19',name:'回归',rule:'R0.2',demo:true,rows:ten};
  assert(batch.valid({snapshots:[snap]}));assert(batch.valid(batch.initial()));
  assert(!batch.valid({snapshots:[snap,snap]}));
  for(const patch of [{ad:0.01},{alt:-500},{ship:'0'},{links:['1']},{trial:1},{line:''}]) {
    assert(!batch.valid({snapshots:[{...snap,rows:[{...ten[0],...patch}]}]}));
  }
  record('单分边界、未知与零、冲突、非法快照','通过');
}
function sameSource() {
  const sale = { SKU:'X1',活动价:'12',商家券:'0',另扣平台费:'0',推广费:'0',售后:'0' };
  const quote = { sku:'X1',name:'练习件',spec:'一件',source:'乙',cost:'10.00',shipping:'0.00',packing:'0.40',updated:'2026-12-19' };
  const get = (input, value=quote) => batch.prepare([{...sale,...input}],{...api,lookup:()=>value})[0];
  const [item] = batch.analyze([get({常用供货商:'甲',进价:'8'})]);
  assert.deepEqual([item.status,item.low,item.high,item.r.ship,item.r.pack,item.r.lo,item.r.hi],['待核对',null,null,null,null,800,800]);
  assert.match(item.reason,/供货商.*不符/);
  const exportOne = r=>{
    const [headers,values]=batch.report(batch.analyze([r]),'D01','全部');
    assert.equal(headers.length,44);
    return Object.fromEntries(headers.map((h,i)=>[h,values[i]]));
  };
  const blocked = exportOne(item.r);
  assert.deepEqual([blocked.常用供货商,blocked.另付运费,blocked.另付包装,blocked.结余下限,blocked.结余上限,blocked.需关注],['甲','','','','','是']);
  assert.deepEqual([exportOne({...item.r,trial:1800}).主状态,exportOne({...item.r,trial:1800}).结余上限],['待核对','']);
  // 穷举三项成本的 8 种填法。数字相同但来源未证实时也不能补，明确为零算已填。
  let checks=0;
  for(const vendor of ['','甲','乙']) for(let mask=0;mask<8;mask++) {
    const partial={供货商:vendor};
    if(mask&1)partial.进价='10';
    if(mask&2)partial.运费='0';
    if(mask&4)partial.包装='0.4';
    const r=get(partial), x=exportOne(r);
    const good=mask===7 || vendor==='乙' || (!vendor && !mask);
    assert.equal(x.主状态,good?'预计有结余':'待核对',JSON.stringify(partial));
    assert.equal(x.结余下限,good?1.6:'');
    assert.deepEqual([r.lo,r.hi,r.ship,r.pack],[good||mask&1?1000:null,good||mask&1?1000:null,good||mask&2?0:null,good||mask&4?40:null]);
    if(mask===7)assert.equal(x.成本来源,'导入表');
    else if(good)assert.match(x.成本来源,/成本库.*乙/);
    else assert.match(x.原因,/同源/);
    checks++;
  }
  const extra = [
    [{供应商:'乙',进价:'8'},quote,/成本与库中报价不一致/],
    [{供货商名称:'乙',包装:'0'},quote,/成本与库中报价不一致/],
    [{常用供应商:'乙',运费:'1'},quote,/成本与库中报价不一致/],
    [{供应商名称:'乙',进货下限:'9',进货上限:'10'},quote,/成本与库中报价不一致/],
    [{供应商:'乙',进货下限:'10'},quote,/区间不全/],
    [{供应商:'乙',进货上限:'10'},quote,/区间不全/],
    [{供应商:'乙',进价:'2x'},quote,/金额无效/],
    [{供应商:'乙',进价:'10'},{...quote,source:''},/未标明供货商/],
    [{供应商:'常用',进价:'10'},{...quote,source:'常用'},/未标明供货商/],
    [{供应商:'备选',运费:'0'},{...quote,source:'备选'},/未标明供货商/],
    [{供应商:'乙',进价:'10'},{...quote,packing:''},/缺包装费/],
    [{供应商:'乙',运费:'0'},{...quote,shipping:''},/成本与库中报价不一致/],
    [{},{...quote,shipping:''},/缺运费/],
    [{},{...quote,sku:'X2'},/缺进货价/],
    [{},null,/缺进货价/],
  ];
  for(const [input,product,reason] of extra) {
    const output=exportOne(get(input,product));
    assert.equal(output.主状态,'待核对');assert.equal(output.结余下限,'');
    assert.equal(output.需关注,'是');assert.match(output.原因,reason);
  }
  const manual = get({供应商:'甲',进价:'8',运费:'4',包装:'1'});
  assert.equal(exportOne(manual).结余下限,-1);
  const interval=exportOne(get({供应商:'甲',进货下限:'7',进货上限:'8',运费:'4',包装:'1'}));
  assert.deepEqual([interval.结余下限,interval.结余上限],[-1,0]);
  const pure=exportOne(get({}, {...quote,source:'',shipping:0,packing:0}));
  assert.deepEqual([pure.结余下限,pure.另付运费,pure.另付包装],[2,0,0]);
  // 旧版已存的跨源结果不冒充补丁重算。保留原供应商、金额、来源与导出。
  const legacy={...manual,ship:0,pack:40,source:'成本库 · 包装、运费 · 乙 2026-12-18'};
  const snapshot={id:'before',name:'旧批',date:'2026-12-18',rule:'R0.2',demo:false,rows:[legacy]};
  const copy=structuredClone(snapshot);
  assert(batch.valid({snapshots:[snapshot]}));
  assert.equal(exportOne(legacy).结余下限,3.6);assert.deepEqual(snapshot,copy);
  record('D01 同源补缺、导出和历史回归',{三项组合:checks,异常缺项:extra.length,原例:blocked.原因,完整甲:-1,纯库乙:1.60,旧快照原值:3.60});
}
async function edge() {
  const preview=path.join(evidence,'02-预览.html');
  execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),'--preview',preview]);
  assert.match(fs.readFileSync(preview,'utf8'),/window\.DSVersion="0\.3\.1"/);
  const digest = f => require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  record('实测文件 SHA-256',{preview:digest(preview),js:digest(path.join(__dirname,'batch.js')),css:digest(path.join(__dirname,'batch.css'))});
  const pw=process.env.PW_PACKAGE || path.join(fs.readFileSync(path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/selected-framework'),'utf8').trim(),'dependencies/node/node_modules/playwright');
  const browser=await require(pw).chromium.launch({headless:true,channel:'msedge',args:['--disable-background-networking','--disable-sync','--disable-component-update','--no-first-run']});
  try {
    const ctx=await browser.newContext({offline:true,serviceWorkers:'block',locale:'zh-CN',viewport:{width:1093,height:525}});
    const errors=[],external=[];
    ctx.on('request',r=>{if(/^https?:/.test(r.url())) external.push(r.resourceType())});
    const p=await ctx.newPage();
    p.setDefaultTimeout(3500);
    p.on('pageerror',e=>errors.push(e.message));
    const $=s=>p.locator(s), click=s=>$(s).click(), by=(k,a)=>'#ds-batch [data-b="'+k+'"]'+(a===undefined?'':'[data-arg="'+a+'"]');
    const act=(k,a)=>click(by(k,a)), go=k=>click('[data-module="'+k+'"]'), yes=()=>click('#ds-confirm .primary');
    const fill=(s,v)=>$(s).fill(v), rows=()=>$('#ds-batch tbody tr').count(), line=i=>'#ds-batch tr[data-row="'+i+'"]';
    const shot=async (name,w=1093,h=525) => {
      await p.setViewportSize({width:w,height:h});
      await p.waitForTimeout(230);
      const size=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
      assert.equal(size[0],size[1],name+' 页面横向溢出');
      await p.screenshot({path:path.join(evidence,name+'.png'),animations:'disabled'});
    };
    const save=async name=>{
      await act('save');await fill('[data-name]',name);await act('commit');
      await $('#ds-batch dialog').waitFor({state:'hidden'});
      assert.match(await $('.b-status').innerText(),/已保存快照/);
    };
    const download=async(k,name)=>{
      const [d]=await Promise.all([p.waitForEvent('download'),act(k)]);
      const filename=path.join(evidence,name);await d.saveAs(filename);return filename;
    };
    const fileText=filename=>p.evaluate(({bytes,name})=>window.DSFiles.read(new File([Uint8Array.from(bytes)],name)),
      {bytes:[...fs.readFileSync(filename)], name:path.basename(filename)});
    const table=async filename=>parse(await fileText(filename));
    await p.goto(pathToFileURL(preview).href);
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    record('集成预览环境',{node:process.version,edge:browser.version(),system:os.release(),offline:true});
    await go('batch');
    await shot('01-导入');
    const template=await download('template','模板.xlsx');
    const header=await fileText(template);
    assert.match(header,/SKU/);
    await act('sample','ten');assert.equal(await rows(),10);
    await act('filter','risk');assert.equal(await rows(),5);
    await shot('02-风险',1366,680);await shot('03-窄屏',390,720);
    await p.setViewportSize({width:1093,height:525});
    await act('edit',1);await fill('[data-price-edit]','30.80');
    assert.match(await $('[data-preview]').innerText(),/27\.80.*保本/);
    await shot('04-试价');
    const applyRect=await $(by('apply')).boundingBox();
    assert(applyRect.y+applyRect.height<525);
    await shot('07-短屏',911,425);
    const rect=await $(by('apply')).boundingBox();
    assert(rect.y+rect.height<425);
    await p.setViewportSize({width:1093,height:525});
    await act('apply');assert.equal(await rows(),4);
    await act('undo');assert.equal(await rows(),5);assert.match(await $(line(1)).innerText(),/-0\.90/);
    await fill('[data-search]','K0008');assert.equal(await rows(),1);
    await act('save');await $('#ds-batch dialog').press('Escape');
    await save('十行快照');await act('import');await act('sample','hundred');
    await act('filter','risk');assert.equal(await rows(),44);
    const xlsx=await download('xlsx','百行筛选.xlsx'), csvOut=await download('csv','百行筛选.csv');
    const ref=answers.slice(0,100).filter(x=>x.需关注==='是').map(x=>x.规格ID);
    for(const f of [xlsx,csvOut])assert.deepEqual((await table(f)).map(x=>x.SKU),ref);
    record('示例、筛选、搜索、局部改价与撤销、导出实际回读',{ten:5,hundred:44,formats:['XLSX','CSV']});
    await act('list');await act('open',0);await yes();
    assert.equal(await rows(),10);
    await act('import');
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),act('pick')]);
    await chooser.setFiles(csv('1-活动前/百行试算'));
    await $(line(99)).waitFor();assert.equal(await rows(),100);
    await shot('05-百行');
    await go('catalog');await yes();
    await click('[data-cat=import]');
    await fill('#ds-catalog textarea','SKU\t商品名\t到仓单价\t另付运费\t另付包装\t供应商\n0007\t示范螺母\t18\t2.50\t0.50\t样品甲');
    await click('[data-cat=preview]');await click('[data-cat=insert]');await yes();
    await $('[data-cat=edit][data-key="0007"]').waitFor();
    await go('batch');
    const input='SKU\t活动价\t商家券\t平台费\t推广费\t售后\t进货价\n0007\t29.90\t3\t0.6\t5\t1.20\t\n无报价\t29.90\t3\t0.6\t5\t1.2\t';
    await fill('[data-paste]',input);await act('paste');
    assert.match(await $(line(0)).innerText(),/-0\.90/);assert.match(await $(line(1)).innerText(),/待核对/);
    await act('edit',0);assert.match(await $('#ds-batch dialog').innerText(),/样品甲/);
    await fill('[data-price-edit]','30.81');await act('apply');await save('成本库快照');
    await go('catalog');await click('[data-cat=edit][data-key="0007"]');
    await fill('#ds-catalog [name=cost]','24');await click('[data-cat=save]');await $('#ds-catalog dialog').waitFor({state:'hidden'});
    await p.reload();await go('batch');await act('list');await act('open',0);
    assert.match(await $(line(0)).innerText(),/\+0\.01/);
    await act('edit',0);assert.match(await $('#ds-batch dialog').innerText(),/18\.00/);
    await shot('06-恢复成本');await p.keyboard.press('Escape');await act('import');
    await fill('[data-paste]',input);await act('paste');assert.match(await $(line(0)).innerText(),/-6\.90/);
    const partial=input.split('\n').slice(0,2).join('\n')+'16';
    await act('import');await fill('[data-paste]',partial);await act('paste');await yes();
    assert.match(await $(line(0)).innerText(),/待核对[\s\S]*未填供货商/);
    const complete=partial.replace('进货价\n','进货价\t运费\t包装\n')+'\t2.5\t0.5';
    await act('import');await fill('[data-paste]',complete);await act('paste');await yes();
    assert.match(await $(line(0)).innerText(),/\+1\.10/);
    record('CSV 文件、粘贴、库价更新与重开',{sku:'0007',initial:-0.90,restoredTrial:0.01,newCost:-6.90,未署名只填进价:'待核对',manual:1.10});
    await act('list');await act('remove',0);await p.keyboard.press('Escape');
    assert.equal(await $(by('open')).count(),2);
    await act('remove',0);await yes();await $(by('open',1)).waitFor({state:'detached'});
    assert.equal(await $(by('open')).count(),1);await p.keyboard.press('Escape');
    await act('import');await fill('[data-paste]','SKU\t售价\t售价\nX\t29\t30');await act('paste');
    assert.match(await $('#ds-batch [data-error]').innerText(),/重复/);
    await p.keyboard.press('Escape');assert.match(await $(line(0)).innerText(),/\+1\.10/);
    const [xls]=await Promise.all([p.waitForEvent('download'),p.evaluate(()=>{
      window.DSFiles.download('试验输入.xlsx',[
        ['SKU','商品名','售价','进价','运费','包装费','商家券','另扣平台费','售后','推广费'],
        ['000123456789012345','=1+2',32.2,29,2.4,0.5,0,0.26,0,0],
        ['未定成本','测试二',38,'',2.4,0.5,0,0.30,0,0],
      ]);
    })]);
    const inputFile=path.join(evidence,'试验输入.xlsx');await xls.saveAs(inputFile);
    await act('import');await $('[data-file]').setInputFiles(inputFile);await yes();
    await $(line(1)).waitFor();
    assert.match(await $(line(0)).innerText(),/\+0\.04/);assert.match(await $(line(1)).innerText(),/待核对/);
    await fill('[data-search]','000123456789012345');
    const result=await table(await download('xlsx','单行回读.xlsx'));
    assert.equal(result.length,1);assert.equal(result[0].SKU,'000123456789012345');assert.equal(result[0].商品名,'=1+2');
    const safeCSV=await download('csv','单行回读.csv');
    assert(fs.readFileSync(safeCSV,'utf8').includes("'=1+2"));
    record('快照删除及取消、重复列名保留旧批、XLSX 导入、仅搜索结果导出',{sku:result[0].SKU,收益:result[0].结余下限,公式样名称:'文本'});
    // D01 原例、缺一项、无来源、库内已含和原表全填，分别保留原活动号。
    await p.reload();await go('catalog');await click('[data-cat=import]');
    const catInput='SKU\t商品名\t供应商\t到仓单价\t另付运费\t另付包装\t备选供应商\t备选到仓单价\t备选已含到买家运费\t备选另付包装\n'+
      'X1\t测试螺母\t甲\t8\t4\t1\t乙\t10\t是\t0.40';
    await fill('#ds-catalog textarea',catInput);await click('[data-cat=preview]');await click('[data-cat=insert]');await yes();
    await $('[data-cat=edit][data-key="X1"]').waitFor();
    const cases=[
      ['甲进价','甲','8','',''],['甲完整','甲','8','4','1'],['全空','','','',''],
      ['乙缺运费','乙','10','','0.4'],['缺来源','','10','','0.4'],['甲缺包装','甲','8','4',''],
      ['同名价异','乙','8','',''],['乙只填运费','乙','','0',''],['甲只署名','甲','','',''],['乙只署名','乙','','',''],
    ];
    const costs=['活动ID\t常用供货商\t进货价\t另付运费\t另付包装\tSKU\t拟活动价\t商家券\t另扣平台费\t预计售后\t预计推广费',
      ...cases.map(row=>[...row,'X1',12,0,0,0,0].join('\t'))].join('\n');
    for(const [filename,v] of [['D01-成本库.tsv',catInput],['D01-核算表.tsv',costs]])fs.writeFileSync(path.join(evidence,filename),v);
    await go('batch');await fill('[data-paste]',costs);await act('paste');await $(line(9)).waitFor();
    await $('#ds-message').waitFor({state:'hidden',timeout:6000});
    await shot('D01-同批对照');
    const list=await $('#ds-batch tbody').innerText();
    assert.match(await $(line(0)).innerText(),/供货商.*不符/);assert.doesNotMatch(list,/\+3\.60/);
    await act('edit',0);await fill('[data-price-edit]','18');
    const pending=await $('[data-preview]').innerText();
    assert.match(pending,/待核对.*同源/);assert.doesNotMatch(pending,/有结余/);
    await shot('D01-待核试价',911,425);
    await act('apply');await act('undo');assert.equal(await $('#ds-batch tbody').innerText(),list);
    await act('edit',2);await fill('[data-price-edit]','10.39');
    assert.match(await $('[data-preview]').innerText(),/-0\.01/);
    await act('apply');await act('undo');
    assert.equal(await $('#ds-batch tbody').innerText(),list);
    await save('同源快照');
    const d01=await table(await download('csv','D01-试价撤销后.csv'));
    const expected=[null,-1,1.6,1.6,null,null,null,1.6,null,1.6];
    assert.equal(d01.length,expected.length);
    for (const [i,x] of d01.entries()) {
      assert.equal(x.活动ID,cases[i][0]);assert.equal(x.常用供货商,cases[i][1]);
      const n=expected[i];
      assert.equal(x.主状态,n===null?'待核对':n<0?'预计亏损':'预计有结余',x.活动ID);
      assert.equal(x.需关注,n===null||n<0?'是':'否');
      for(const k of ['结余下限','结余上限'])assert.equal(x[k]===''?null:Number(x[k]),n);
      if(n===null)assert.deepEqual([x.进货下限,x.另付运费,x.另付包装],cases[i].slice(2));
      if(n===1.6){assert.equal(x.另付运费,'0');assert.equal(x.另付包装,'0.4');assert.match(x.成本来源,/成本库.*乙/);}
    }
    await act('filter','missing');assert.equal(await rows(),5);
    const missing=await table(await download('xlsx','D01-待核.xlsx'));
    assert.deepEqual(missing.map(x=>x.活动ID),d01.filter(x=>x.主状态==='待核对').map(x=>x.活动ID));
    await act('filter','all');
    record('D01 浏览器同批逐行核对',{试价:pending,结果:d01.map(x=>[x.活动ID,x.主状态,x.结余下限,x.成本来源])});

    // 保持替换确认框打开，在第二页改同店报价。既要截住等待期间的变动，也要截住下次直接尝试。
    const other=await ctx.newPage();other.setDefaultTimeout(5000);other.on('pageerror',e=>errors.push(e.message));
    await other.goto(pathToFileURL(preview).href);await other.click('[data-module=catalog]');
    await other.click('[data-cat=edit][data-key="X1"]');await other.fill('#ds-catalog [name=b_cost]','13');
    await p.bringToFront();
    await act('edit',1);await fill('[data-price-edit]','13');await act('apply');
    const original=await $('#ds-batch tbody').innerText();assert.match(await $(line(1)).innerText(),/保本/);
    const next='SKU\t活动价\t商家券\t平台费\t推广费\t售后\nX1\t12\t0\t0\t0\t0';
    await act('import');await fill('[data-paste]',next);await act('paste');
    await $('#ds-confirm[open]').waitFor();
    await other.bringToFront();
    await other.click('[data-cat=save]');await other.locator('#ds-catalog dialog').waitFor({state:'hidden'});
    assert.match(await other.locator('#ds-catalog tbody').innerText(),/13\.00/);
    await p.bringToFront();await yes();
    async function checkStale(name) {
      const msg=$('#ds-batch dialog[open] [data-error]').filter({hasText:'另一窗口'});
      await msg.waitFor();await shot(name,911,425);
      assert.equal(await $('[data-paste]').inputValue(),next);
      assert.equal(await $('#ds-batch tbody').innerText(),original);
      const pos=await msg.evaluate(e=>{
        const r=e.getBoundingClientRect(),d=e.closest('dialog').getBoundingClientRect();
        return {文本:e.innerText,提示:[r.top,r.bottom],弹窗:[d.top,d.bottom],
          可见:r.top>=Math.max(d.top,0)&&r.bottom<=Math.min(d.bottom,innerHeight)&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e};
      });
      assert.equal(pos.可见,true);record(name,pos);
    }
    await checkStale('D03-等待确认时改价');
    await p.keyboard.press('Escape');await $('#ds-batch dialog').waitFor({state:'hidden'});
    await act('import');await fill('[data-paste]',next);await act('paste');
    await checkStale('D03-旧窗口新导入');
    await p.keyboard.press('Escape');await act('undo');assert.equal(await $('#ds-batch tbody').innerText(),list);
    await act('list');await act('open',0);await yes();await $('#ds-confirm').waitFor({state:'hidden'});
    assert.deepEqual(await table(await download('csv','D01-旧窗口重开.csv')),d01);
    await p.reload();await go('batch');await act('list');await act('open',0);
    assert.deepEqual(await table(await download('xlsx','D01-改库后重开.xlsx')),d01);
    await act('import');await fill('[data-paste]',next);await act('paste');
    await $(line(0)).filter({hasText:'-1.40'}).waitFor();assert.equal(await rows(),1);
    record('D03 旧页和刷新后快照逐格回读',{快照金额:1.60,新库价:13,刷新重贴:await $(line(0)).innerText()});
    await other.close();

    // 将虚构的旧结构快照恢复到一个新副本，页面和导出保留旧值，并给出未重核提示。
    const [old]=batch.prepare([{SKU:'MX',常用供货商:'甲',活动价:'12',商家券:'0',进价:'8',包装:'0.40',运费:'0',
      平台费:'0',推广费:'0',售后:'0'}],api);
    old.source='成本库 · 包装、运费 · 乙 2026-12-18';
    const originalSnapshot={id:'old',date:'2026-12-18',rule:'R0.2',name:'历史混源',demo:false,rows:[old]};
    const body={type:'ds-store',schema:1,version:'0.3',created:'2026-12-18T10:00:00.000Z',shop:'旧练习店',
      parts:{batch:{snapshots:[originalSnapshot]}},saved:[]};
    const backup=path.join(evidence,'D01-合成旧备份.json');
    fs.writeFileSync(backup,JSON.stringify({...body,checksum:require('node:crypto').createHash('sha256').update(JSON.stringify(body)).digest('hex')}));
    await p.reload();await go('batch');await click('#ds-backup');await $('#ds-load').setInputFiles(backup);
    await click('#ds-restore');await $('#ds-dialog').waitFor({state:'hidden'});
    await act('list');await act('open',0);
    assert.match(await $(line(0)).innerText(),/\+3\.60/);
    assert.match(await $('#ds-batch [role=alert]').innerText(),/未重新核对/);
    const [readOld]=await table(await download('csv','D01-历史原值.csv'));
    assert.deepEqual([readOld.常用供货商,readOld.成本来源,readOld.结余下限],['甲',old.source,'3.6']);
    await shot('D01-旧快照提醒');await act('edit',0);assert.match(await $('#ds-batch dialog').innerText(),/沿用原成本/);
    record('D01 合成旧版快照恢复',{旧值:readOld.结余下限,来源:readOld.成本来源,提醒:'保留原金额，未重新核对货源'});
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    record('页面错误与外部请求',{errors,external});
  } finally { await browser.close(); }
}
(async()=>{
  fs.mkdirSync(evidence,{recursive:true});
  rules();
  sameSource();
  if(process.argv.includes('--edge'))await edge();
  fs.writeFileSync(path.join(evidence,process.argv.includes('--edge')?'自测记录.json':'逐行验证.json'),JSON.stringify(findings,null,2));
})().catch(err=>{console.error(err);process.exitCode=1});
