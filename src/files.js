// Offline table interchange. No formulas are executed. XLSX input reads the first worksheet only.
(() => {
  'use strict';
  const utf8 = new TextEncoder();
  const decode = (b) => new TextDecoder('utf-8', { fatal: true }).decode(b);
  const bad = (message) => {
    throw new Error(message);
  };
  const limit = 20000;
  const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  function parse(text) {
    const src = String(text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
    if (src.length > 25000000) bad('表格过大，请拆分导入');
    const sep = src.trimStart().split('\n', 1)[0].includes('\t') ? '\t' : ',';
    const rows = [];
    const ownCSV = sep === ',' && String(text).startsWith('\uFEFF"');
    let row = [],
      v = '',
      quoted = false,
      closed = false;
    for (let i = 0; i <= src.length; i++) {
      let c = i === src.length ? '\n' : src[i];
      if (quoted) {
        if (c === '"') {
          if (src[i + 1] === '"') {
            v += '"';
            i++;
          } else {
            quoted = false;
            closed = true;
          }
        } else v += c;
      } else if (c === sep || c === '\n') {
        let s = v.trim();
        if (ownCSV && /^'(?=['=+\-@＝＋－＠]|0\d+$|\d{15,}$)/u.test(s)) s = s.slice(1);
        row.push(s);
        v = '';
        closed = false;
        if (row.length > 256) bad('列数过多，请保留必要列');
        if (c === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (rows.length > limit + 1) bad('每次最多导入 20,000 行，请分批处理');
        }
      } else if (!v && !closed && c === '"') quoted = true;
      else if (closed) {
        if (c !== ' ') bad('第 ' + (rows.length + 1) + ' 行引号后存在多余字符');
      } else v += c;
    }
    if (quoted) bad('有未闭合的双引号，请检查粘贴内容');
    if (!rows.length) bad('请先提供带表头的数据');
    const keys = rows.shift();
    if (
      keys.some((k) => !k || ['__proto__', 'constructor', 'prototype'].includes(k)) ||
      new Set(keys).size !== keys.length
    )
      bad('列名不能为空或重复，请检查表头');
    if (!rows.length) bad('只有表头，请补充数据行');
    return rows.map((r, i) => {
      if (r.length !== keys.length)
        bad('第 ' + (i + 2) + ' 行有 ' + r.length + ' 列，表头有 ' + keys.length + ' 列，请保留空单元格');
      return Object.fromEntries(keys.map((k, j) => [k, r[j]]));
    });
  }
  const quoted = (s) => '"' + String(s).replaceAll('"', '""') + '"';
  const csvCell = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    const s = clean(v);
    return quoted(
      /^[\s\uFEFF]*['=+\-@＝＋－＠]/u.test(s) || /^\s*(?:0\d+|\d{15,})\s*$/.test(s) ? "'" + s : s,
    );
  };
  function file(name, data, mime = 'application/octet-stream') {
    const a = document.createElement('a');
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
    a.download = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-');
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 45000);
  }
  const crcTable = Array.from({ length: 256 }, (_, v) => {
    for (let i = 0; i < 8; i++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
    return v >>> 0;
  });
  const crc = (bytes) => {
    let v = -1;
    for (const b of bytes) v = crcTable[(v ^ b) & 255] ^ (v >>> 8);
    return (v ^ -1) >>> 0;
  };
  // ZIP stored entries. UTF-8 paths, CRC32, no binary executables/macros.
  function zip(entries) {
    const local = [],
      directory = [];
    let offset = 0,
      size = 0;
    const header = (len, fields) => {
      const a = new Uint8Array(len),
        v = new DataView(a.buffer);
      for (const [at, num, long] of fields) long ? v.setUint32(at, num, true) : v.setUint16(at, num, true);
      return a;
    };
    for (const [path, content] of Object.entries(entries)) {
      const name = utf8.encode(path),
        bytes = utf8.encode(content),
        len = bytes.length;
      const h = header(30, [
        [0, 0x04034b50, 1],
        [4, 20],
        [6, 2048],
        [12, 33],
        [14, crc(bytes), 1],
        [18, len, 1],
        [22, len, 1],
        [26, name.length],
      ]);
      const cent = header(46, [
        [0, 0x02014b50, 1],
        [4, 20],
        [42, offset, 1],
      ]);
      cent.set(h.slice(4), 6);
      local.push(h, name, bytes);
      directory.push(cent, name);
      offset += 30 + name.length + len;
      size += 46 + name.length;
    }
    const n = directory.length / 2;
    const end = header(22, [
      [0, 0x06054b50, 1],
      [8, n],
      [10, n],
      [12, size, 1],
      [16, offset, 1],
    ]);
    return new Blob([...local, ...directory, end], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const relations = (links) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    links
      .map(
        ([t, p], i) =>
          '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + t + '" Target="' + p + '"/>',
      )
      .join('') +
    '</Relationships>';
  const xml = (v) =>
    clean(v)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll('\r', '&#13;');
  function column(n) {
    let result = '';
    for (n++; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(((n - 1) % 26) + 65) + result;
    return result;
  }
  function book(name, sheets) {
    const parts = {},
      links = [],
      names = [],
      overrides = [],
      unique = new Set();
    for (const [raw, rows] of Object.entries(sheets)) {
      const i = links.length + 1,
        p = 'worksheets/sheet' + i + '.xml';
      let label =
        raw
          .replace(/[\\/?*:[\]']/g, ' ')
          .trim()
          .slice(0, 31) || '数据' + i;
      if (unique.has(label.toLowerCase())) bad('工作表名重复');
      unique.add(label.toLowerCase());
      links.push(['worksheet', p]);
      names.push('<sheet name="' + xml(label) + '" sheetId="' + i + '" r:id="rId' + i + '"/>');
      overrides.push('<Override PartName="/xl/' + p + '" ContentType="' + types + 'worksheet+xml"/>');
      const width = Math.max(1, ...rows.slice(0, 1000).map((r) => r.length));
      const cols = Array.from({ length: width }, (_, j) => {
        const max = Math.max(
          ...rows.slice(0, 120).map((r) => String(r[j] ?? '').replace(/[^\x00-\xff]/g, 'xx').length),
        );
        return (
          '<col min="' +
          (j + 1) +
          '" max="' +
          (j + 1) +
          '" width="' +
          Math.min(48, Math.max(13, max + 4)) +
          '" customWidth="1"/>'
        );
      }).join('');
      const body = rows
        .map(
          (r, y) =>
            '<row r="' +
            (y + 1) +
            '" ht="' +
            (y ? 21 : 26) +
            '" customHeight="1">' +
            r
              .map((val, j) => {
                const ref = column(j) + (y + 1);
                if (typeof val === 'number' && Number.isFinite(val) && Math.abs(val) < 1e15)
                  return '<c r="' + ref + '" s="' + (y ? 0 : 1) + '"><v>' + val + '</v></c>';
                if (String(val ?? '').length > 32767) bad('单元格内容超过 Excel 上限，请缩短后导出');
                return (
                  '<c r="' +
                  ref +
                  '" s="' +
                  (y ? 0 : 1) +
                  '" t="inlineStr"><is><t xml:space="preserve">' +
                  xml(val) +
                  '</t></is></c>'
                );
              })
              .join('') +
            '</row>',
        )
        .join('');
      parts['xl/' + p] =
        '<worksheet xmlns="' +
        ns +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        cols +
        '</cols><sheetData>' +
        body +
        '</sheetData>' +
        (rows.length > 1 ? '<autoFilter ref="A1:' + column(width - 1) + rows.length + '"/>' : '') +
        '</worksheet>';
    }
    if (!links.length) bad('没有可导出的数据');
    parts['xl/workbook.xml'] =
      '<workbook xmlns="' + ns + '" xmlns:r="' + rel + '"><sheets>' + names.join('') + '</sheets></workbook>';
    parts['xl/styles.xml'] =
      '<styleSheet xmlns="' +
      ns +
      '"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF304EC6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    parts['xl/_rels/workbook.xml.rels'] = relations([...links, ['styles', 'styles.xml']]);
    parts['_rels/.rels'] = relations([['officeDocument', 'xl/workbook.xml']]);
    parts['[Content_Types].xml'] =
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' +
      types +
      'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="' +
      types +
      'styles+xml"/>' +
      overrides.join('') +
      '</Types>';
    file(name, zip(parts));
  }
  function download(name, rows) {
    if (/\.xlsx$/i.test(name)) return book(name, { 数据: rows });
    file(name, '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  }
  // Read only the workbook metadata, first worksheet, styles and shared strings.
  async function xlsx(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u = (i) => view.getUint16(i, true),
      l = (i) => view.getUint32(i, true);
    const fail = () => bad('工作簿无法读取，请将首个工作表另存为不含公式的 XLSX 或 UTF-8 CSV');
    let end = bytes.length - 22;
    while (end >= 0 && end >= bytes.length - 65558 && l(end) !== 0x06054b50) end--;
    if (end < 0 || end < bytes.length - 65558 || u(end + 10) > 4000) fail();
    const entries = new Map();
    let start = l(end + 16),
      count = 0;
    for (let i = 0; i < u(end + 10); i++) {
      if (l(start) !== 0x02014b50) fail();
      const path = decode(bytes.subarray(start + 46, start + 46 + u(start + 28)));
      if (entries.has(path)) fail();
      entries.set(path, start);
      start += 46 + u(start + 28) + u(start + 30) + u(start + 32);
    }
    const tags = (root, tag) => Array.from(root?.getElementsByTagNameNS('*', tag) || []);
    async function part(path) {
      if (!entries.has(path)) return null;
      const i = entries.get(path),
        at = l(i + 42);
      if (u(i + 8) & 1 || l(at) !== 0x04034b50 || l(i + 24) > 32000000 || (count += l(i + 24)) > 48000000)
        fail();
      const pos = at + 30 + u(at + 26) + u(at + 28);
      let raw = bytes.subarray(pos, pos + l(i + 20));
      if (u(i + 10) === 8) {
        const reader = new Blob([raw])
          .stream()
          .pipeThrough(new DecompressionStream('deflate-raw'))
          .getReader();
        raw = new Uint8Array(l(i + 24));
        let n = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (n + value.length > raw.length) {
            await reader.cancel();
            fail();
          }
          raw.set(value, n);
          n += value.length;
        }
        if (n !== raw.length) fail();
      } else if (u(i + 10) !== 0) fail();
      if (raw.length !== l(i + 24) || crc(raw) !== l(i + 16)) fail();
      const s = decode(raw);
      if (/<!DOCTYPE|<!ENTITY/i.test(s)) fail();
      const doc = new DOMParser().parseFromString(s, 'application/xml');
      if (tags(doc, 'parsererror').length) fail();
      return doc;
    }
    const wb = await part('xl/workbook.xml');
    const sheet = tags(wb, 'sheet')[0];
    if (!sheet) fail();
    const id = sheet.getAttributeNS(rel, 'id') || sheet.getAttribute('r:id');
    const link = tags(await part('xl/_rels/workbook.xml.rels'), 'Relationship').find(
      (el) => el.getAttribute('Id') === id,
    );
    const target = link?.getAttribute('Target');
    if (
      !target ||
      target.includes('..') ||
      (link.hasAttribute('TargetMode') && link.getAttribute('TargetMode') !== 'Internal')
    )
      fail();
    const doc = await part(target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''));
    if (!doc) fail();
    if (tags(doc, 'f').length) bad('检测到公式，请先复制并粘贴为值再导入，避免使用过期结果');
    const rich = (node) =>
      tags(node, 't')
        .map((t) => t.textContent)
        .join('');
    const strings = tags(await part('xl/sharedStrings.xml'), 'si').map(rich);
    const style = await part('xl/styles.xml');
    const types = new Map(
      tags(style, 'numFmt').map((t) => [+t.getAttribute('numFmtId'), t.getAttribute('formatCode')]),
    );
    const formats = tags(tags(style, 'cellXfs')[0], 'xf').map((el) => +el.getAttribute('numFmtId'));
    const epoch = /^(1|true)$/.test(tags(wb, 'workbookPr')[0]?.getAttribute('date1904'))
      ? Date.UTC(1904, 0, 1)
      : Date.UTC(1899, 11, 30);
    let header,
      rows = [];
    for (const row of tags(doc, 'row')) {
      const cells = [];
      for (const cell of tags(row, 'c')) {
        const ref = cell.getAttribute('r') || '',
          letters = ref.match(/^[A-Z]+/)?.[0];
        const j = letters
          ? [...letters].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1
          : cells.length;
        const t = cell.getAttribute('t'),
          format = formats[+cell.getAttribute('s')];
        let v = tags(cell, 'v')[0]?.textContent || '';
        if (t === 's') v = strings[Number(v)] ?? '';
        if (t === 'inlineStr') v = rich(cell);
        if (t === 'e') bad('单元格 ' + ref + ' 包含错误值');
        if ((!t || t === 'n') && v) {
          const pattern = types.get(format) || '';
          if (
            [14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58].includes(
              format,
            ) ||
            /[yd年日]/i.test(pattern.replace(/"[^"]*"/g, ''))
          ) {
            v = new Date(epoch + Math.floor(Number(v)) * 86400000).toISOString().slice(0, 10);
          } else if (/[eE]/.test(v) || /^\d{16}/.test(v))
            bad('单元格 ' + ref + ' 可能是失真的长编号，请在原表中使用文本格式');
          else if (/^0{2,}$/.test(pattern) && /^\d+$/.test(v)) v = v.padStart(pattern.length, '0');
        }
        if (!v) continue;
        if (j >= 256) bad('列数过多，请保留必要列');
        cells[j] = v;
      }
      if (!cells.length) continue;
      if (!header) header = cells.length;
      if (cells.length > header) bad('数据超出表头列数，请检查第一张工作表');
      rows.push(Array.from({ length: header }, (_, j) => quoted(cells[j] ?? '')).join('\t'));
      if (rows.length > limit + 1) bad('工作表过长，请分批处理');
    }
    return rows.join('\n');
  }
  async function read(input) {
    if (!input || input.size > 25000000) bad('请选择 25 MB 以内的文件');
    const bytes = new Uint8Array(await input.arrayBuffer());
    if (/\.xlsx$/i.test(input.name) || (bytes[0] === 80 && bytes[1] === 75)) {
      try {
        return await xlsx(bytes);
      } catch (e) {
        if (e instanceof RangeError || e instanceof TypeError) bad('无法解析工作簿，请检查文件或另存为 CSV');
        throw e;
      }
    }
    if (/\.xls[mba]?$/i.test(input.name) || bytes.includes(0))
      bad('请选择 XLSX 或 UTF-8 编码的 CSV、TSV 文件');
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      bad('文本编码无法识别，请另存为 UTF-8 CSV');
    }
  }
  window.DSFiles = Object.freeze({ file, book, parse, download, read });
})();
