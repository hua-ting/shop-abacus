// 从项目根目录运行 node 本机试用-0.3.1/catalog.test.cjs。独立浏览器上下文，仅使用本机临时预览与虚构数据。
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
function pw() {
  if (process.env.PW_PACKAGE) return require(process.env.PW_PACKAGE);
  try { return require('playwright'); } catch (e) {
    if (e.code!=='MODULE_NOT_FOUND') throw e;
    const marker=path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/selected-framework');
    return require(path.join(fs.readFileSync(marker,'utf8').trim(),'dependencies/node/node_modules/playwright'));
  }
}
const {chromium} = pw();
const exe=process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const evidence=path.resolve(__dirname,'../版本记录/0.3.1/03-证据/成本库');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'catalog-03-'));
const preview=path.join(temp,'catalog-preview.html');
const log=[];
const check=msg=>{log.push(msg);console.log(msg);};
const label=path.basename(exe).split('.')[0];
let catalog;
global.window={DS:{register(k,m){assert.equal(k,'catalog');catalog=m;}}};
require('./catalog.js');
delete global.window;
function verifyAPI(data) {
  assert(catalog.valid(data));
  assert(catalog.valid(catalog.initial()));
  const expected={sku:'00123',name:'螺丝',spec:'10 个',source:'乙厂',cost:'33.00',
    shipping:'0.00',packing:'0.80',updated:'2026-03-12'};
  assert.deepEqual(catalog.lookup(data,'00123'),expected);
  for(const s of ['123',' 00123','货号01','螺丝','k0001',null,123]) assert.equal(catalog.lookup(data,s),null);
  const original=catalog.lookup(data,'00123');
  const copy=structuredClone(data);
  const first=copy.items.find(i=>i.sku==='00123');
  first.versions.at(-1).alt.cost=2999;
  assert.equal(catalog.lookup(copy,'00123').cost,'30.00');
  assert.equal(catalog.lookup(copy,'00123').shipping,'2.60');
  first.versions.at(-1).alt.cost=3000;
  assert.equal(catalog.lookup(copy,'00123').source,'甲厂');
  assert.deepEqual(original,expected);
  first.active=false;
  assert.equal(catalog.lookup(copy,'00123'),null);
  assert(!catalog.products(copy).some(i=>i.sku==='00123'));
  assert.equal(catalog.products(copy).length,catalog.products(data).length-1);
  for(const bad of [
    null,[],{}, {items:[null]}, {items:[first,first]},
    ...['',' 123','A\r','4.567E+18',null].map(sku=>({items:[{...first,sku}]})),
    ...[{updated:'2026-02-29'}, {note:6},{active:'是'}, {main:null},
      ...[null,NaN,-1,0.1,'0',100000000].map(cost=>({main:{...first.versions[0].main,cost}})),
      {main:{...first.versions[0].main,shipping:20,shipIncluded:true}}
    ].map(o=>({items:[{...first,versions:[{...first.versions[0],...o}]}]}))
  ]) assert.equal(catalog.valid(bad),false,JSON.stringify(bad));
  check('接口通过 · 精确匹配、同价取常用、换价同源、停用隔离、快照不变、异常备份拦截');
}
(async()=>{
  fs.mkdirSync(evidence,{recursive:true});
  execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),'--preview',preview]);
  assert(fs.readFileSync(preview,'utf8').includes('window.DSVersion="0.3.1"'));
  const url=pathToFileURL(preview).href;
  const browser=await chromium.launch({executablePath:exe,headless:true,args:['--disable-background-networking','--no-first-run']});
  const errors=[],network=[];
  try {
    check('本地预览 · '+label+' '+browser.version()+' · Node '+process.version);
    for(const file of ['catalog.js','catalog.css','catalog.test.cjs']) {
      check(file+' SHA256 '+createHash('sha256').update(fs.readFileSync(path.join(__dirname,file))).digest('hex'));
    }
    const ctx=await browser.newContext({offline:true,viewport:{width:1366,height:768}});
    ctx.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
    const p=await ctx.newPage();
    p.setDefaultTimeout(3700);
    p.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
    p.on('dialog',d=>d.accept());
    const cat=p.locator('#ds-catalog'), modal=cat.locator('dialog');
    const open=async tab=>{await tab.goto(url);await tab.click('[data-module="catalog"]');await tab.waitForSelector('.cat-list')};
    const btn=(cmd,sku)=>cat.locator('[data-cat="'+cmd+'"]'+(sku?'[data-key="'+sku+'"]':'')).first();
    const click=async(cmd,sku)=>btn(cmd,sku).click();
    const fill=async(k,v)=>modal.locator('[name="'+k+'"]').fill(v);
    const toggle=k=>modal.locator('[name="'+k+'"]').click();
    const includes=async(el,s)=>{const t=await el.innerText();assert(t.includes(s),'缺 '+s+' · '+t.slice(0,300));};
    const error=s=>includes(cat.locator('.cat-error'),s);
    const yes=async()=>p.click('#ds-confirm .primary');
    const list=cat.locator('.cat-list');
    const closed=async()=>modal.waitFor({state:'hidden'});
    const shot=async(name,width,height)=>{
      await p.setViewportSize({width,height});
      await p.mouse.move(1,1);
      await p.screenshot({path:path.join(evidence,label+'-'+name+'.png'),animations:'disabled'});
      assert.deepEqual(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#ds-catalog,dialog[open],dialog[open] .cat-body')]
        .filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[],'整页或对话框横向溢出');
    };
    const download=async action=>{
      const [d]=await Promise.all([p.waitForEvent('download'),action()]);
      return fs.readFileSync(await d.path());
    };
    const importFile=async (name,buffer)=>{
      await click('import');
      await modal.locator('input[type=file]').setInputFiles({name,mimeType:'application/octet-stream',buffer});
      await modal.locator('.cat-preview tbody').waitFor();
    };
    const insert=async()=>{await click('insert');await yes();await closed()};
    const discard=async()=>{await click('close');await yes();await closed()};
    await open(p);
    await includes(list,'添加第一份商品报价');
    await click('new');
    await fill('sku','00123');await fill('name','螺丝');await fill('part','货号01');await fill('spec','10 个');
    await fill('updated','2026-03-12');await fill('source','甲厂');
    await click('save');await error('缺少到仓单价');
    for(const n of ['-1','1.999','1000000']) {await fill('cost',n);await click('save');await error('最多两位小数')}
    await fill('cost','30');await fill('shipping','2.6');await fill('packing','0.1');await fill('note','首版');
    await click('save');await closed();await includes(list,'30.00');
    await click('new');await fill('sku','00123');await fill('cost','5');await click('save');await error('SKU 已存在');
    await p.keyboard.press('Escape');await p.click('#ds-confirm button:first-child');assert(await modal.isVisible());
    await discard();
    check('单条新增与重复校验通过 · 编码可空，空价、负数、精度和上限拦截，取消保留输入');
    await click('edit','00123');await toggle('useAlt');await click('save');await error('备选到仓单价');
    await fill('b_source','乙厂');await fill('b_cost','33');await fill('updated','2026-03-12');
    await toggle('b_shipIncluded');await fill('b_packing','0.80');await fill('note','备选报价含运费');
    await includes(cat.locator('.cat-result'),'33.80');
    await p.setViewportSize({width:1093,height:525});
    await modal.locator('.cat-body').evaluate(el=>el.scrollTop=el.scrollHeight);
    await shot('编辑',1093,525);
    await click('save');await closed();await includes(list,'乙厂');await includes(list,'已含');
    await click('edit','00123');await toggle('b_shipIncluded');
    assert.equal(await modal.locator('[name="b_shipping"]').inputValue(),'');
    await includes(cat.locator('.cat-result'),'运包待补');await discard();
    check('取消已含通过 · 再次编辑并取消包运时金额回到未知，不沿用已含时的零');
    await click('history','00123');await includes(modal,'第 2 版');await includes(modal,'首版');await includes(modal,'备选报价含运费');
    await click('close');
    await click('edit','00123');await fill('source','新厂');await click('save');
    await includes(p.locator('#ds-confirm'),'供应商已更换');await includes(p.locator('#ds-confirm'),'2.60');
    await p.click('#ds-confirm button:first-child');await discard();
    await click('toggle','00123');await yes();
    await btn('try','00123').waitFor({state:'hidden'});
    await cat.locator('[data-filter="inactive"]').click();await includes(list,'已停用');
    await click('toggle','00123');await yes();
    await btn('toggle','00123').waitFor({state:'hidden'});await cat.locator('[data-filter="active"]').click();
    await includes(list,'乙厂');
    check('双报价、空备选、换供应商确认、价格历史、停用与恢复通过 · 33.00 已含运费，另付包装 0.80');
    await click('example');await includes(modal,'可新增 9 条 · 跳过 1 条');await includes(modal,'缺少到仓单价');
    await shot('预览',1366,768);
    await click('issues');assert.equal(await modal.locator('tbody tr').count(),1);await includes(modal,'K0003');await click('issues');
    await insert();await includes(list,'K0008');await includes(list,'21.10');
    await click('example');await includes(modal,'可新增 0 条');assert(await btn('insert').isDisabled());await click('close');
    await p.locator('#ds-message').waitFor({state:'hidden',timeout:5500});
    await shot('成本库',1366,768);
    await shot('短屏',1093,525);
    await shot('窄屏',390,820);
    await click('edit','K0008');await shot('窄屏编辑',390,710);await click('close');
    await p.setViewportSize({width:1366,height:768});
    for(const term of ['螺丝','10 个','货号01','乙厂','00123','甲厂']) {
      await cat.locator('.cat-search').fill(term);await includes(list,'00123');
      assert.equal(await list.locator('tbody tr').count(),1);
    }
    await cat.locator('.cat-search').fill('');
    check('示例与搜索通过 · 10 行示例 9 行可导，缺价不补零，重导不覆盖，桌面与窄屏无整页横向溢出');
    await click('import');
    await fill('paste',['SKU,到仓单价',...Array.from({length:63},(_,i)=>'TEST'+i+',10.01'),'ERR,'].join('\n'));
    await click('preview');await includes(modal,'可新增 63 条 · 跳过 1 条');
    await click('previewNext');await includes(modal,'TEST30');
    await click('issues');await includes(modal,'ERR');assert.equal(await modal.locator('tbody tr').count(),1);
    await fill('paste','SKU,到仓单价,已含到买家运费,另付运费\nZ,2,是,4\nD,4,否,\nD,0,,\nN,0,,\n00123,6,,\n7.123E+17,8,,');
    await click('preview');await includes(modal,'可新增 1 条 · 跳过 5 条');
    for(const issue of ['已含选项冲突','表内 SKU 重复','库内已有','科学计数']) await includes(modal,issue);
    await fill('paste','SKU,进价,到仓单价\nX,1,2');assert(await btn('insert').isDisabled());
    await click('preview');await error('多个列');
    await fill('paste','SKU\t商品名\t到仓单价\t备注\nN\t<img src=x>\t0\t=文本');await click('preview');
    assert.equal(await modal.locator('img').count(),0);
    await insert();await includes(list,'<img src=x>');assert.equal(await cat.locator('img').count(),0);
    await cat.locator('[data-filter="pending"]').click();await includes(list,'待补');await includes(list,'0.00');
    await cat.locator('[data-filter="active"]').click();
    check('粘贴通过 · 重复、运包冲突、科学计数、多重映射、预览失效、文本转义、零与未知运包');
    const dataFile=await download(()=>click('export'));
    const template=await download(()=>click('template'));
    for(const f of [dataFile,template]) assert.equal(f.subarray(0,2).toString(),'PK');
    await p.click('#ds-backup');
    const backup=JSON.parse((await download(()=>p.click('#ds-export'))).toString('utf8'));
    verifyAPI(backup.parts.catalog);
    assert.equal(catalog.lookup(backup.parts.catalog,'N').shipping,'');
    assert.equal(catalog.lookup(backup.parts.catalog,'N').cost,'0.00');
    await open(p);
    await includes(list,'00123');
    await p.click('#ds-store');await p.fill('#ds-name','示例店二');await p.click('#ds-create');
    await p.waitForSelector('.cat-empty');await includes(list,'添加第一份');
    await importFile('商品成本.xlsx',dataFile);await includes(modal,'可新增 11 条 · 跳过 0 条');await insert();
    await includes(list,'00123');await includes(list,'乙厂');
    await importFile('商品成本.csv',Buffer.from('\uFEFFSKU,到仓单价,商品名\n0008,8.99,"演示,含逗号"'));
    await insert();await includes(list,'演示,含逗号');
    await click('edit','0008');await fill('source','测试厂');await click('save');await yes();await closed();
    await includes(list,'测试厂');
    check('文件与持久化通过 · Excel 导出、模板、实际回读、CSV 导入、跨店隔离、浏览器刷新后仍有记录');
    const secondary=await ctx.newPage();await open(secondary);
    await click('edit','0008');await fill('cost','9.23');await click('save');await closed();
    await secondary.click('[data-cat="edit"][data-key="0008"]');
    await secondary.fill('.cat-modal [name="cost"]','15');
    await secondary.click('[data-cat="save"]');
    await secondary.waitForSelector('.cat-error:not(:empty)');
    assert.equal(await secondary.inputValue('.cat-modal [name="cost"]'),'15');
    await secondary.click('.cat-end [data-cat="close"]');
    await secondary.click('#ds-confirm .primary');
    await secondary.waitForSelector('.cat-modal',{state:'hidden'});
    await open(secondary);
    await includes(secondary.locator('.cat-list'),'9.23');
    await secondary.close();
    check('写入冲突通过 · 旧窗口保存失败，草稿 15 保留，原价未被覆盖');
    await click('try','00123');await p.waitForSelector('#ds-single:not([hidden])');
    for(const [id,value] of Object.entries({sku:'00123',cost:'33.00',shipping:'0.00',packing:'0.80',price:'',coupon:''}))
      assert.equal(await p.inputValue('#'+id),value,id);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    check('试算传值通过 · SKU 和运包均来自采用报价，售价与优惠为空，全程无外部请求或页面错误');
    await ctx.close();
    fs.writeFileSync(path.join(evidence,label+'-自测.txt'),log.join('\n')+'\n');
  } finally {
    await browser.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{
  if(fs.existsSync(preview)) fs.unlinkSync(preview);
  fs.rmdirSync(temp);
});
