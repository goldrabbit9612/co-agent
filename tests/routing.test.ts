import test from 'node:test';
import assert from 'node:assert/strict';
import {selectRoute,classifyTask,rankModel,manualRoute,executionBudget,type Catalog} from '../lib/routing.ts';
const catalogs:Catalog[]=[
{id:'openai',models:[{id:'gpt-6.2-astra'},{id:'gpt-6.2-sol'},{id:'gpt-6-luna'},{id:'gpt-5.2-pro'},{id:'gpt-image-2.6'}]},
{id:'anthropic',models:[{id:'claude-opus-5-5'},{id:'claude-sonnet-5-5'},{id:'claude-fable-5-2'},{id:'claude-haiku-5-5'}]},
{id:'google',models:[{id:'gemini-4-carbon'},{id:'gemini-4-neon'},{id:'gemini-3.6-flash'},{id:'gemini-4-carbon-preview'}]},
];
test('balanced task routing uses capable providers without premium defaults',()=>{
 assert.equal(selectRoute(catalogs,'한평생오피스라는 우리 업무프로그램 연결하려고해')?.provider,'anthropic');
 assert.equal(selectRoute(catalogs,'이번 달 매출과 전환율 데이터를 분석해 줘')?.provider,'openai');
 assert.equal(selectRoute(catalogs,'광고 문구를 작성해 줘')?.provider,'anthropic');
 assert.equal(selectRoute(catalogs,'사진을 설명해 줘','',[{type:'image/png'}])?.provider,'google');
});
test('short followups retain task but explicit new tasks override it',()=>{
 assert.equal(classifyTask('더 짧게 해 줘','광고 문구 작성'),'writing');
 assert.equal(classifyTask('그걸 수정해 줘','Python API 연동 개발'),'coding');
 assert.equal(classifyTask('매출을 분석해 줘','광고 문구 작성'),'analysis');
 assert.equal(classifyTask('안녕하세요','매출 분석'),'general');
});
test('unavailable, preview, special purpose, and unknown models are never invented or selected',()=>{
 assert.equal(selectRoute([],'안녕'),null);
 assert.equal(selectRoute([{id:'openai',models:[]}],'안녕'),null);
 const invalid=['gpt-6.2-astra-preview','gpt-5.2-pro','gpt-image-2.6','gpt-6-cyber','unknown-new-model'];
 for(const id of invalid)assert.equal(selectRoute([{id:'openai',models:[{id}]}],'코딩'),null,id);
 assert.equal(selectRoute([{id:'google',models:[{id:'gemini-4-carbon',lifecycle:'deprecated'}]}],'사진'),null);
});
test('image and PDF inputs never use text-only or explicitly non-vision models',()=>{
 const candidates:Catalog[]=[{id:'openai',models:[{id:'o3'},{id:'gpt-6.2-astra',capabilities:{vision:{supported:false}}},{id:'gpt-6.2-sol'}]}];
 const route=selectRoute(candidates,'계산해 줘','',[{type:'application/pdf',pdf:'base64'}]);
 assert.equal(route?.model,'gpt-6.2-sol');
 assert.equal(selectRoute([{id:'openai',models:[{id:'o3'}]}],'사진','',[{image:'base64'}]),null);
});
test('one connected provider remains usable while matching task resource tier',()=>{
 for(const c of catalogs)assert.equal(selectRoute([c],'통계 분석')?.provider,c.id);
 assert.equal(selectRoute([catalogs[0]],'통계 분석')?.model,'gpt-6.2-astra');
 assert.equal(selectRoute([catalogs[2]],'일반 질문')?.model,'gemini-4-neon');
 assert.equal(selectRoute([{id:'google',models:[{id:'gemini-2.5-flash'}]}],'코딩')?.model,'gemini-2.5-flash');
});
test('old Claude snapshot date does not become a giant version ranking',()=>{
 assert.ok(rankModel('anthropic',{id:'claude-opus-5-5'},false,'writing')!>rankModel('anthropic',{id:'claude-opus-4-20250514'},false,'writing')!);
});
test('manual metadata preserves exact user-selected provider and model',()=>{
 assert.deepEqual(manualRoute('google','gemini-2.5-flash').model,'gemini-2.5-flash');
 assert.equal(manualRoute('google','gemini-2.5-flash').mode,'manual');
});

