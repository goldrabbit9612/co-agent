import { inflateRawSync } from 'node:zlib';

const MAX_UNCOMPRESSED = 8 * 1024 * 1024;
const MAX_ENTRIES = 200;
const MAX_TEXT = 30000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const invalid = (message = '지원하지 않거나 손상된 Office 문서입니다. PDF 또는 CSV로 변환해 주세요.'): never => { throw new Error(message); };
type Entry = { name: string; method: number; compressed: number; size: number; offset: number };

// OOXML is a ZIP container. Read only its bounded central directory and XML entries;
// never write extracted paths, follow links, resolve entities, or execute formulas.
function archive(bytes: Uint8Array) {
  if (bytes.byteLength < 22) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p: number) => view.getUint16(p, true);
  const u32 = (p: number) => view.getUint32(p, true);
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) { end = p; break; }
  }
  if (end < 0 || u16(end + 4) || u16(end + 6)) invalid();
  const count = u16(end + 10), directorySize = u32(end + 12), directoryOffset = u32(end + 16);
  if (count > MAX_ENTRIES || count === 0xffff) invalid('Office 문서 내부 파일은 200개 이하만 지원합니다. PDF 또는 CSV로 변환해 주세요.');
  if (u16(end + 8) !== count || directoryOffset + directorySize > end || directorySize === 0xffffffff) invalid();
  const entries = new Map<string, Entry>();
  let pos = directoryOffset, total = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) invalid();
    const flags = u16(pos + 8), method = u16(pos + 10), compressed = u32(pos + 20), size = u32(pos + 24);
    const nameLength = u16(pos + 28), extraLength = u16(pos + 30), commentLength = u16(pos + 32), offset = u32(pos + 42);
    const next = pos + 46 + nameLength + extraLength + commentLength;
    if (next > directoryOffset + directorySize || flags & 1 || (method !== 0 && method !== 8)) invalid('암호화되었거나 지원하지 않는 압축 형식입니다. 암호 없는 PDF 또는 CSV로 변환해 주세요.');
    let name: string;
    try { name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength)); } catch { invalid(); }
    if (!name! || name!.startsWith('/') || name!.includes('\\') || name!.split('/').includes('..') || entries.has(name!)) invalid();
    total += size;
    if (size > MAX_UNCOMPRESSED || total > MAX_UNCOMPRESSED) invalid('Office 문서의 압축 해제 크기는 8 MB 이하만 지원합니다.');
    if (offset + 30 > directoryOffset || compressed > bytes.length) invalid();
    entries.set(name!, { name: name!, method, compressed, size, offset });
    pos = next;
  }
  if (pos !== directoryOffset + directorySize) invalid();
  return {
    names: [...entries.keys()],
    read(name: string) {
      const entry = entries.get(name);
      if (!entry) return '';
      const p = entry.offset;
      if (u32(p) !== 0x04034b50 || u16(p + 6) & 1 || u16(p + 8) !== entry.method) invalid();
      const nameLength = u16(p + 26), extraLength = u16(p + 28), start = p + 30 + nameLength + extraLength;
      if (start + entry.compressed > directoryOffset) invalid();
      let localName: string;
      try { localName = decoder.decode(bytes.subarray(p + 30, p + 30 + nameLength)); } catch { invalid(); }
      if (localName! !== name) invalid();
      const compressed = bytes.subarray(start, start + entry.compressed);
      let result: Uint8Array;
      try { result = entry.method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.max(1, Math.min(entry.size, MAX_UNCOMPRESSED)) }); } catch { invalid('문서를 안전하게 압축 해제할 수 없습니다. 다른 형식으로 저장해 주세요.'); }
      if (result!.length !== entry.size) invalid();
      let xml: string;
      try { xml = decoder.decode(result!); } catch { invalid(); }
      if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml!)) invalid('외부 엔터티 선언이 있는 문서는 처리할 수 없습니다.');
      return xml!;
    },
  };
}
function entities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, token: string) => {
    const common: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (common[token]) return common[token];
    const code = token.toLowerCase().startsWith('#x') ? parseInt(token.slice(2), 16) : Number(token.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
  });
}
function texts(xml: string) { return [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t\s*>/g)].map(m => entities(m[1].replace(/<[^>]*>/g, ''))).join(''); }
function attr(tag: string, key: string) { const match = new RegExp(`(?:^|\\s)${key}\\s*=\\s*["']([^"']*)["']`).exec(tag); return match ? entities(match[1]) : ''; }
function column(reference: string) { let n = 0; for (const char of reference.match(/^[A-Z]+/)?.[0] || 'A') n = n * 26 + char.charCodeAt(0) - 64; return n - 1; }

