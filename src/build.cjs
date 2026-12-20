// 只打包本机源文件和公开的虚构样例，不读浏览器内的任何数据。
'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const arg = process.argv.slice(2),
  preview = arg.indexOf('--preview'),
  v2 = arg.includes('--v02');
const version = v2 ? '0.2' : '0.3.1';
if (v2 && preview < 0) throw Error('历史模式仅用于临时预览，请指定 --preview 目标');
const target =
  preview >= 0
    ? path.resolve(arg[preview + 1])
    : path.resolve(__dirname, '../版本记录/0.3.1/店铺算盘-本机试用.html');
if (!target.toLowerCase().endsWith('.html')) throw Error('预览文件应为 HTML');
const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8').replace(/^\uFEFF/, '');
const exists = (p) => fs.existsSync(path.join(__dirname, p));
const list = (v2 ? ['ledger'] : ['ledger', 'catalog', 'batch']).filter((m) => {
  if (exists(m + '.js')) {
    if (preview >= 0) {
      try {
        new (require('node:vm').Script)(read(m + '.js'));
      } catch {
        console.warn('暂时跳过未完成模块 ' + m);
        return false;
      }
    }
    return true;
  }
  if (preview < 0) throw Error('尚未完成 ' + m);
  return false;
});
let html = read('page.html').replaceAll('__VERSION__', version);
const code = (p) => {
  const s = read(p);
  assert(!/<\/script/i.test(s), p);
  return s;
};
const samples = {};
for (const [k, p] of Object.entries({
  ten: '1-活动前/十行试算',
  hundred: '1-活动前/百行试算',
  orders: '2-活动后/订单',
  refunds: '2-活动后/售后流水',
})) {
  if (!v2 || ['orders', 'refunds'].includes(k)) samples[k] = read('../开发前准备/02-模拟店铺/' + p + '.csv');
}
const styles = ['style.css', 'workspace.css', ...list.map((m) => m + '.css')]
  .filter(exists)
  .map(read)
  .join('\n');
const head =
  'window.DSVersion=' +
  JSON.stringify(version) +
  ';window.DSSamples=' +
  JSON.stringify(samples).replaceAll('<', '\\u003c') +
  ';\n';
for (const [key, value] of Object.entries({
  CSS: styles,
  ICONS: code('icons.js'),
  ENGINE: code('engine.js'),
  APP: code('app.js'),
  FILES: code('files.js'),
  WORKSPACE: head + code('workspace.js'),
})) {
  const token = '/*' + key + '*/';
  assert(html.includes(token), token);
  html = html.replace(token, () => value);
}
html = html.replace('<!--MODULES-->', () =>
  list.map((m) => '<script>\n' + code(m + '.js') + '\n</script>').join('\n'),
);
fs.mkdirSync(path.dirname(target),{recursive:true});
fs.writeFileSync(target, html, 'utf8');
console.log(target, list.join('+'), require('node:crypto').createHash('sha256').update(html).digest('hex'));