test('quick greetings and simple edits select economical families, complex work selects premium',()=>{
 const openai:Catalog={id:'openai',models:[{id:'gpt-6.2-astra'},{id:'gpt-6.2-sol'},{id:'gpt-6-luna'},{id:'gpt-4.1-nano'}]};
 assert.equal(selectRoute([openai],'안녕하세요!')?.model,'gpt-4.1-nano');
 assert.equal(selectRoute([openai],'이 문장 영어로 번역해줘: 오늘 회의는 3시에 시작해요.')?.tier,'quick');
 assert.equal(selectRoute([openai],'이번 달 매출과 전환율 데이터를 분석해 줘')?.model,'gpt-6.2-astra');
 assert.equal(selectRoute([openai],'의정부 사회복지 실습처 찾아줘')?.model,'gpt-6.2-sol');
 assert.equal(selectRoute([catalogs[1]],'맞춤법 확인해줘: 안녕하새요')?.model,'claude-haiku-5-5');
 assert.equal(selectRoute([catalogs[1]],'프로그램을 구현하고 버그를 해결해 줘')?.model,'claude-opus-5-5');
});
test('research and followup budgets distinguish lookup from exhaustive research and rewriting',()=>{
 assert.equal(executionBudget('의정부 주말 실습처 찾아줘').tier,'standard');
 assert.equal(executionBudget('의정부 사회복지 실습기관을 전수 조사하고 공고를 비교 분석해 줘').tier,'deep');
 assert.equal(executionBudget('주말이었으면 해','의정부 실습처 찾아줘').tier,'standard');
 assert.equal(executionBudget('그걸 수정해 줘','서버 기능을 구현하고 테스트해서 배포해 줘').tier,'deep');
 assert.equal(executionBudget('더 짧게 해 줘','매출 데이터 종합 분석').tier,'quick');
 assert.equal(executionBudget('안녕하세요','매출 종합 분석').tier,'quick');
 assert.equal(executionBudget('일반 질문').tier,'standard');
});
test('resource budgets have bounded context/output and total tool calls without paid classification',()=>{
 const quick=executionBudget('안녕'),standard=executionBudget('기관 찾아줘'),deep=executionBudget('매출 데이터를 종합 분석해 줘');
 assert.ok(quick.maxOutputTokens<standard.maxOutputTokens&&standard.maxOutputTokens<deep.maxOutputTokens);
 assert.ok(quick.maxContextChars<standard.maxContextChars&&standard.maxContextChars<deep.maxContextChars);
 assert.ok(quick.maxHistoryMessages<standard.maxHistoryMessages&&standard.maxHistoryMessages<deep.maxHistoryMessages);
 assert.equal(quick.maxToolRounds,2);assert.equal(quick.maxToolCalls,2);
 assert.ok(standard.maxToolCalls<deep.maxToolCalls);
 assert.deepEqual(selectRoute(catalogs,'안녕')?.budget,quick);
 const first=executionBudget('안녕');first.maxOutputTokens=999999;
 assert.equal(executionBudget('안녕').maxOutputTokens,800);
});
test('attachments and explicit deep operations cannot be downgraded by short-answer wording',()=>{
 assert.equal(executionBudget('간단하게 알려줘','',[{type:'application/pdf',name:'file.pdf'}]).tier,'standard');
 assert.equal(executionBudget('요약해줘','',[{name:'notes.txt',text:'x'.repeat(17000)}]).tier,'deep');
 assert.equal(executionBudget('손익 원인을 종합 분석해서 한 줄로 알려줘').tier,'deep');
 const route=selectRoute([{id:'openai',models:[{id:'gpt-4.1-nano',capabilities:{vision:false}},{id:'gpt-6.2-sol'}]}],'짧게 설명해줘','',[{type:'image/png'}]);
 assert.equal(route?.model,'gpt-6.2-sol');assert.equal(route?.tier,'standard');
});
test('fallback does not invent an inexpensive model absent from the connected catalog',()=>{
 assert.equal(selectRoute([{id:'openai',models:[{id:'gpt-6.2-astra'}]}],'안녕')?.model,'gpt-6.2-astra');
 assert.equal(selectRoute([{id:'anthropic',models:[{id:'claude-haiku-5-5'}]}],'심층 분석')?.model,'claude-haiku-5-5');
 const catalog:Catalog={id:'google',models:[{id:'gemini-4-carbon'},{id:'gemini-2.5-flash-lite'}]};
 assert.equal(selectRoute([catalog],'안녕')?.model,'gemini-2.5-flash-lite');
});
test('memory and contact mutations retain a tool-capable standard budget',()=>{
 for(const input of ['회의는 월요일 오전이라고 기억해 줘','월요일에 전화할 연락처를 저장해줘','이 내용을 한 줄로 메모해 줘']){
  const budget=executionBudget(input);assert.equal(budget.tier,'standard',input);assert.ok(budget.maxToolCalls>=3,input);
 }
});
