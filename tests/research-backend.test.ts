import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleApp,handleChat} from '../lib/server.ts';

class Statement {
 constructor(readonly db:DatabaseSync,readonly sql:string,readonly args:any[]=[]){}
 bind(...args:any[]){return new Statement(this.db,this.sql,args);}
 async first(column?:string){const row=this.db.prepare(this.sql).get(...this.args) as any;return row?(column?row[column]:row):null;}
 async all(){return {success:true,results:this.db.prepare(this.sql).all(...this.args),meta:{changes:0}};}
 async run(){const result=this.db.prepare(this.sql).run(...this.args);return {success:true,results:[],meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};}
}
class MemoryD1 {
 sqlite=new DatabaseSync(':memory:');
 prepare(sql:string){return new Statement(this.sqlite,sql);}
 async batch(statements:Statement[]){this.sqlite.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(/^\s*(SELECT|WITH)\b/i.test(statement.sql)?await statement.all():await statement.run());this.sqlite.exec('COMMIT');return result;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}}
}
function fixture(){const DB=new MemoryD1(),dir=new URL('../drizzle/',import.meta.url);for(const name of readdirSync(dir).filter(name=>name.endsWith('.sql')).sort())DB.sqlite.exec(readFileSync(new URL(name,dir),'utf8').replace(/--> statement-breakpoint/g,''));const objects=new Map<string,Uint8Array>();return {DB,BUCKET:{objects,get:async()=>null,put:async(key:string,bytes:Uint8Array)=>{objects.set(key,bytes);return {key,size:bytes.length};}},VAULT_SECRET:Buffer.alloc(32,19).toString('base64')} as any;}
function request(path:string,body?:any){return new Request(`https://jamong.test${path}`,{method:body?'POST':'GET',headers:{'oai-authenticated-user-id':'alice',...(body?{'Content-Type':'application/json',Origin:'https://jamong.test'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
async function connect(env:any){const response=await handleApp(request('/api/app',{action:'saveProvider',payload:{id:'openai',key:'test-research-key-not-real',model:'gpt-5-mini'}}),env);assert.equal(response.status,200,await response.clone().text());}
async function chat(env:any,text:string,id:string,conversationId?:string){const response=await handleChat(request('/api/chat',{text,requestId:id,provider:'auto',routingMode:'auto',...(conversationId?{conversationId}:{})}),env);assert.equal(response.status,200,await response.clone().text());return response.json() as Promise<any>;}
function seedConversation(env:any,id:string,messages:any[]){const now=new Date().toISOString();env.DB.sqlite.prepare('INSERT INTO entities (user_id,kind,id,data,updated_at) VALUES (?,?,?,?,?)').run('alice','conversation',id,JSON.stringify({id,title:'기존 대화',messages,createdAt:now,updatedAt:now}),now);}
const source={title:'테스트 실습 모집 공고',url:'https://www.welfare.net/notice/test-practicum'};
function groundedResponse(){const text='공고에서 확인한 실습 후보예요!\n\n테스트 기관은 평일 실습을 안내하고 있어요. 실제 잔여 자리는 아직 확인되지 않았어요.';return Response.json({id:'research-response',status:'completed',output:[{type:'web_search_call',id:'search-1',status:'completed',action:{type:'search',query:'의정부 사회복지 현장실습 평일 모집',sources:[{type:'url',...source}]}},{type:'message',role:'assistant',content:[{type:'output_text',text,annotations:[{type:'url_citation',start_index:0,end_index:text.length,...source}]}]}],usage:{input_tokens:180,output_tokens:70}});}
function normalResponse(stream=false){const data={id:'normal-response',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'안녕하세요! 무엇을 도와드릴까요?'}]}],usage:{input_tokens:60,output_tokens:15}};return stream?new Response(`data: ${JSON.stringify({type:'response.completed',response:data})}\n\n`,{headers:{'Content-Type':'text/event-stream'}}):Response.json(data);}
function mockProvider(onPost:(body:any)=>Response|Promise<Response>){return (async(input:any,init:any={})=>{const url=String(input instanceof Request?input.url:input);if(init.method!=='POST'){assert.equal(url,'https://api.openai.com/v1/models');return Response.json({data:[{id:'gpt-5-mini',owned_by:'openai'}]});}assert.equal(url,'https://api.openai.com/v1/responses');return onPost(JSON.parse(init.body));}) as typeof fetch;}
const isSearch=(body:any)=>body.tools?.some((tool:any)=>tool.type==='web_search'||tool.type==='web_search_preview');

test('one practicum clarification then native research with grounded sources; replay is not charged twice',async()=>{
 const env=fixture(),saved=globalThis.fetch,posted:any[]=[];
 try{
  globalThis.fetch=mockProvider(body=>{posted.push(body);assert.ok(isSearch(body),'The follow-up must invoke native web research, not an advice-only generation.');return groundedResponse();});
  await connect(env);
  const first=await chat(env,'사회복지 실습 세미나가 1월 10일 시작이야. 실습처 구해줘.','practicum-question');
  assert.equal(posted.length,0,'The clarification must not need a paid classifier or answer call.');
  assert.match(first.conversation.messages.at(-1).content,/어느 지역/);
  const next=await chat(env,'의정부 평일실습으로','practicum-answer',first.conversation.id);
  assert.equal(posted.length,1);assert.deepEqual(next.conversation.messages.at(-1).sources,[source]);
  assert.match(next.conversation.messages.at(-1).content,/테스트 기관/);
  assert.doesNotMatch(next.conversation.messages.at(-1).content,/기간.*정해져|시작일.*인가요/);
  assert.match(JSON.stringify(posted[0]),/의정부/);assert.match(JSON.stringify(posted[0]),/평일/);
  assert.equal(next.usage.inputTokens,180);assert.equal(next.usage.outputTokens,70);
  const replay=await chat(env,'의정부 평일실습으로','practicum-answer',first.conversation.id);
  assert.deepEqual(replay,next);assert.equal(posted.length,1);
  const date=await chat(env,'2월 10일부터 가능해','practicum-date',first.conversation.id);
  assert.equal(posted.length,2);assert.match(JSON.stringify(posted[1]),/2월\s*10일/);assert.deepEqual(date.conversation.messages.at(-1).sources,[source]);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM usage').get().count,2);
 }finally{globalThis.fetch=saved;}
});

test('legacy repeated questioning stops when the user asks to find immediately',async()=>{
 const env=fixture(),saved=globalThis.fetch;let paidCalls=0;
 try{
  globalThis.fetch=mockProvider(body=>{paidCalls++;assert.ok(isSearch(body));assert.match(JSON.stringify(body),/의정부/);assert.match(JSON.stringify(body),/평일/);return groundedResponse();});await connect(env);
  seedConversation(env,'legacy',[{role:'user',content:'의정부 살고있는데 1월 10일 세미나 시작이야. 사회복지 실습처 구해줘'},{role:'assistant',content:'평일도 가능하세요, 아니면 주말만 가능하세요?'},{role:'user',content:'평일실습으로'},{role:'assistant',content:'1월 10일은 세미나 시작인가요?'},{role:'user',content:'세미나 시작일이야'},{role:'assistant',content:'현장실습 가능한 기간은 언제부터 언제까지인가요?'}]);
  const result=await chat(env,'됐고 빨리 찾아줘','legacy-research','legacy');
  assert.equal(paidCalls,1);assert.deepEqual(result.conversation.messages.at(-1).sources,[source]);
 }finally{globalThis.fetch=saved;}
});

test('a meaningful research bubble reaches the client before native research completes',async()=>{
 const env=fixture(),saved=globalThis.fetch;let release!:()=>void,entered!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
 let finished=false;
 try{
  globalThis.fetch=mockProvider(async body=>{assert.ok(isSearch(body));entered();await gate;finished=true;return groundedResponse();});await connect(env);
  const response=await handleChat(request('/api/chat',{text:'의정부 평일 사회복지 실습처 바로 찾아줘',requestId:'research-stream',provider:'auto',routingMode:'auto',stream:true}),env);
  assert.equal(response.status,200);const reader=response.body!.getReader(),decoder=new TextDecoder();let buffer='',ack='';
  for(let reads=0;reads<8&&!ack;reads++){
   const {value,done}=await reader.read();assert.equal(done,false);buffer+=decoder.decode(value,{stream:true});
   const lines=buffer.split('\n');buffer=lines.pop()||'';
   for(const line of lines.filter(Boolean)){const event=JSON.parse(line);if(event.type==='delta')ack+=event.text;}
  }
  assert.match(ack,/찾|검색|확인/);assert.equal(finished,false,'The acknowledgement must arrive while search is still pending.');
  await started;release();let tail=buffer;while(true){const {value,done}=await reader.read();if(done)break;tail+=decoder.decode(value,{stream:true});}
  const events=tail.split('\n').filter(Boolean).map(line=>JSON.parse(line));const complete=events.find(event=>event.type==='complete');
  assert.ok(complete);assert.deepEqual(complete.result.conversation.messages.at(-1).sources,[source]);assert.equal(finished,true);
 }finally{release();globalThis.fetch=saved;}
});

test('quick answers use a short history and an 800-token output ceiling',async()=>{
 const env=fixture(),saved=globalThis.fetch,posted:any[]=[];
 try{
  globalThis.fetch=mockProvider(body=>{posted.push(body);return normalResponse(body.stream);});await connect(env);
  seedConversation(env,'long-chat',Array.from({length:20},(_,index)=>({role:index%2?'assistant':'user',content:`과거 문장 ${index} `+'가'.repeat(1500)})));
  await chat(env,'안녕','quick-answer','long-chat');assert.equal(posted.length,1);
  assert.equal(posted[0].max_output_tokens,800);assert.ok(posted[0].input.length<=8);
  assert.ok(posted[0].input.reduce((total:number,message:any)=>total+message.content.length,0)<=8000);
  assert.ok(!isSearch(posted[0]),'A greeting must not trigger a paid web search.');
 }finally{globalThis.fetch=saved;}
});

test('a failed ungrounded search is metered once without claiming researched results or retrying',async()=>{
 const env=fixture(),saved=globalThis.fetch;let paidCalls=0;
 try{
  globalThis.fetch=mockProvider(body=>{paidCalls++;assert.ok(isSearch(body));return normalResponse();});await connect(env);
  const response=await handleChat(request('/api/chat',{text:'의정부 주말 사회복지 실습처 바로 찾아줘',requestId:'ungrounded',provider:'auto',routingMode:'auto'}),env);
  const data=await response.json() as any;assert.equal(paidCalls,1);
  assert.ok(response.status>=400||data.conversation?.messages.at(-1)?.failed,'Ungrounded model prose must not be presented as successful research.');
  assert.ok(!JSON.stringify(data).includes('안녕하세요! 무엇을 도와드릴까요?'));
  const row=env.DB.sqlite.prepare('SELECT SUM(input_tokens) AS inputTokens,SUM(output_tokens) AS outputTokens FROM usage').get() as any;
  assert.equal(row.inputTokens,60);assert.equal(row.outputTokens,15);
 }finally{globalThis.fetch=saved;}
});

test('the standard tool budget is enforced across rounds, not reset on each model response',async()=>{
 const env=fixture(),saved=globalThis.fetch;let paidCalls=0;
 try{
  globalThis.fetch=mockProvider(body=>{paidCalls++;assert.equal(body.max_output_tokens,2200);return Response.json({status:'completed',output:Array.from({length:3},(_,index)=>({type:'function_call',call_id:`round-${paidCalls}-${index}`,name:'save_memory',arguments:JSON.stringify({content:`회의 안건 ${paidCalls}-${index}`})})),usage:{input_tokens:20,output_tokens:20}});});await connect(env);
  const response=await handleChat(request('/api/chat',{text:'분기 회의 자료를 정리하고 중요한 사항을 기억해줘',requestId:'tool-limit',provider:'auto',routingMode:'auto'}),env);
  assert.equal(response.status,422);assert.equal(paidCalls,2);
  const savedMemories=env.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM entities WHERE kind='memory'").get() as any;
  assert.equal(savedMemories.count,3,'The second group would exceed the request-wide limit and must not run.');
 }finally{globalThis.fetch=saved;}
});

test('compound research and CSV saving runs both tools and passes only compact research evidence to the model',async()=>{
 const env=fixture(),saved=globalThis.fetch;let nativeCalls=0,generationCalls=0;
 const csv='기관명,조건,출처\n테스트 기관,평일 실습,https://www.welfare.net/notice/test-practicum';
 const functionResponse=(name:string,args:any)=>Response.json({status:'completed',output:[{type:'function_call',call_id:name,name,arguments:JSON.stringify(args)}],usage:{input_tokens:10,output_tokens:4}});
 try{
  globalThis.fetch=mockProvider(body=>{
   if(isSearch(body)){nativeCalls++;return groundedResponse();}
   generationCalls++;
   if(generationCalls===1)return functionResponse('web_search',{query:'의정부 평일 사회복지 현장실습 모집 공고'});
   const search=body.input.find((item:any)=>item.type==='function_call_output'&&item.call_id==='web_search');
   assert.ok(search);const evidence=JSON.parse(search.output);
   assert.deepEqual(Object.keys(evidence).sort(),['notice','sources','text']);
   assert.deepEqual(evidence.sources,[source]);assert.match(evidence.text,/테스트 기관/);
   if(generationCalls===2)return functionResponse('create_artifact',{filename:'practicum.csv',content:csv});
   const artifact=JSON.parse(body.input.find((item:any)=>item.type==='function_call_output'&&item.call_id==='create_artifact').output);
   assert.equal(artifact.saved,true);assert.equal(artifact.name,'practicum.csv');assert.match(artifact.downloadUrl,/^\/api\/files\//);
   return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:`실습처를 정리해서 CSV 파일로 저장했어요!\n\n[CSV 내려받기](${artifact.downloadUrl})`}]}],usage:{input_tokens:10,output_tokens:4}});
  });await connect(env);
  const result=await chat(env,'의정부 평일 실습처 찾아서 CSV 파일로 저장해줘','research-csv');
  assert.equal(nativeCalls,1);assert.equal(generationCalls,3);assert.deepEqual(result.conversation.messages.at(-1).sources,[source]);
  const stored=env.DB.sqlite.prepare("SELECT data FROM entities WHERE kind='file'").get() as any;
  assert.ok(stored);const file=JSON.parse(stored.data);assert.equal(file.name,'practicum.csv');assert.equal(file.type,'text/csv');
  assert.equal(new TextDecoder().decode(env.BUCKET.objects.get(file.storageKey)),csv);
  assert.deepEqual(result.conversation.messages.at(-1).events.map((event:any)=>event.name),['web_search','create_artifact']);
 }finally{globalThis.fetch=saved;}
});

