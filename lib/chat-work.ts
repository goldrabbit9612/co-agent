/** Only first-party, public task milestones belong in the conversation UI. */
export const CHAT_WORK_TITLES = new Set([
 '서비스 자료 확인', '파일 만들기', '예약 작업 작성', '기억 저장', '오늘 받은 메일 확인', '웹 자료 찾기',
]);

export type ChatWorkTask = {
 id: string;
 title: string;
 phase: 'working' | 'done' | 'error';
 startedAt: number | null;
 endedAt: number | null;
};
export type ChatWorkSummary = {
 title: string;
 phase: 'working' | 'responding' | 'done' | 'error' | 'interrupted';
 label: string;
 tasks: ChatWorkTask[];
 elapsedSeconds: number | null;
};

function eventTime(value: unknown): number | null {
 if (typeof value !== 'string') return null;
 const time = Date.parse(value);
 return Number.isFinite(time) ? time : null;
}

export function summarizeChatWork(progress: unknown, active: boolean, now = Date.now()): ChatWorkSummary | null {
 if (!Array.isArray(progress)) return null;
 const tasks = new Map<string, ChatWorkTask>();
 for (const event of progress) {
  if (!event || event.type !== 'status' || !event.task || typeof event.task.id !== 'string' || !event.task.id || event.task.id.length > 200) continue;
  if (!CHAT_WORK_TITLES.has(event.task.title) || !['working', 'done', 'error'].includes(event.phase)) continue;
  const at = eventTime(event.at);
  const previous = tasks.get(event.task.id);
  const task: ChatWorkTask = previous || {id:event.task.id, title:event.task.title, phase:'working', startedAt:null, endedAt:null};
  // A repeated start frame must not turn a finished operation back into a spinner.
  if (event.phase === 'working') {
   if (at !== null) task.startedAt = task.startedAt === null ? at : Math.min(task.startedAt, at);
  } else if (!previous || task.endedAt === null || at === null || at >= task.endedAt) {
   task.phase = event.phase;
   task.endedAt = at;
  }
  tasks.set(task.id, task);
 }
 const items = [...tasks.values()];
 if (!items.length) return null;
 const anyWorking = items.some(task => task.phase === 'working');
 const anyError = items.some(task => task.phase === 'error');
 const phase = active
  ? anyWorking ? 'working' : anyError ? 'error' : 'responding'
  : anyError ? 'error' : anyWorking ? 'interrupted' : 'done';
 const labels = {working:'진행 중', responding:'답변 정리 중', done:'완료', error:'확인 필요', interrupted:'중단됨'};
 const starts = items.flatMap(task => task.startedAt === null ? [] : [task.startedAt]);
 const ends = items.flatMap(task => task.endedAt === null ? [] : [task.endedAt]);
 // Once all operations have ended, keep their duration fixed while the answer
 // is being composed so the number does not shrink when the turn completes.
 const end = active && anyWorking ? now : ends.length ? Math.max(...ends) : null;
 // Do not invent a duration for legacy/malformed data or an interrupted operation.
 const elapsedSeconds = starts.length && end !== null && (active || !anyWorking)
  ? Math.max(0, Math.floor((Math.min(end, now) - Math.min(...starts)) / 1000)) : null;
 return {title:items.length === 1 ? items[0].title : '요청한 업무 진행', phase, label:labels[phase], tasks:items, elapsedSeconds};
}

export function formatWorkDuration(seconds: number | null): string | null {
 if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
 const total = Math.floor(seconds);
 if (total < 60) return `${total}초`;
 const minutes = Math.floor(total / 60), remainder = total % 60;
 return remainder ? `${minutes}분 ${remainder}초` : `${minutes}분`;
}
