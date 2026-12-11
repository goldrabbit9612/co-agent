import test from 'node:test';
import assert from 'node:assert/strict';
import {splitChatBubbles} from '../lib/chat-presentation.ts';

test('a conversational acknowledgement and one question are separate bubbles', () => {
 assert.deepEqual(splitChatBubbles('의정부에서 실습할 곳을 찾고 계시는군요!\n\n평일도 괜찮으세요, 아니면 주말만 가능하세요?'),
  ['의정부에서 실습할 곳을 찾고 계시는군요!', '평일도 괜찮으세요, 아니면 주말만 가능하세요?']);
 assert.deepEqual(splitChatBubbles('네, 주말 기준으로 이어갈게요!'), ['네, 주말 기준으로 이어갈게요!']);
 assert.deepEqual(splitChatBubbles(' \n\n '), []);
});

test('single-newline conversational messages stack without splitting wrapped prose or lists',()=>{
 assert.deepEqual(splitChatBubbles('네! 의정부에서 다닐 곳을 찾아볼게요.\n평일도 괜찮으세요, 아니면 주말만 가능하세요?'),['네! 의정부에서 다닐 곳을 찾아볼게요.','평일도 괜찮으세요, 아니면 주말만 가능하세요?']);
 assert.deepEqual(splitChatBubbles('이미 알려주신 조건을 바탕으로\n자료를 확인했어요.'),['이미 알려주신 조건을 바탕으로\n자료를 확인했어요.']);
 const list='- 첫 번째 내용이에요.\n  같은 항목을 이어 설명해요.\n- 두 번째 내용이에요.';
 assert.deepEqual(splitChatBubbles(list),[list]);
 const bold='의정부에서 평일에 실습할 곳을 찾아볼게요!\n**확인한 공고부터 보여드릴게요.**';
 assert.deepEqual(splitChatBubbles(bold),['의정부에서 평일에 실습할 곳을 찾아볼게요!','**확인한 공고부터 보여드릴게요.**']);
});

test('single-newline streaming keeps the already delivered message unchanged',()=>{
 const first='주말 기준으로 찾아볼게요!';
 const next='확인된 공고를 정리하고 있어요.';
 for(let i=1;i<=next.length;i++)assert.equal(splitChatBubbles(first+'\n'+next.slice(0,i))[0],first);
});

test('headings stay with their content and loose lists stay together', () => {
 const list = '## 확인할 조건\n\n1. 주말에 실습 가능한지\n\n2. 시작할 수 있는 날짜';
 assert.deepEqual(splitChatBubbles(`주말 조건을 확인했어요!\n\n${list}\n\n다음은 이동 범위를 정해볼게요.`),
  ['주말 조건을 확인했어요!', list, '다음은 이동 범위를 정해볼게요.']);
 const bold = '**다음 단계**\n\n지원할 공고를 보내주시면 조건을 비교할 수 있어요.';
 assert.deepEqual(splitChatBubbles(bold), [bold]);
 const continuation = '- 첫 조건\n\n    조건에 덧붙이는 내용이에요.\n\n- 두 번째 조건';
 assert.deepEqual(splitChatBubbles(continuation), [continuation]);
});

test('tables keep every row and keep their introduction', () => {
 const table = '비교한 조건이에요:\n\n| 구분 | 내용 |\n| --- | --- |\n| 요일 | 토요일 |\n| 기간 | 1월 이후 |';
 assert.deepEqual(splitChatBubbles(`확인했어요!\n\n${table}\n\n실제 모집 여부는 확인이 필요해요.`),
  ['확인했어요!', table, '실제 모집 여부는 확인이 필요해요.']);
});

test('code fences preserve internal blank lines, including an unfinished stream', () => {
 const code = '```ts\nconst text = "다음";\n\nconsole.log(text);\n```';
 assert.deepEqual(splitChatBubbles(`예시는 아래와 같아요.\n\n${code}\n\n설명을 이어갈게요.`),
  ['예시는 아래와 같아요.', code, '설명을 이어갈게요.']);
 const unfinished = '```ts\nconst text = "다음";\n\nconsole.log(text);';
 assert.deepEqual(splitChatBubbles(`예시는 아래와 같아요.\n\n${unfinished}`), ['예시는 아래와 같아요.', unfinished]);
 const nested = '````md\n```js\nhello\n```\n\ntext\n````';
 assert.deepEqual(splitChatBubbles(nested), [nested]);
});

test('long prose splits at sentence boundaries without dropping any words', () => {
 const sentence = '내용을 충분히 확인하고 필요한 조건을 차근차근 살펴보면 다음 단계에 도움이 돼요. ';
 const answer = sentence.repeat(30).trim();
 const result = splitChatBubbles(answer);
 assert.ok(result.length >= 3);
 assert.ok(result.every(bubble => bubble.endsWith('돼요.')));
 assert.equal(result.join(' '), answer);
});

test('links, inline code and structural Markdown are not cut mid-construct', () => {
 for (const value of [
  `[${'링크 이름을 보존해요. '.repeat(80)}](https://example.com)`,
  '`' + '이 코드는 그대로예요. '.repeat(80) + '`',
  '**' + '강조를 유지해요. '.repeat(80) + '**',
  '- ' + '같은 목록 항목이에요. '.repeat(80),
 ]) assert.deepEqual(splitChatBubbles(value), [value.trim()]);
});

test('already completed prose bubbles stay unchanged while the next paragraph streams', () => {
 const prefix = '주말을 원하시는군요!\n\n의정부와 가까운 지역을 기준으로 도와드릴게요.\n\n';
 const next = '어느 정도 거리까지 이동할 수 있으세요?';
 for (let i = 1; i <= next.length; i++) {
  assert.deepEqual(splitChatBubbles(prefix + next.slice(0, i)).slice(0, 2),
   ['주말을 원하시는군요!', '의정부와 가까운 지역을 기준으로 도와드릴게요.']);
 }
});

test('long-prose streaming retains finalized sentence chunks', () => {
 const answer = '같은 조건을 다시 묻지 않고 전달한 내용을 바탕으로 이어갈게요. '.repeat(35).trim();
 let previous: string[] = [];
 for (let i = 1; i <= answer.length; i++) {
  const current = splitChatBubbles(answer.slice(0, i));
  assert.deepEqual(current.slice(0, Math.max(0, previous.length - 1)), previous.slice(0, -1));
  previous = current;
 }
});
