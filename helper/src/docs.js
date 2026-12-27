// Turns the Markdown the AI writes into Word and print-ready HTML. One column, standard headings, no tables: the layout applicant tracking systems read best.
import { crc32 } from 'node:zlib';
const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const runs = (s) => s.replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1').split(/(\*\*.+?\*\*)/).filter(Boolean).map((t) => (/^\*\*.+\*\*$/.test(t) ? { t: t.slice(2, -2), b: true } : { t: t.replace(/(^|\s)\*([^*\s][^*]*)\*/g, '$1$2') }));
// shortcut: headings, bullets, bold and plain lines only, extend when the prompts allow more Markdown than that.
export function blocks(md) {
  const lines = md.split(/\r?\n/);
  return lines.flatMap((raw, i) => {
    const l = raw.trim(); if (!l || /^([-*_])\1{2,}$/.test(l)) return [];
    const h = l.match(/^(#{1,6})\s+(.*)/), li = l.match(/^[-*•]\s+(.*)/);
    if (h) return [{ k: 'h' + Math.min(3, h[1].length), runs: [{ t: h[2].replace(/\*\*/g, '') }] }];
    return [{ k: li ? 'li' : 'p', runs: runs(li ? li[1] : l), tight: !!li || !!lines[i + 1]?.trim() }];
  });
}
function zip(files) { // stored, not compressed: these files are a few KB
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(d);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 12, 10, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22), count = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(count, 8); e.writeUInt16LE(count, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', OX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const style = (id, name, ppr, rpr) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const STYLES = `${X}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120" w:line="259" w:lineRule="auto"/></w:pPr></w:style>`
  + style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:after="40"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="34"/>')
  + style('Heading2', 'heading 2', '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="999999"/></w:pBdr><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="25"/>')
  + style('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="120" w:after="20"/><w:outlineLvl w:val="2"/>', '<w:b/><w:sz w:val="22"/>') + '</w:styles>';
export function toDocx(md) {
  const body = blocks(md).map((b) => `<w:p><w:pPr>${b.k[0] === 'h' ? `<w:pStyle w:val="Heading${b.k[1]}"/>` : (b.k === 'li' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '') + (b.tight ? `<w:spacing w:after="${b.k === 'li' ? 40 : 0}"/>` : '')}</w:pPr>${b.runs.map((r) => `<w:r>${r.b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`).join('')}</w:p>`).join('');
  return zip({
    '[Content_Types].xml': `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${OX}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${OX}styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${OX}numbering+xml"/></Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="r2" Type="${REL}/numbering" Target="numbering.xml"/></Relationships>`,
    'word/styles.xml': STYLES,
    'word/numbering.xml': `${X}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="284" w:hanging="227"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'word/document.xml': `${X}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="964" w:right="1020" w:bottom="964" w:left="1020" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
}
export function toHtml(md, title) {
  const body = blocks(md).map((b) => `<${b.k}${b.tight ? ' class="t"' : ''}>${b.runs.map((r) => (r.b ? `<b>${esc(r.t)}</b>` : esc(r.t))).join('')}</${b.k}>`).join('\n').replace(/(?:<li.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>\n`);
  return `<!doctype html><html lang="en-GB"><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:10.5pt/1.35 Calibri,Arial,sans-serif;margin:0;color:#000}h1{font-size:17pt;margin:0 0 2pt}h2{font-size:12.5pt;margin:10pt 0 4pt;border-bottom:.5pt solid #999}h3{font-size:11pt;margin:6pt 0 1pt}h1,h2,h3{break-after:avoid;line-height:1.2}p{margin:0 0 6pt}p.t{margin:0}ul{margin:0 0 6pt;padding-left:14pt}li{margin:0 0 2pt}</style><body>${body}</body></html>`;
}
