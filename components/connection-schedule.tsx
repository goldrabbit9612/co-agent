"use client";
import {useEffect,useState,type FormEvent} from 'react';
import {CalendarClock,Loader2} from 'lucide-react';

export function ConnectionSchedule({connection,data,mutate,notify}:{connection:any;data:any;mutate:(action:string,payload:any)=>Promise<any>;notify:(message:string)=>void}){
 const job=(data.connectorJobs||[]).find((j:any)=>j.connectionId===connection.id&&j.operation==='count_today');
 const [time,setTime]=useState(job?.time||'09:00'),[enabled,setEnabled]=useState(job?.enabled===true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setTime(job?.time||'09:00');setEnabled(job?.enabled===true);},[job?.id,job?.time,job?.enabled]);
 const available=data.connectorStatus?.scheduleAvailable===true;
 async function save(e:FormEvent){e.preventDefault();if(busy||!available)return;setBusy(true);setError('');try{await mutate('saveConnectionSchedule',{connectionId:connection.id,...(job?.id?{id:job.id}:{}),time,enabled});notify(enabled?'매일 정해진 시간에 메일 수를 확인할게요!':'예약 확인을 잠시 멈췄어요.');}catch(e:any){setError(e.message||'예약을 저장하지 못했어요. 다시 확인해 주세요.');}finally{setBusy(false);}}
 const last=job?.lastResult;
 return <section className="connection-schedule"><h3><CalendarClock size={19}/>매일 메일 수 확인</h3><p>COSMIC을 닫아도 커넥터 서버가 확인해요. 결과는 이 연결 화면에 남겨둘게요.</p>{available?<form onSubmit={save}><label className="schedule-toggle"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>매일 자동으로 확인하기</label><label className="schedule-time">확인 시각 <input type="time" required value={time} disabled={busy} onChange={e=>setTime(e.target.value)}/><span>한국 시간</span></label><button disabled={busy||!/^\d{2}:\d{2}$/.test(time)} type="submit">{busy?<Loader2 size={16} className="naver-spin"/>:null}예약 저장</button></form>:<p className="schedule-unavailable">{data.connectorStatus?.error||'커넥터 서버가 준비되면 예약할 수 있어요.'}</p>}{job&&<div className="schedule-result"><span>{job.enabled?'예약 켜짐':'예약 꺼짐'}{job.time?' · 매일 '+job.time:''}</span>{job.nextRunAt&&job.enabled&&<small>다음 확인: {new Date(job.nextRunAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</small>}{last&&Number.isFinite(last.count)&&<strong>{last.date||'최근 확인'} · 받은메일함 {last.count}통</strong>}{job.lastError&&<small role="status">{typeof job.lastError==='string'?job.lastError:'최근 확인을 마치지 못했어요. 연결 상태를 확인해 주세요.'}</small>}</div>}{error&&<p role="alert" className="naver-error">{error}</p>}</section>;
}
