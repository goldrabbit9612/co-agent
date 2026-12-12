'use client';
import {useEffect, useId, useRef, useState} from 'react';
import {Check, ChevronRight, CircleAlert, Clock3, ClipboardList, Loader2, X} from 'lucide-react';
import {formatWorkDuration, summarizeChatWork} from '../lib/chat-work';
import './chat-work-card.css';

export function ChatWorkCard({progress, active=false, request}:{progress:unknown; active?:boolean; request?:string}) {
 const [clock, setClock] = useState(Date.now);
 const [open, setOpen] = useState(false);
 const dialog = useRef<HTMLDialogElement>(null);
 const titleId = useId();
 const summary = summarizeChatWork(progress, active, active ? clock : Date.now());
 useEffect(() => {
  if (!active) return;
  setClock(Date.now());
  const timer = setInterval(() => setClock(Date.now()), 1000);
  return () => clearInterval(timer);
 }, [active]);
 if (!summary) return null;
 const elapsed = formatWorkDuration(summary.elapsedSeconds);
 const busy = summary.phase === 'working' || summary.phase === 'responding';
 const Icon = busy ? Loader2 : summary.phase === 'done' ? Check : summary.phase === 'error' ? CircleAlert : Clock3;
 function showDetails() {dialog.current?.showModal(); setOpen(true);}
 function closeDetails() {dialog.current?.close();}
 return <div className={'chat-work-wrap is-' + summary.phase}>
  <button type="button" className="chat-work-card" onClick={showDetails} aria-haspopup="dialog" aria-expanded={open}>
   <span className="chat-work-icon"><ClipboardList size={21}/></span>
   <span className="chat-work-copy"><strong>{summary.title}</strong><span className="chat-work-state"><Icon size={14} className={busy?'chat-work-spin':''}/><span role="status">{summary.label}</span>{elapsed&&<span className="chat-work-time">· {elapsed}</span>}</span></span>
   <ChevronRight size={19} className="chat-work-chevron"/>
  </button>
  <dialog ref={dialog} className="chat-work-dialog" aria-labelledby={titleId} onClose={()=>setOpen(false)} onClick={event=>{
   if(event.target!==event.currentTarget)return;
   const rect=event.currentTarget.getBoundingClientRect();
   if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeDetails();
  }}>
   <div className="chat-work-sheet-handle"/>
   <header className="chat-work-dialog-head"><div><span>작업 진행 상황</span><h2 id={titleId}>{summary.title}</h2></div><button type="button" className="chat-work-close" aria-label="작업 상세 닫기" onClick={closeDetails} autoFocus><X size={21}/></button></header>
   <div className={'chat-work-summary is-'+summary.phase}><Icon size={18} className={busy?'chat-work-spin':''}/><strong>{summary.label}</strong>{elapsed&&<span>{elapsed}</span>}</div>
   {request&&<div className="chat-work-request"><span>맡겨주신 일</span><p>{request.slice(0,2000)}</p></div>}
   <ol className="chat-work-steps">{summary.tasks.map(task=>{
    const running=task.phase==='working'&&active;
    const StepIcon=task.phase==='done'?Check:task.phase==='error'?CircleAlert:running?Loader2:Clock3;
    const label=task.phase==='done'?'완료':task.phase==='error'?'확인 필요':running?'진행 중':'중단됨';
    return <li key={task.id} className={'is-'+task.phase}><span className="chat-work-step-icon"><StepIcon size={17} className={running?'chat-work-spin':''}/></span><strong>{task.title}</strong><span>{label}</span></li>;
   })}</ol>
   <p className="chat-work-footnote">{active?'결과는 이 대화에서 확인할 수 있어요.':summary.phase==='error'?'확인이 필요한 내용은 COSMIC의 답변을 함께 살펴봐 주세요.':summary.phase==='interrupted'?'끝까지 완료됐는지 확인하지 못했어요. 대화에서 다시 확인해 주세요.':'완료된 작업의 결과는 대화에 남아 있어요.'}</p>
  </dialog>
 </div>;
}