test('research excludes known unsupported catalog models and rejects manual unsupported selection before charging',async()=>{
 const env=fixture(),saved=globalThis.fetch;let paidCalls=0;
 try{
  globalThis.fetch=(async(input:any,init:any={})=>{
   if(init.method!=='POST')return Response.json({data:[{id:'gpt-5-mini',capabilities:{server_tools:{web_search:{supported:false}}}},{id:'gpt-4.1-mini',capabilities:{server_tools:{web_search:{supported:true}}}}]});
   paidCalls++;const body=JSON.parse(init.body);assert.equal(body.model,'gpt-4.1-mini');assert.ok(isSearch(body));return groundedResponse();
  }) as typeof fetch;await connect(env);
  const automatic=await chat(env,'의정부 평일 사회복지 실습처 바로 찾아줘','supported-auto');
  assert.equal(paidCalls,1);assert.equal(automatic.routing.model,'gpt-4.1-mini');assert.deepEqual(automatic.conversation.messages.at(-1).sources,[source]);
  const manual=await handleChat(request('/api/chat',{text:'의정부 평일 사회복지 실습처 바로 찾아줘',requestId:'unsupported-manual',provider:'openai',model:'gpt-5-mini',routingMode:'manual'}),env);
  assert.equal(manual.status,400);assert.match(await manual.text(),/웹 검색을 지원하지/);assert.equal(paidCalls,1,'Manual rejection must happen before a paid API call.');
 }finally{globalThis.fetch=saved;}
});

