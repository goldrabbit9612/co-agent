import test from 'node:test';
import assert from 'node:assert/strict';
import {formatWorkDuration, summarizeChatWork} from '../lib/chat-work.ts';

const origin=Date.parse('2026-12-12T03:00:00Z');
function event(id:string,title:string,phase:string,seconds:number){return {type:'status',id:id+phase,task:{id,title},phase,at:new Date(origin+seconds*1000).toISOString()};}
test('legacy internal status text and unsupported task metadata stay hidden',()=>{
 assert.equal(summarizeChatWork([{type:'status',phase:'working',text:'업무에 맞는 AI를 골랐어요.'},{...event('x','shell command','working',0),text:'a secret'},{...event('x','파일 만들기','working',0),type:'delta'}],true,origin),null);
});
test('active real operations show elapsed time, then response preparation until turn completes',()=>{
 const started=event('a','서비스 자료 확인','working',0);
 assert.deepEqual(summarizeChatWork([started],true,origin+12000)?.label,'진행 중');
 assert.equal(summarizeChatWork([started],true,origin+12000)?.elapsedSeconds,12);
 const progress=[started,event('a','서비스 자료 확인','done',5)];
 assert.equal(summarizeChatWork(progress,true,origin+12000)?.label,'답변 정리 중');
 assert.equal(summarizeChatWork(progress,true,origin+12000)?.elapsedSeconds,5);
 assert.equal(summarizeChatWork(progress,false,origin+12000)?.label,'완료');
 assert.equal(summarizeChatWork(progress,false,origin+12000)?.elapsedSeconds,5);
});
test('duration stays fixed from final operation through response preparation and completed reload',()=>{
 const progress=[event('a','서비스 자료 확인','working',0),event('a','서비스 자료 확인','done',3),event('b','파일 만들기','working',4),event('b','파일 만들기','done',9)];
 const preparing=summarizeChatWork(progress,true,origin+35000)!;
 const completed=summarizeChatWork(progress,false,origin+60000)!;
 assert.equal(preparing.label,'답변 정리 중');assert.equal(completed.label,'완료');
 assert.equal(preparing.elapsedSeconds,9);assert.equal(completed.elapsedSeconds,preparing.elapsedSeconds);
});
test('multiple steps aggregate and failures cannot become a completed task',()=>{
 const progress=[event('a','오늘 받은 메일 확인','working',0),event('a','오늘 받은 메일 확인','error',5),event('b','파일 만들기','working',6),event('b','파일 만들기','done',8)];
 const summary=summarizeChatWork(progress,false,origin+20000)!;
 assert.equal(summary.title,'요청한 업무 진행');assert.equal(summary.label,'확인 필요');assert.equal(summary.elapsedSeconds,8);assert.equal(summary.tasks.length,2);
 assert.equal(summarizeChatWork([event('a','기억 저장','working',0)],false,origin+20000)?.label,'중단됨');
 assert.equal(summarizeChatWork([event('a','기억 저장','working',0)],false,origin+20000)?.elapsedSeconds,null);
});
test('duplicate/reordered start frames do not undo completion or mutate input',()=>{
 const progress=[event('a','예약 작업 작성','working',2),event('a','예약 작업 작성','done',9),event('a','예약 작업 작성','working',0)];
 const before=JSON.stringify(progress);const summary=summarizeChatWork(progress,false,origin+15000)!;
 assert.equal(summary.label,'완료');assert.equal(summary.elapsedSeconds,9);assert.equal(summary.tasks.length,1);assert.equal(JSON.stringify(progress),before);
});
test('missing and invalid timestamps never invent an elapsed duration',()=>{
 assert.equal(summarizeChatWork([event('a','파일 만들기','done',5)],false,origin+6000)?.elapsedSeconds,null);
 assert.equal(summarizeChatWork([{...event('a','파일 만들기','working',0),at:'invalid'}],true,origin)?.elapsedSeconds,null);
 assert.equal(formatWorkDuration(null),null);assert.equal(formatWorkDuration(-1),null);assert.equal(formatWorkDuration(0),'0초');assert.equal(formatWorkDuration(65),'1분 5초');assert.equal(formatWorkDuration(120),'2분');
});
