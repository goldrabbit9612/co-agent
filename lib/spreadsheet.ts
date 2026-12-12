export const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Cell=string|number|boolean|null;
type Sheet={name:string;rows:Cell[][]};
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relPkg='http://schemas.openxmlformats.org/package/2006/relationships';
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const xml=(s:string)=>s.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const invalid=():never=>{throw new Error('엑셀에 저장할 시트 이름, 열, 셀 데이터를 확인해 주세요.');};

function parse(input:unknown):Sheet[] {
 const raw=(input as {sheets?:unknown})?.sheets;
 if(!Array.isArray(raw)||!raw.length||raw.length>10)return invalid();
 const seen=new Set<string>();
 let cells=0,chars=0;
 return raw.map(item=>{
  if(typeof item?.name!=='string'||!item.name.trim()||item.name.length>31||/[\x00-\x1f\\/?*:[\]]/.test(item.name)||item.name.startsWith("'")||item.name.endsWith("'"))return invalid();
  const name=item.name.trim(), key=name.toLowerCase();
  if(seen.has(key)||key==='history'||!Array.isArray(item.rows)||!item.rows.length||item.rows.length>2000)return invalid();
  seen.add(key);
  const columns=item.rows[0]?.length;
  if(!Number.isInteger(columns)||columns<1||columns>64)return invalid();
  const rows=item.rows.map((row:unknown)=>{
   if(!Array.isArray(row)||row.length>columns||(cells+=row.length)>30000)return invalid();
   return row.map(value=>{
    if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
    if(typeof value!=='string'||value.length>12000||(chars+=value.length)>200000)return invalid();
    return value;
   });
  });
  return {name,rows};
 });
}
function column(index:number):string{
 let out='';
 for(let value=index+1;value;value=Math.floor((value-1)/26))out=String.fromCharCode(65+(value-1)%26)+out;
 return out;
}
function worksheet(rows:Cell[][]){
 const widths=rows[0].map((_,i)=>Math.min(64,Math.max(14,...rows.slice(0,100).map(row=>String(row[i]??'').split('\n')[0].slice(0,64).length+3))));
 const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
  if(value===null)return '';
  const address=column(j)+(i+1), style=i===0?' s="1"':' s="2"';
  if(typeof value==='number')return `<c r="${address}"${style}><v>${value}</v></c>`;
  if(typeof value==='boolean')return `<c r="${address}"${style} t="b"><v>${+value}</v></c>`;
  // Inline string cells remain literal even when they begin with a formula marker.
  return `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
 }).join('')+'</row>').join('');
 return `${decl}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData>${rows.length>1?`<autoFilter ref="A1:${column(widths.length-1)}${rows.length}"/>`:''}</worksheet>`;
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c;});
function zip(entries:[string,string][]):Uint8Array<ArrayBuffer>{
 const parts:Uint8Array[]=[];const directory:Uint8Array[]=[];let offset=0,dirLength=0;
 const encode=new TextEncoder();
 for(const [path,content] of entries){
  const name=encode.encode(path),data=encode.encode(content);
  let sum=0xffffffff;for(const b of data)sum=(sum>>>8)^crcTable[(sum^b)&255];
  sum=(sum^0xffffffff)>>>0;
  const local=new Uint8Array(30+name.length), header=new DataView(local.buffer);
  header.setUint32(0,0x04034b50,true);header.setUint16(4,20,true);header.setUint16(12,33,true);header.setUint32(14,sum,true);header.setUint32(18,data.length,true);header.setUint32(22,data.length,true);header.setUint16(26,name.length,true);local.set(name,30);
  const central=new Uint8Array(46+name.length), record=new DataView(central.buffer);
  record.setUint32(0,0x02014b50,true);record.setUint16(4,20,true);record.setUint16(6,20,true);record.setUint16(14,33,true);record.setUint32(16,sum,true);record.setUint32(20,data.length,true);record.setUint32(24,data.length,true);record.setUint16(28,name.length,true);record.setUint32(42,offset,true);central.set(name,46);
  parts.push(local,data);directory.push(central);offset+=local.length+data.length;dirLength+=central.length;
 }
 const end=new Uint8Array(22),tail=new DataView(end.buffer);
 tail.setUint32(0,0x06054b50,true);tail.setUint16(8,entries.length,true);tail.setUint16(10,entries.length,true);tail.setUint32(12,dirLength,true);tail.setUint32(16,offset,true);
 const output=new Uint8Array(offset+dirLength+end.length);let pos=0;
 for(const bytes of [...parts,...directory,end]){output.set(bytes,pos);pos+=bytes.length;}
 return output;
}
const styles=`${decl}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2456A6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
export function writeXlsx(input:unknown){
 const sheets=parse(input);
 const paths=sheets.map((_,i)=>`worksheets/sheet${i+1}.xml`);
 return zip([
  ['[Content_Types].xml',`${decl}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${paths.map(p=>`<Override PartName="/xl/${p}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
  ['_rels/.rels',`${decl}<Relationships xmlns="${relPkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml',`${decl}<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels',`${decl}<Relationships xmlns="${relPkg}">${[...paths,'styles.xml'].map((p,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${p==='styles.xml'?'styles':'worksheet'}" Target="${p}"/>`).join('')}</Relationships>`],
  ['xl/styles.xml',styles],
  ...paths.map((path,i):[string,string]=>['xl/'+path,worksheet(sheets[i].rows)]),
 ]);
}
function tableCells(line:string){
 return line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(cell=>cell.trim().replace(/\\\|/g,'|').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'$1 ($2)').replace(/\*\*|\x60/g,'').slice(0,4000));
}
export function researchWorkbook(text:string,sources:{title:string;url:string}[]){
 const lines=text.split(/\r?\n/);
 const sheets:Sheet[]=[];
 let fenced=false;
 for(let i=0;i<lines.length-2&&sheets.length<6;i++){
  if(/^\s*(?:```|~~~)/.test(lines[i])){fenced=!fenced;continue;}
  if(fenced||!lines[i].includes('|')||!/^\s*\|?\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+\s*\|?\s*$/.test(lines[i+1]))continue;
  const headings=tableCells(lines[i]);
  if(headings.length<2||headings.length>32)continue;
  const rows=[headings];
  for(let j=i+2;j<lines.length&&lines[j].includes('|')&&rows.length<=300;j++){
   const row=tableCells(lines[j]);if(row.length!==headings.length)break;
   rows.push(row);i=j;
  }
  if(rows.length>1)sheets.push({name:sheets.length?'검색 결과 '+(sheets.length+1):'검색 결과',rows});
 }
 return {sheets:[...sheets,{name:'조사 요약',rows:[['확인 내용'],...text.split(/\n+/).filter(Boolean).map(line=>[line.slice(0,4000)])]},
  {name:'출처',rows:[['출처 제목','원문 URL'],...sources.map(s=>[s.title,s.url])]}]};
}