export function extractOfficeText(bytes: Uint8Array, filename: string): string {
  const zip = archive(bytes);
  if (/\.docx$/i.test(filename)) {
    const xml = zip.read('word/document.xml');
    if (!xml) invalid('Word 본문을 찾을 수 없습니다. DOCX 또는 PDF로 다시 저장해 주세요.');
    const paragraphs = [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)].map(p => texts(p[1].replace(/<w:tab\s*\/>/g, '<w:t>\t</w:t>').replace(/<w:br(?:\s[^>]*)?\/>/g, '<w:t>\n</w:t>')));
    const full = paragraphs.join('\n');
    if (!full.trim()) invalid('문서에서 읽을 수 있는 텍스트를 찾지 못했습니다. 이미지 문서는 PDF로 올려 주세요.');
    return '[DOCX 본문 텍스트; 이미지·도형·머리말은 제외]\n' + full.slice(0, MAX_TEXT) + (full.length > MAX_TEXT ? '\n[문서가 길어 처음 30,000자만 포함합니다.]' : '');
  }
  if (!/\.xlsx$/i.test(filename)) invalid();
  const shared = [...zip.read('xl/sharedStrings.xml').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const workbook = zip.read('xl/workbook.xml');
  const relationships = zip.read('xl/_rels/workbook.xml.rels');
  const rels = new Map<string, string>();
  for (const m of relationships.matchAll(/<Relationship\s([^>]+)\/?\s*>/g)) {
    if (attr(m[1], 'TargetMode') === 'External') continue;
    const target = attr(m[1], 'Target');
    if (target && !target.includes('..')) rels.set(attr(m[1], 'Id'), target.startsWith('/xl/') ? target.slice(1) : `xl/${target.replace(/^\//, '')}`);
  }
  const titles = new Map<string, string>();
  for (const m of workbook.matchAll(/<sheet\s([^>]+)\/?\s*>/g)) { const path = rels.get(attr(m[1], 'r:id')); if (path) titles.set(path, attr(m[1], 'name')); }
  const sheets = zip.names.filter(name => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort();
  if (!sheets.length) invalid('워크시트를 찾을 수 없습니다. XLSX 또는 CSV로 다시 저장해 주세요.');
  let output = '[XLSX 셀 값; 수식은 저장된 계산 결과를 사용하며 직접 계산하지 않습니다. 날짜 서식·차트·이미지는 제외합니다.]\n';
  let truncated = false;
  for (const name of sheets) {
    const xml = zip.read(name);
    output += `\n[시트: ${titles.get(name) || name.split('/').pop()}]\n`;
    let rowCount = 0;
    for (const row of xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
      if (++rowCount > 1000 || output.length >= MAX_TEXT) { truncated = true; break; }
      const cells: string[] = [];
      for (const cell of row[1].matchAll(/<c(?:\s([^>]*))?>([\s\S]*?)<\/c>/g)) {
        const attributes = cell[1] || '', body = cell[2], type = attr(attributes, 't');
        const index = attr(attributes, 'r') ? column(attr(attributes, 'r')) : cells.length;
        if (index > 255) { truncated = true; continue; }
        let value = entities(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] || '');
        if (type === 's') value = shared[Number(value)] ?? '[문자열 참조 오류]';
        else if (type === 'inlineStr') value = texts(body);
        else if (type === 'b') value = value === '1' ? 'TRUE' : 'FALSE';
        if (!value && /<f(?:\s[^>]*)?>/.test(body)) value = '[수식 계산 결과 없음]';
        cells[index] = value.replace(/[\t\r\n]/g, ' ');
      }
      output += cells.join('\t') + '\n';
    }
    if (output.length >= MAX_TEXT) { truncated = true; break; }
  }
  return output.slice(0, MAX_TEXT) + (truncated ? '\n[크기 제한: 처음 30,000자·시트당 1,000행·256열 범위입니다.]' : '');
}
