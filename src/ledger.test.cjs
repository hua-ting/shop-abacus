// node 本机试用-0.3.1/ledger.test.cjs [--browser] [--v02] [--chrome] [--evidence]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const args = process.argv.slice(2);
const version = args.includes('--v02') ? '0.2' : '0.3.1';
const browserName = args.includes('--chrome') ? 'Chrome' : 'Edge';
const evidence = args.includes('--evidence');
const dir = path.join(root, '版本记录/0.3.1/01-证据');
const tag = version + '-' + (args.includes('--browser') ? browserName : 'Node');
const lines = [];
const log = (...xs) => {
  lines.push(xs.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  console.log(lines.at(-1));
};
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
if (evidence) fs.mkdirSync(dir, {recursive:true});
let mod;
global.window = { DS:{ register: (k,m) => { assert.equal(k,'ledger'); mod=m; } } };
require('./files.js');
require('./ledger.js');
const parse = window.DSFiles.parse;
const csv = file => parse(read('开发前准备/' + file + '.csv'));
const samples = '02-模拟店铺/2-活动后/';
const orders = csv(samples+'订单'), events = csv(samples+'售后流水');
const added = csv('12-批量验收/4-补充输入/QA47-A-新增补偿');
const conflicts = csv('12-批量验收/4-补充输入/QA47-B-同号冲突');
const orphan = csv('02-模拟店铺/4-异常输入/售后重导与孤立行');
const today = '2026-12-19';
const at = (d,day='2026-07-18') => mod.report(d,day.slice(0,7),day);
const check = (actual,expected) => {
  for (const [k,v] of Object.entries(expected)) assert.deepEqual(actual[k],v,k);
};
// 只读 V0.3 的原始反例，新增输入均为虚构。
const proof = '版本记录/0.3/试用期体检/01-证据/Edge-yjRQ0E/';
const L1 = name => read(proof+'L1'+name+'.tsv').trimEnd();
const bill = L1('订单'), once = L1('正常'), twice = L1('同一退件返款');
const head='订单号,下单日,规格ID,件数,售后前商家收入,整单货款,整单另付运费,整单另付包装,整单平台费,整单推广费,成本依据,入账日,资金流水号';
const normalOrder='U,2026-04-03,X1,1,32,28,2,1,0,0,实际,2026-04-07,Y1';
const feeOrder=head+',附加扣费\n'+normalOrder+',4';
const outlay='事件流水号,订单号,登记日,类型,状态,生效日,额外支出\nU1,U,2026-04-08,额外支出,已生效,2026-04-08,4';
const feeEvent=outlay.split('\n')[0]+',二次扣费\n'+outlay.split('\n')[1]+',0';
function patchTests() {
  const load=(t,d,raw)=>{
    const r=mod.imported(t,typeof raw==='string'?parse(raw):raw,d,today);
    assert.deepEqual(r.errors,[]);return r.next;
  };
  const blocked=(d,lines)=>{
    const r=mod.imported('events',lines,d,today);
    assert.match(r.errors.join(' '),/疑似重复回收/); return r;
  };
  const zero=mod.initial(), base=load('orders',zero,bill), one=load('events',base,once);
  const [refund,h1]=parse(once), [h2]=parse(twice);
  check(at(one,'2026-04-30').s,{profit:-400,cash:-3500,returned:2500,loss:1000});
  const legacy=blocked(one,[h2]).next;
  blocked(base,[refund,h2,h1]);blocked(zero,[h1,h2]);
  blocked(one,[{...h2,回收货值或返款:'24',验货结果:'可再售'}]);
  blocked(one,[{...h2,退货物流代号:'',原明细号:''}]);
  blocked(one,[{...h2,售后号:'',原明细号:''}]);
  blocked(one,[{...h2,退货物流代号:'',售后号:''}]);
  blocked(one,[{...h2,退货物流代号:'',售后号:'',原明细号:''}]);
  blocked(one,[{...h2,售后号:'新编号'}]);
  const dup=mod.imported('events',[h1],one,today);
  check(dup,{skipped:1,errors:[],add:[]});
  assert.match(mod.imported('events',[{...h1,回收货值或返款:'24'}],one,today).errors.join(' '),/同号冲突/);
  for (const row of [{...h2,原明细号:'A-2'},{...h2,退货物流代号:'包B'}]){
    const v=at(load('events',one,[row]),'2026-04-30');
    check(v.s,{profit:2100,returned:5000,loss:-1500});assert.equal(v.issues.length,0);
  }
  const single=load('events',base,[refund,{...h1,退回件数:'2',回收货值或返款:'50'}]);
  assert.equal(at(single).s.profit,2100);
  for(const control of [
    {...h2,回收货值或返款:'0',退回件数:''},
    {...h2,状态:'待核',生效日:''},
    {...h2,状态:'已取消',生效日:''},
    {...h2,订单号:'另单'}
  ]) assert.equal(at(load('events',one,[control])).s.profit,-400);
  const undo={事件流水号:'X1',订单号:'A',登记日:'2026-05-01',类型:'冲正',状态:'已生效',生效日:'2026-05-01',
    冲正原事件号:'H1',退回件数:'1',回收货值或返款:'25'};
  const after={...h2,登记日:'2026-05-01',生效日:'2026-05-01'};
  blocked(one,[undo,h2]);
  blocked(one,[{...undo,回收货值或返款:'24'},after]);
  const replaced=load('events',one,[after,undo]);
  check(at(replaced,'2026-04-30').s,{profit:-400,cash:-3500,returned:2500});
  check(at(replaced,'2026-05-31').s,{profit:-400,cash:null,returned:0});
  const split=load('events',one,[{...undo,回收货值或返款:'10',退回件数:''}]);
  assert.equal(at(load('events',split,[{...undo,事件流水号:'X2',回收货值或返款:'15'},after])).s.profit,-400);
  log('D02 原例、同批逆序、未关联、缺标识、改额、部分冲回拦截。分件、分包、整单合并、全冲重录、重复跳过通过');
  const copy=structuredClone(legacy);
  assert(mod.valid(legacy));
  const v=at(legacy,'2026-04-30');
  check(v.s,{profit:null,covered:0,cash:-3500,returned:null,loss:null,refund:3500});
  check(v.orders[0],{profit:null,invalid:true,thisMonth:null,delta:null});
  assert.deepEqual(v.issues.map(x=>x.row.id).sort(),['A','H1','H2']);
  const sheets=mod.workbook(legacy,v,'2026-04','2026-04-30','虚构',version);
  assert.equal(Object.fromEntries(sheets.月报).原单累计暂余,'');
  assert.deepEqual(sheets.订单利润[1].slice(4,7),['','','']);
  assert.deepEqual(sheets.售后事件.slice(2).map(r=>r[13]),[25,25]);
  const unchanged=load('events',legacy,[h1]);
  assert.deepEqual(unchanged,copy);
  const corrected=load('events',legacy,[undo]);
  assert.equal(at(corrected,'2026-04-30').s.profit,null);
  assert.equal(at(corrected,'2026-05-01').s.profit,-400);
  const other=load('orders',legacy,head+'\n'+normalOrder);
  assert.equal(at(load('events',other,outlay)).s.profit,-300);
  assert.deepEqual(legacy,copy);
  log('D02 旧账可读，原值、资金及无关订单保留，冲突单暂余、当月回收和净损失留空。旧月份与全冲后月份分别核实');
  for (const [t,raw,key] of [['orders',feeOrder,'附加扣费'],['events',feeEvent,'二次扣费']]){
    const r=mod.imported(t,parse(raw),zero,today);
    assert.equal(r.next,zero);assert.equal(r.add.length,0);
    assert.equal(r.errors.length,1);assert(r.errors[0].includes(key));
    assert.match(r.errors[0],/第 2 行.*额外支出/);
  }
  const mixed=mod.imported('orders',[0,1,2,3,4].map(i=>({...parse(feeOrder)[0],附加扣费:i===2?'':String(i),运费险:i===4?'1':'',其他:''})),zero,today);
  assert.equal(mixed.errors.length,3);
  assert.match(mixed.errors[0],/第 2–3、5–6 行/);assert.match(mixed.errors[1],/第 6 行/);
  assert.match(mixed.errors[2],/全列空白/);
  assert(mod.imported('events',[{...events[0],额外支出:'9'}],zero,today).errors.length);
  const regular=load('orders',zero,head+'\n'+normalOrder);
  check(at(load('events',regular,outlay),'2026-04-30').s,{profit:-300,cash:3200,extra:400});
  check(at(load('orders',zero,head+'\n'+normalOrder.replace(',32,',',28,')),'2026-04-30').s,{profit:-300,cash:2800,extra:0});
  log('D04 订单与售后未知列、空列、零、多个范围、模拟表混列均拦截。另记 4 元及收入已净扣均为 −3 元');
}
function unit() {
  log('Node',process.version,'ledger.js',sha(path.join(__dirname,'ledger.js')));
  const d=mod.demo();
  assert(mod.valid(mod.initial()) && mod.valid(JSON.parse(JSON.stringify(d))));
  check(at(d,'2026-03-31').s,{cash:9400,profit:2400,refund:500});
  const april=at(d,'2026-04-30');
  check(april.s,{cash:-1590,profit:550,refund:5300,loss:2650,debit:5600,unmatched:-600,
    matched:-990,unmatchedDebit:600,pending:300});
  assert.deepEqual(april.orders.map(o=>o.profit),[50,500]);
  check(at(d,'2026-05-02').s,{cash:-300,profit:550,pending:0});
  log('跨月例题通过。4 月分值',april.s);
  const corrected = structuredClone(d);
  Object.assign(corrected.events.at(-1),{order:'A',kind:'退款',status:'已生效',effect:'2026-04-29'});
  assert(mod.valid(corrected));
  check(at(corrected,'2026-04-30').s,{cash:-1590,profit:-50,unmatched:0});
  for (const change of [
    x=>x.orders.push(x.orders[0]), x=>x.events.push(x.events[0]),
    x=>x.events[0].bank=x.orders[0].bank, x=>x.orders[0].id='7.123E+17',
    x=>x.events[6].comp=201, x=>x.events[6].ref='C2', x=>x.events[6].order='B',
    x=>x.events[4].inspect='待签收', x=>x.events[4].status='已取消',
    x=>x.orders[0].cost=-1, x=>x.orders[0].cost=0.1, x=>x.orders[0].date='2026-02-29',
    x=>x.events[0].status='申请中', x=>x.orders[0].cost='3000',
  ]) {
    const x=structuredClone(d); change(x); assert(!mod.valid(x),String(change));
  }
  const pending=mod.toRow('events',{id:'NEW',date:'2026-04-04',order:'A',kind:'退款',status:'申请中',buyer:'29'},'手填',today);
  const p={...d,events:[...d.events,pending]};
  assert(mod.valid(p));
  check(at(p,'2026-04-30').s,{cash:-1590,profit:550,refund:5300});
  const missing=structuredClone(d);
  missing.orders[0].cost=null;
  assert.equal(at(missing).orders[0].profit,null);
  check(at(missing).s,{covered:1,profit:500});
  const excessive=structuredClone(d);
  excessive.events[4].returned='3';
  assert.equal(at(excessive).orders[0].profit,null);
  assert(at(excessive).issues.some(x=>x.reason.includes('退件数超范围')));
  log('缺成本、申请未扣、超退、补配、冲正上限及备份结构与重复校验通过');
  let data=mod.initial();
  const load = (t,rows,n,skip=0) => {
    const r=mod.imported(t,rows,data,today);
    assert.deepEqual(r.errors,[]); assert.equal(r.add.length,n); assert.equal(r.skipped,skip);
    data=r.next;
  };
  load('orders',orders,3000); load('events',events,330);
  load('orders',orders,0,3000); load('events',events,0,330);
  const answers=csv('02-模拟店铺/3-核对答案/订单逐笔答案');
  const v=at(data);
  assert.equal(v.s.cash,null);
  check(v.s,{profit:829251,covered:3000});
  const byId = new Map(v.orders.map(o=>[o.row.id,o]));
  for (const a of answers) {
    const o=byId.get(a['订单号']);
    assert.equal(o.before,Math.round(+a['整单售后前结余']*100));
    assert.equal(o.profit,Math.round(+a['整单最终结余']*100));
  }
  assert.deepEqual(v.cohorts.map(c=>c.profit),[70286,258156,254059,246750]);
  assert.equal(v.cohorts.reduce((a,c)=>a+c.qty,0),4153);
  assert.deepEqual(['03-31','04-30','05-31','06-30','07-18'].map(m=>at(data,'2026-'+m).s.loss),
    [21600,43931,45642,30606,6747]);
  assert.equal(at(data,'2026-03-31').orders.find(o=>o.row.id==='O00047').profit,166);
  assert.equal(byId.get('O00047').profit,-757);
  log('3,000 单逐笔比对及月份归属通过，单位分',v.cohorts);
  load('events',orphan,1,2);
  assert.equal(at(data).s.profit,829251);
  assert(at(data).issues.some(i=>i.row.id==='R9999' && i.amount===-100));
  load('events',added,1); load('events',added,0,1);
  assert.equal(at(data).s.profit,829271);
  assert.match(mod.imported('events',conflicts,data,today).errors[0],/同号冲突/);
  assert.equal(at(data).s.profit,829271);
  log('重导、孤立款、同号差异通过，补偿后 8292.71');
  patchTests();
}

async function browserTest() {
  const framework = () => fs.readFileSync(path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/selected-framework'),'utf8').trim();
  const {chromium}=require(process.env.PW_PACKAGE || path.join(framework(),'dependencies/node/node_modules/playwright'));
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ds-ledger-'));
  const html=path.join(temp,'preview.html');
  execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),'--preview',html,...(version==='0.2'?['--v02']:[])]);
  const bin=browserName==='Edge'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser=await chromium.launch({headless:true,executablePath:bin,args:['--disable-background-networking','--no-first-run']});
  log(version,browserName,browser.version(),'临时预览 SHA-256',sha(html));
  try {
    const ctx=await browser.newContext({offline:true,viewport:{width:1366,height:768}});
    const errors=[];
    // Edge 下载面板会在独立内部页加载 edge:// 资源，仅记录对外请求。
    ctx.on('request',r=>{if (!/^(file|edge|chrome|blob|data):/.test(r.url())) errors.push(new URL(r.url()).protocol);});
    const p=await ctx.newPage();
    p.setDefaultTimeout(4500);
    p.on('pageerror',e=>errors.push(e.message));
    const l=s=>p.locator('#ds-ledger '+s);
    const btn=(k,id)=>l('[data-lg="'+k+'"]'+(id==null?'':'[data-id="'+id+'"]'));
    const click=(k,id)=>btn(k,id).first().click();
    const f=k=>l('dialog [name="'+k+'"]');
    const set=async fields=>{
      for (const [k,v] of Object.entries(fields))
        if (['kind','basis','status','inspect','table'].includes(k)) await f(k).selectOption(v);
        else await f(k).fill(v);
    };
    const has=async (sel,...values)=>{
      const s=(await l(sel).innerText()).replace(/\s/g,'').replaceAll('−','-');
      for(const value of values)assert(s.includes(value),value+' missing in '+s.slice(0,600));
    };
    const done=async()=>{
      await click('submit');
      await l('dialog').waitFor({state:'hidden'}).catch(async e=>{ throw Error(e.message+(await l('.lg-error').textContent())); });
    };
    const now=async()=>{await p.click('[data-module=ledger]');await l('.ds-stats').waitFor();};
    const snap=async name=>{
      if(evidence) await p.screenshot({path:path.join(dir,tag+'-'+name+'.png'),fullPage:true});
    };
    await p.goto(pathToFileURL(html).href);
    await now();
    await click('demo');
    await has('.ds-stats','-¥15.90','¥5.50','¥53.00','¥56.00','未匹配¥6.00');
    await has('.lg-rows','¥0.50','¥5.00');
    await snap('四月');
    await click('prev'); await has('.ds-stats','¥94.00','¥24.00');
    await click('next'); await click('next'); await has('.ds-stats','-¥3.00','¥5.50');
    await click('prev');
    await click('tab','issues'); await has('.lg-rows','未匹配原单','生效未入账');
    await click('tab','funds'); await has('.lg-rows','账R2','账X');
    await click('tab','cohorts'); await has('.lg-rows','2026-03','-¥23.50');
    const download = async (cmd,name) => {
      const request=p.waitForEvent('download');
      await click(cmd);
      const item=await request;
      const bytes=fs.readFileSync(await item.path());
      if(evidence) await item.saveAs(path.join(dir,tag+'-'+name+'.xlsx'));
      assert.equal(bytes.readUInt32LE(0),0x04034b50);
      return bytes;
    };
    const excel=await download('export','四月月报');
    const xml=excel.toString('utf8');
    for(const name of ['月报','订单原值','售后事件','本月资金','待核差额','下单月归属','修改前记录','订单利润'])
      assert(xml.includes('name="'+name+'"'),name);
    for(const n of [-15.9,5.5,53,56,6]) assert(xml.includes('<v>'+n+'</v>'));
    log('页面三月、四月、五月及月报导出通过，XLSX 字节',excel.length);
    for (const [width,height] of [[1093,525],[911,425],[390,844],[320,640]]) {
      await p.setViewportSize({width,height});
      await click('tab','orders');
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'页面溢出 '+width);
      if(width===390) await snap('窄屏');
      await click('event');
      assert(await l('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'弹窗溢出 '+width);
      await click('cancel');
    }
    await p.setViewportSize({width:1366,height:768});
    await click('demo');
    await has('.lg-rows','从一笔订单开始');
    const sku='000123456789012345';
    if(version==='0.3.1'){
      await p.click('[data-module=catalog]');
      await p.click('[data-cat=new]');
      for(const [k,v] of Object.entries({sku,name:'虚构甲',cost:'29'})) await p.fill('#ds-catalog [name="'+k+'"]',v);
      await p.click('[data-cat=save]');
      await p.locator('#ds-catalog dialog').waitFor({state:'hidden'});
      await now();
    }
    await click('order');
    await set({id:'001',sku,date:'2026-04-04',income:'32.20',shipping:'2.40',packing:'0.50',fee:'0.26',ad:'0',cash:'2026-04-04',bank:'0001'});
    if(version==='0.3.1'){
      await click('suggest');await click('use');
      assert.equal(await f('cost').inputValue(),'29.00');
      assert.equal(await f('basis').inputValue(),'估算');
      await set({qty:'2',income:'64.40',fee:'0.52'});
      assert.equal(await f('cost').inputValue(),'');
      await has('.lg-suggest','已清空');
      await click('submit');await has('.lg-error','请重新采用');
      await click('suggest');await click('use');
      assert.equal(await f('cost').inputValue(),'58.00');
      await done();await has('.ds-stats','¥2.98');
      await click('edit-orders','001');
      await set({income:'60'});
      await done();await has('.ds-stats','-¥1.42');
      await snap('两件亏损');
      await p.reload();await now();await click('edit-orders','001');
      await set({sku:'UNLISTED'});
      assert.equal(await f('cost').inputValue(),'');
      await click('submit');await has('.lg-error','请重新采用');
      await snap('换规格拦截');
      await set({cost:'37.00',qty:'1',sku});
      assert.equal(await f('cost').inputValue(),'37.00');
      await set({cost:'',income:'32.20',fee:'0.26'});
      await click('suggest');await click('use');
      assert.equal(await f('cost').inputValue(),'29.00');
      log('P0-01 改件数清空并拦截旧货款，重新采用 58 余 2.98。收入 60 时亏 1.42。重开换 SKU 仍拦截，手工货款保留');
      await set({basis:'实际'});
    } else await set({cost:'29'});
    await done(); await has('.ds-stats','¥0.04');
    await click('event','001');
    await set({id:'R001',date:'2026-04-05',status:'申请中',buyer:'0.10',reason:'虚构原因',tracking:'包乙'});
    await done(); await has('.ds-stats','¥0.04');
    await click('edit-events','R001');
    await set({status:'已生效',effect:'2026-04-06',refund:'0.10',cash:'2026-04-07',bank:'账2'});
    await done(); await has('.ds-stats','-¥0.06','¥31.84');
    await click('edit-events','R001');
    await set({status:'已取消',effect:'',cash:'',bank:''});
    await click('submit');await has('.lg-error','另记冲正');
    await click('cancel');await p.click('#ds-confirm button.primary');
    await has('.ds-stats','-¥0.06','¥31.84');
    await click('tab','history'); await has('.lg-rows','R001');
    await l('tr').filter({hasText:'R001'}).locator('[data-lg=old]').click();
    assert.equal(await f('status').inputValue(),'申请中');await click('cancel');
    await p.reload();await now();await has('.ds-stats','-¥0.06');
    log('小屏、手工录入、退款进度变更、历史和刷新重开通过');
    await click('import');await download('template','订单模板');
    const txt='订单号\t下单日\t件数\t整单货款\t成本依据\n002\t2026-04-02\t1\t\t待核';
    await set({paste:txt});await click('preview');await has('.lg-preview','新增1');await done();
    await click('tab','issues');await has('.lg-rows','缺售后前商家收入','整单货款');
    await click('import');await set({paste:txt});await click('preview');await has('.lg-preview','跳过重复1');
    await set({paste:txt.replace('待核','估算')});await click('preview');await has('.lg-preview','同号冲突');
    assert(await btn('submit').isDisabled());
    await click('cancel');await p.click('#ds-confirm button.primary');
    if(version==='0.3.1'){
      // 真实同店双窗口。查询和采用之间改价，旧查询与旧采用均须被挡住。
      await click('order');await set({id:'draft',sku,income:'32.20'});
      await click('suggest');await btn('use').waitFor();await has('.lg-suggest','29.00');
      const writer=await ctx.newPage();writer.setDefaultTimeout(5000);
      writer.on('pageerror',e=>errors.push(e.message));
      await writer.goto(pathToFileURL(html).href);
      await writer.click('[data-module=catalog]');
      await writer.click('[data-cat=edit][data-key="'+sku+'"]');
      await writer.fill('#ds-catalog [name=cost]','32.10');await writer.click('[data-cat=save]');
      await writer.locator('#ds-catalog tbody').filter({hasText:'32.10'}).waitFor();
      for(const cmd of ['use','suggest']){
        await click(cmd);
        await l('.lg-error').filter({hasText:/另一窗口|过期/}).waitFor();
        assert.equal(await f('cost').inputValue(),'');
        assert.equal(await f('income').inputValue(),'32.20');
        assert.equal(await f('id').inputValue(),'draft');assert.equal(await f('sku').inputValue(),sku);
        assert.equal(await btn('use').count(),0);
        await snap('D03-'+cmd);
        if(cmd==='use')await set({income:'32.20'});
      }
      await writer.close();await click('cancel');await p.click('#ds-confirm button.primary');
      await p.reload();await now();await click('edit-orders','001');
      assert.equal(await f('cost').inputValue(),'29.00');await click('cancel');
      await click('order');await set({sku});await click('suggest');await click('use');
      await p.waitForFunction(()=>document.querySelector('#ds-ledger [name=cost]').value==='32.10');
      await click('cancel');await p.click('#ds-confirm button.primary');
      log('D03 同店另一窗口改 29 为 32.10，旧采用、旧查询均阻止并保留草稿，重开原单 29，新查 32.10');
    }
    await p.click('#ds-store');await p.fill('#ds-name','虚构样本店');await p.click('#ds-create');
    await l('.lg-empty').waitFor();
    for(const [t,name,n] of [['orders','订单','3000'],['events','售后流水','330']]) {
      await click('import');await set({table:t});
      await f('file').setInputFiles(path.join(root,'开发前准备',samples,name+'.csv'));
      await btn('submit').waitFor();await l('.lg-preview b').waitFor();
      await has('.lg-preview','新增'+n,'错误0'); await done();
    }
    await has('.ds-stats','¥8,292.51','尚无平台资金记录');
    await click('tab','orders');await l('[data-lg-field=search]').fill('O00047');
    await has('.lg-rows','-¥7.57');
    await p.reload();await now();await has('.ds-stats','¥8,292.51');
    await click('tab','cohorts');await snap('模拟店下单月');
    await has('.lg-rows','¥2,467.50','¥702.86');
    log('模板、粘贴、冲突、店铺隔离、3,000 单和 330 条 CSV 导入重开通过');
    const shop=async name=>{
      await p.click('#ds-store');await p.fill('#ds-name',name);await p.click('#ds-create');
      await p.locator('#ds-current').filter({hasText:name}).waitFor();
      await l('.lg-empty').waitFor();
    };
    const cancel=async()=>{
      await click('cancel');await p.click('#ds-confirm button.primary');
      await l('dialog').waitFor({state:'hidden'});
    };
    const inspect=async(t,raw,how='paste')=>{
      await click('import');await set({table:t});
      if(how==='paste'){
        await set({paste:raw});await click('preview');
      }else{
        const file=how==='xlsx'?await excelFixture(raw):{name:'虚构.csv',mimeType:'text/csv',buffer:Buffer.from(raw)};
        await f('file').setInputFiles(file);
      }
      await l('.lg-preview b').waitFor();
    };
    const excelFixture=async raw=>{
      const [d]=await Promise.all([p.waitForEvent('download'),p.evaluate(rows=>window.DSFiles.download('样本.xlsx',rows),raw.split('\n').map(row=>row.split(',')))]);
      return {name:'虚构.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:fs.readFileSync(await d.path())};
    };
    const blocked=async(...words)=>{
      await has('.lg-preview','整批未写入',...words);
      assert(await btn('submit').isDisabled());
    };
    await shop('退件核查');
    await inspect('orders',bill);await done();
    await inspect('events',once+'\n'+twice.split('\n')[1]);
    await blocked('H1','H2','疑似重复回收');await cancel();
    await inspect('events',once);await done();await has('.ds-stats','-¥4.00','-¥35.00');
    await inspect('events',twice);await blocked('H1','H2','疑似重复回收');
    await snap('D02-二次回收');await cancel();
    await inspect('events',once);await has('.lg-preview','跳过重复2');assert(await btn('submit').isDisabled());await cancel();
    await inspect('events',twice.replace('A-1','A-2'));await done();await has('.ds-stats','¥21.00');
    await click('edit-events','H2');await set({detail:'A-1'});await click('submit');
    await has('.lg-error','疑似重复回收','H1','H2');assert.equal(await f('detail').inputValue(),'A-1');
    await snap('D02-编辑拦截');await cancel();
    await p.reload();await now();await has('.ds-stats','¥21.00');
    await click('tab','events');await click('edit-events','H2');
    assert.equal(await f('detail').inputValue(),'A-2');await click('cancel');
    log('D02 同批及分次换号阻止，正常单 −4，重复导入跳过 2，同包分件 +21，编辑冲突被拒，重开保留 A-2');
    await shop('未知列核查');
    for(const [t,source,col] of [['orders',feeOrder,'附加扣费'],['events',feeEvent,'二次扣费']]){
      for(const how of ['paste','csv','xlsx']){
        await inspect(t,source,how);await blocked(col,'第2行','额外支出','已扣过的不要再扣');
        assert((await f('paste').inputValue()).includes(col));
        if(how==='xlsx')await snap('D04-'+t);
        await cancel();await l('.lg-empty').waitFor();
      }
    }
    await inspect('orders',head+'\n'+normalOrder);
    assert(await btn('submit').isEnabled());await set({paste:feeOrder});
    assert(await btn('submit').isDisabled());await click('preview');await blocked('附加扣费');
    await set({paste:head+'\n'+normalOrder});await click('preview');await done();
    await inspect('events',outlay,'xlsx');await done();
    await p.reload();await now();await has('.ds-stats','-¥3.00','¥32.00');
    await has('.lg-body>.lg-note','新增支出¥4.00');
    const proper=await download('export','D04-归属后月报');
    assert(proper.toString('utf8').includes('<v>-3</v>'));
    log('D04 订单和售后各经粘贴、CSV、XLSX 均拦截且原值留存。改表撤销原预览，另记支出后重开平台 32、暂余 −3，月报核实');
    if(version==='0.3.1'){
      // 在独立离线上下文用冻结 HTML 生成旧账，再通过产品备份恢复，绝不改写旧文件。
      const frozen=path.join(root,'店铺算盘-本机试用.html');
      assert.equal(sha(frozen),'4c54b086e9e580b67167f5c94017621924188427d333523575040e3b6655b34b');
      const prior=await browser.newContext({offline:true});
      prior.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('外部请求');});
      const q=await prior.newPage();q.setDefaultTimeout(5000);
      q.on('pageerror',e=>errors.push(e.message));
      await q.goto(pathToFileURL(frozen).href);await q.click('[data-module=ledger]');
      for(const [table,raw] of [['orders',bill],['events',once],['events',twice]]){
        await q.click('[data-lg=import]');await q.selectOption('#ds-ledger [name=table]',table);
        await q.fill('#ds-ledger [name=paste]',raw);await q.click('[data-lg=preview]');
        await q.click('[data-lg=submit]');await q.locator('#ds-ledger dialog').waitFor({state:'hidden'});
      }
      assert((await q.innerText('#ds-ledger .ds-stats')).includes('¥21.00'));
      const backup=async page=>{
        await page.click('#ds-backup');
        const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#ds-export')]);
        return fs.readFileSync(await dl.path());
      };
      const rawOld=await backup(q);await prior.close();
      const old=JSON.parse(rawOld);assert.equal(old.version,'0.3');assert.equal(old.parts.ledger.events.length,3);
      if(evidence)fs.writeFileSync(path.join(dir,tag+'-D02-旧账输入.json'),rawOld);
      await p.click('#ds-backup');
      await p.setInputFiles('#ds-load',{name:'旧账.json',mimeType:'application/json',buffer:rawOld});
      await p.fill('#ds-rname','重叠旧账');await p.click('#ds-restore');
      await p.locator('#ds-current').filter({hasText:'重叠旧账'}).waitFor();
      await p.reload();await now();
      await has('.ds-stats','原单累计暂余—','可计0/1单','-¥35.00');
      await has('.lg-rows','待核');await has('.lg-body>.lg-note','回收—','净损失—');
      await click('tab','issues');await has('.lg-rows','疑似重复回收','H1','H2');
      await snap('D02-恢复旧账');
      const frozenBook=(await download('export','D02-旧账月报')).toString('utf8');
      assert(frozenBook.includes('疑似重复回收'));assert(!frozenBook.includes('<v>21</v>'));
      const roundtrip=JSON.parse(await backup(p));assert.deepEqual(roundtrip.parts.ledger,old.parts.ledger);
      await click('tab','events');await click('edit-events','H2');
      await set({status:'已取消',effect:''});await done();
      await p.reload();await now();await has('.ds-stats','-¥4.00');await click('tab','history');
      await has('.lg-rows','H2');const fixed=JSON.parse(await backup(p)).parts.ledger;
      assert.deepEqual(fixed.history[0].row,old.parts.ledger.events[2]);
      assert.equal(fixed.events[2].status,'已取消');
      log('D02 原版 +21 备份恢复并刷新后待核，原单暂余/回收/净损失空，资金 −35。再导出核原账未变。取消重记后重开 −4，修改前原值保留');
      const files='版本记录/0.3/试用期体检/01-证据/Edge-KhArzN/';
      await p.click('[data-module=catalog]');await p.click('[data-cat=import]');
      await p.fill('#ds-catalog [name=paste]',read(files+'B成本库.tsv'));
      await p.click('[data-cat=preview]');await p.click('[data-cat=insert]');await p.click('#ds-confirm .primary');
      await p.waitForSelector('[data-cat=try][data-key=PK]');
      await p.click('[data-module=batch]');await p.fill('[data-paste]',read(files+'B输入.tsv'));
      await p.click('[data-b=paste]');await p.waitForSelector('.b-body tbody tr');
      const rows=await p.locator('.b-body tbody tr').evaluateAll(rs=>rs.map(r=>[...r.cells].map(c=>c.innerText)));
      assert.deepEqual(rows.slice(0,3).map(r=>r[4]),['+1.60','—','-1.00']);
      assert(rows[1][5].includes('待核对'));await snap('B1-再验');
      log('B1 原十行表联查 PK、MX、CK',rows.slice(0,3).map(r=>r.slice(4,6)));
    }
    assert.deepEqual(errors,[]);
    log('无页面脚本异常及外部请求');
  } finally {
    await browser.close();
    fs.unlinkSync(html);
    fs.rmdirSync(temp);
  }
}
(async()=>{
  unit();
  if(args.includes('--browser')) await browserTest();
  log('通过');
})().catch(e=>{log(e.stack);process.exitCode=1;}).finally(()=>{
  if(evidence) fs.writeFileSync(path.join(dir,tag+'.txt'),lines.join('\n')+'\n');
});
