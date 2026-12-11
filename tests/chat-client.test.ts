import test from 'node:test';
import assert from 'node:assert/strict';
import {readChatResponse} from '../lib/chat-client.ts';
function response(parts:Uint8Array[]){return new Response(new ReadableStream({start(c){parts.forEach(p=>c.enqueue(p));c.close();}}),{headers:{'content-type':'application/x-ndjson'}});}
test('chat events decode Korean across byte boundaries before completion',async()=>{const bytes=new TextEncoder().encode('{"type":"status","text":"확인해 볼게요!"}\n{"type":"delta","text":"안녕하세요!"}\n{"type":"complete","result":{"conversation":{"id":"a"}}}\n');const events:any[]=[];const result=await readChatResponse(response([...bytes].map(b=>new Uint8Array([b]))),e=>events.push(e));assert.equal(result.conversation.id,'a');assert.deepEqual(events.map(e=>e.text),['확인해 볼게요!','안녕하세요!']);});
test('interrupted and server-error streams do not pretend to complete',async()=>{for(const text of ['{"type":"delta","text":"부분 응답"}\n','{"type":"error","message":"서비스 연결을 확인해 주세요."}\n'])await assert.rejects(readChatResponse(response([new TextEncoder().encode(text)]),()=>{}));});
test('normal non-stream API errors retain friendly server message',async()=>{await assert.rejects(readChatResponse(Response.json({error:'다시 연결해 주세요!'},{status:401}),()=>{}),/다시 연결해 주세요/);});

test('confirmed failures expose retryability but uncertain transport does not',async()=>{
 await assert.rejects(readChatResponse(response([new TextEncoder().encode('{"type":"error","message":"다시 해볼까요?","retryable":true,"requestId":"r1"}\n')]),()=>{}),(e:any)=>e.retryable===true&&e.requestId==='r1');
 await assert.rejects(readChatResponse(response([]),()=>{}),(e:any)=>e.retryable===false);
});
test('complete is terminal even when server never closes stream',async()=>{
 let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"type":"complete","result":{"conversation":{"id":"done"}}}\n'));},cancel(){cancelled=true;}});
 const result=await readChatResponse(new Response(stream,{headers:{'content-type':'application/x-ndjson'}}),()=>{});
 assert.equal(result.conversation.id,'done');assert.equal(cancelled,true);
});