test('public Naver cafe follow-up researches the same practicum without a connection card',async()=>{
 const env=fixture(),saved=globalThis.fetch,posted:any[]=[];
 try{
  globalThis.fetch=mockProvider(body=>{posted.push(body);assert.ok(isSearch(body));return groundedResponse();});
  await connect(env);
  const first=await chat(env,'인천서구 실습처좀 찾아줘','incheon-cafe-first');
  assert.equal(posted.length,1);assert.deepEqual(first.conversation.messages.at(-1).sources,[source]);
  const next=await chat(env,'네이버 맘카페 전부 찾아주라','incheon-cafe-next',first.conversation.id);
  assert.equal(posted.length,2);
  assert.match(posted[1].input,/인천서구.*실습.*네이버 맘카페/);
  const answer=next.conversation.messages.at(-1);
  assert.deepEqual(answer.sources,[source]);assert.equal(answer.actions,undefined);
 }finally{globalThis.fetch=saved;}
});

test('browser work dispatches reads once and waits for approval before handing out a write',async()=>{
 const env=fixture(),deviceId=crypto.randomUUID();
 const read={id:crypto.randomUUID(),revision:crypto.randomUUID(),name:'오피스 오늘 매출',aliases:['오늘 매출 확인해줘'],effect:'read'};
 const write={id:crypto.randomUUID(),revision:crypto.randomUUID(),name:'상담 상태 변경',aliases:[],effect:'write'};
 const poll={deviceId,recipes:[read,write]};
 async function action(name:string,payload:any,expected=200,user='alice'){
  const req=request('/api/app',{action:name,payload});
  req.headers.set('oai-authenticated-user-id',user);
  const result=await handleApp(req,env);assert.equal(result.status,expected,await result.clone().text());
  return await result.json() as any;
 }
 assert.equal((await action('browserHeartbeat',poll)).job,undefined);
 const readId=crypto.randomUUID();
 const response=await chat(env,'오늘 매출 확인해줘',readId);
 assert.equal(response.conversation.messages.at(-1).browserJobId,readId);
 const claims=await Promise.all([action('browserHeartbeat',poll),action('browserHeartbeat',poll)]);
 assert.equal(claims.filter(claim=>claim.job).length,1);
 const lease=claims.find(claim=>claim.job).job.lease;
 await action('browserJobResult',{id:readId,lease,deviceId,ok:true,result:'매출 화면'},409,'bob');
 await action('browserJobResult',{id:readId,lease,deviceId,ok:true,result:'매출 화면'});
 assert.equal((await action('browserJobRead',{id:readId})).job.result,'매출 화면');

 const writeId=crypto.randomUUID();
 await chat(env,'/실행 상담 상태 변경',writeId);
 assert.equal((await action('browserJobRead',{id:writeId})).job.status,'approval');
 assert.equal((await action('browserHeartbeat',poll)).job,undefined);
 await action('browserJobApprove',{id:writeId});
 assert.equal((await action('browserHeartbeat',poll)).job.id,writeId);
 assert.equal((await action('browserHeartbeat',poll)).job,undefined);
});

test('structured research saves a real XLSX and attaches it to the answer',async()=>{
 const env=fixture(),saved=globalThis.fetch;
 try{
  globalThis.fetch=mockProvider(body=>{assert.ok(isSearch(body));assert.match(body.instructions,/마크다운 표/);return groundedResponse();});
  await connect(env);
  const result=await chat(env,'인천서구 실습처좀 찾아줘','practicum-workbook');
  const message=result.conversation.messages.at(-1);
  assert.equal(message.artifacts.length,1);
  const file=message.artifacts[0];
  assert.match(file.name,/\.xlsx$/);
  const bytes=env.BUCKET.objects.get('alice/'+file.fileId);
  assert.ok(bytes instanceof Uint8Array);
  const {extractOfficeText}=await import('../lib/documents.ts');
  const readable=extractOfficeText(bytes,file.name);
  assert.match(readable,/테스트 기관/);
  assert.match(readable,/welfare\.net/);
  assert.deepEqual(message.sources,[source]);
 }finally{globalThis.fetch=saved;}
});
