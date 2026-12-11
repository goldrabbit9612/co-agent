import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
// @ts-ignore -- tests run directly with Node TypeScript transformation.
import { extractOfficeText } from '../lib/documents.ts';

type Entry = { name: string; content: string; declaredSize?: number };

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

/** Real ZIP fixture: local records, deflate payloads, central directory and EOCD. */
function zip(entries: Entry[]) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const source = Buffer.from(entry.content);
    const compressed = deflateRawSync(source);
    const checksum = crc32(source);
    const declaredSize = entry.declaredSize ?? source.length;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(declaredSize, 22);
    header.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([header, name, compressed]);
    locals.push(local);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(declaredSize, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([directory, name]));
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const contentTypes = { name: '[Content_Types].xml', content: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' };

test('DOCX paragraphs and Unicode text are extracted from compressed OOXML', () => {
  const bytes = zip([contentTypes, { name: 'word/document.xml', content: '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>한평생 업무 보고</w:t></w:r></w:p><w:p><w:r><w:t>매출 &amp; 등록</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">다음 주 일정</w:t></w:r></w:p></w:body></w:document>' }]);
  const result = extractOfficeText(bytes, 'report.docx');
  assert.ok(result.includes('한평생 업무 보고'));
  assert.ok(result.includes('매출 & 등록'));
  assert.ok(result.includes('다음 주 일정'));
});

test('XLSX supports shared strings, inline strings, numeric cells and cached formula values', () => {
  const bytes = zip([
    contentTypes,
    { name: 'xl/workbook.xml', content: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="주간 실적" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/sharedStrings.xml', content: '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2"><si><t>고객</t></si><si><r><t>등록</t></r><r><t> 현황</t></r></si></sst>' },
    { name: 'xl/worksheets/sheet1.xml', content: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>메모</t></is></c></row><row r="2"><c r="A2"><v>37</v></c><c r="B2"><f>SUM(A2,5)</f><v>42</v></c></row></sheetData></worksheet>' },
  ]);
  const result = extractOfficeText(bytes, 'weekly.xlsx');
  for (const expected of ['고객', '등록', '현황', '메모', '37', '42']) assert.ok(result.includes(expected), `Expected extracted value ${expected}`);
});

test('OOXML extraction rejects declared decompressed sizes over 8 MiB', () => {
  const bytes = zip([{ name: 'word/document.xml', content: '<w:document/>', declaredSize: 8 * 1024 * 1024 + 1 }]);
  assert.throws(() => extractOfficeText(bytes, 'bomb.docx'));
});

test('OOXML extraction rejects more than 200 ZIP entries', () => {
  const entries = Array.from({ length: 201 }, (_, i) => ({ name: i === 0 ? 'word/document.xml' : `extra/${i}.xml`, content: '<empty/>' }));
  assert.throws(() => extractOfficeText(zip(entries), 'many.docx'));
});

test('OOXML extraction rejects XML DOCTYPE declarations rather than resolving entities', () => {
  const bytes = zip([{ name: 'word/document.xml', content: '<?xml version="1.0"?><!DOCTYPE w:document [<!ENTITY private SYSTEM "file:///etc/passwd">]><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>&private;</w:t></w:r></w:p></w:body></w:document>' }]);
  assert.throws(() => extractOfficeText(bytes, 'unsafe.docx'));
});
