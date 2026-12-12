'use client';
import {useEffect,useState} from 'react';
import {PanelTop} from 'lucide-react';
import './browser-work.css';
import type {BrowserRecipe} from '../lib/browser-jobs';

type Device = {id:string;online:boolean;recipes:BrowserRecipe[]};
type Job = {id:string;name:string;status:string;result?:string;error?:string};
async function browserAction(action:string,payload:object={}) {
 const response=await fetch('/api/app',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload})});
 const result=await response.json() as {error?:string;devices?:Device[];job?:Job};
 if(!response.ok)throw Error(result.error||'브라우저 연결을 확인해 주세요.');
 return result;
}
export function BrowserWorkPanel({onPrompt}:{onPrompt:(value:string)=>void}) {
 const [devices,setDevices]=useState<Device[]>([]),[error,setError]=useState('');
 async function refresh(){
  try{setDevices((await browserAction('browserDevicesRead')).devices||[]);setError('');}
  catch(e){setError(e instanceof Error?e.message:'연결을 확인해 주세요.');}
 }
 useEffect(()=>{void refresh();const id=setInterval(()=>void refresh(),10_000);return()=>clearInterval(id);},[]);
 return <section className="browser-work-panel">
  <h2><PanelTop size={19}/> 브라우저 업무</h2>
  <p>PC Chrome에서 로그인한 CRM·ERP·그룹웨어 화면의 업무를 등록하고 채팅에서 실행하세요.</p>
  <div className="browser-work-controls"><button type="button" onClick={()=>void refresh()}>연결 확인</button><a href="/jamong-browser-runner.zip" download>Chrome 실행기 받기</a><a href="/browser-runner/guide.html" target="_blank" rel="noreferrer">설치 및 업무 등록</a></div>
  {error&&<p role="alert">{error}</p>}
  {!devices.some(d=>d.recipes?.length)&&<p>활성 브라우저 업무가 없어요. 업무 화면에서 실행기를 열어 등록해 주세요.</p>}
  {devices.flatMap(d=>(d.recipes||[]).map(r=><div className="browser-work-recipe" key={d.id+r.id}><span><strong>{r.name}</strong><small>{r.effect==='write'?'변경 · 실행 승인 필요':'조회'} · {d.online?'연결됨':'연결 대기'}</small></span><button type="button" onClick={()=>onPrompt('/실행 '+r.name)}>채팅에 담기</button></div>))}
 </section>;
}
const labels:Record<string,string>={approval:'승인 대기',queued:'브라우저 대기 중',running:'실행 중',done:'완료',error:'확인 필요',cancelled:'취소됨',expired:'만료됨'};
export function BrowserWorkJob({id}:{id:string}){
 const [job,setJob]=useState<Job|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const terminal=job&&['done','error','cancelled','expired'].includes(job.status);
 useEffect(()=>{
  if(terminal)return;
  let alive=true;
  async function poll(){try{const r=await browserAction('browserJobRead',{id});if(alive)setJob(r.job||null);}catch(e){if(alive)setError(e instanceof Error?e.message:'작업을 확인하지 못했어요.');}}
  void poll();const timer=setInterval(()=>void poll(),4500);
  return()=>{alive=false;clearInterval(timer);};
 },[id,terminal]);
 async function update(action:string){
  setBusy(true);setError('');
  try{setJob((await browserAction(action,{id})).job||null);}
  catch(e){setError(e instanceof Error?e.message:'작업 상태를 확인해 주세요.');}
  finally{setBusy(false);}
 }
 return <section className="browser-work-job" aria-live="polite">
  <strong><PanelTop size={17}/> {job?.name||'브라우저 업무'}</strong>
  <small>{labels[job?.status||'']||'상태 확인 중'}</small>
  {job?.status==='approval'&&<p>등록된 변경 작업을 실행합니다. 실행 결과는 업무 시스템에도 반영될 수 있어요.</p>}
  {job?.status==='done'&&job.result&&<pre>{job.result}</pre>}
  {job?.error&&<p>{job.error}</p>}{error&&<p role="alert">{error}</p>}
  {job?.status==='expired'&&<p>브라우저에서 상태를 확인해 주세요. 만료된 일은 자동으로 다시 실행하지 않아요.</p>}
  {['approval','queued'].includes(job?.status||'')&&<div className="browser-work-controls">
   {job?.status==='approval'&&<button disabled={busy} type="button" onClick={()=>void update('browserJobApprove')}>실행 승인</button>}
   <button disabled={busy} type="button" onClick={()=>void update('browserJobCancel')}>취소</button>
  </div>}
 </section>;
}
