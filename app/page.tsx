'use client';
import {useEffect,useRef,useState} from 'react';
import {MessageCircle,LayoutGrid,Users,Archive,UserRound,Plus,Menu,Search,Clock3,NotebookPen,Settings2,ChevronDown,X,Paperclip,Mic,ArrowUp,MoreHorizontal,Copy,Download,Volume2,SquarePen,Check,PanelLeftClose,FileText,Sparkles,ShieldCheck,ChevronRight,LogOut,Trash2,Loader2,Link2,Image as ImageIcon,CheckCheck,CalendarClock} from 'lucide-react';
import Mascot from '../components/mascot';
import {readChatResponse} from '../lib/chat-client';
import {Markdown} from '../components/chat-markdown';
import {AssistantBubbles, TypingBubble} from '../components/assistant-bubbles';
import {ChatWorkCard} from '../components/chat-work-card';
import {isPublicNaverResearch} from '../lib/research-intent';
import {detectService} from '../lib/services';
import {ChatSources} from '../components/chat-sources';
import {ChatServiceCard} from '../components/chat-service-card';
import {NaverMailDialog} from '../components/naver-mail-dialog';
import {BrowserWorkJob,BrowserWorkPanel} from '../components/browser-work';
import {explicitBrowserCommand,matchesBrowserRecipe,wantsBrowserSetup,type BrowserRecipe} from '../lib/browser-jobs';
import {ConnectionsPanel} from '../components/connections-panel';
import {OfficeSidebar} from '../components/cosmic/office-sidebar';
import {OfficeStage} from '../components/cosmic/office-stage';
import {CatalogPanel} from '../components/cosmic/catalog-panel';
import {ContactsPage,LibraryPage,SettingsPage,TasksPage,MemoriesPage,ConnectionsPage} from '../components/cosmic/agent-pages';
import {ProviderMark} from '../components/provider-mark';
import '../components/cosmic/cosmic.css';
import {ContactsPanel,LibraryPanel,TasksPanel,SettingsPanel} from '../components/workspace-panels';
const initial:any={profile:{name:'',assistantName:'COSMIC'},conversations:[],contacts:[],tasks:[],memories:[],files:[],naverMail:{available:false},connectorStatus:{available:false,scheduleAvailable:false},connectorJobs:[],connections:[],providers:[],usage:{requests:0,inputTokens:0,outputTokens:0},activity:[]};
const STAGE_VIEWS=['contacts','library','settings','tasks','memories','connections'];
const STAGE_TITLES:any={contacts:'연락처',library:'보관함',settings:'나의 COSMIC',tasks:'예약 작업',memories:'기억 노트',connections:'연결창고'};
const menu=[{id:'chat',name:'기본 채팅',icon:MessageCircle},{id:'explore',name:'카탈로그',icon:LayoutGrid},{id:'contacts',name:'연락처',icon:Users},{id:'library',name:'보관함',icon:Archive},{id:'settings',name:'나의 COSMIC',icon:UserRound}];
const pname:any={openai:'GPT',anthropic:'Claude',google:'Gemini'};
async function request(path:string,body?:any){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const d:any=await r.json();if(!r.ok||d.error)throw new Error(d.error||'요청을 처리하지 못했어요. 다시 시도해 주세요.');return d;}
export default function Home(){
 const [data,setData]=useState<any>(initial),[view,setView]=useState('chat'),[drawer,setDrawer]=useState(false),[search,setSearch]=useState(''),[searching,setSearching]=useState(false),[current,setCurrent]=useState<string|null>(null),[draft,setDraft]=useState(''),[sending,setSending]=useState(false),[optimistic,setOptimistic]=useState<any>(null),[provider,setProvider]=useState('auto'),[model,setModel]=useState(''),[modelOpen,setModelOpen]=useState(false),[toast,setToast]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attachments,setAttachments]=useState<string[]>([]),[attachOpen,setAttachOpen]=useState(false),[voiceOpen,setVoiceOpen]=useState(false),[listening,setListening]=useState(false),[taskTab,setTaskTab]=useState('tasks'),[settingsSection,setSettingsSection]=useState(''),[memoryModal,setMemoryModal]=useState(false),[memoryText,setMemoryText]=useState(''),[stage,setStage]=useState<string|null>(null),[office,setOffice]=useState('sales'),[officeCollapsed,setOfficeCollapsed]=useState(false),[stageMobile,setStageMobile]=useState(false),[historyOpen,setHistoryOpen]=useState(false);
 const [justReceived,setJustReceived]=useState<{id:string;from:number}|null>(null);
 const streamVisible=useRef(0);
 const [streamProgress,setStreamProgress]=useState<any[]>([]),[streamText,setStreamText]=useState(''),[connectionAction,setConnectionAction]=useState<any>(null);
 const sendLock=useRef(false), pendingSend=useRef<any>(null), followBottom=useRef(true);
 const bottom=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),fileInput=useRef<HTMLInputElement>(null),recognition=useRef<any>(null),tickLock=useRef(false),timer=useRef<any>(null);
 const notify=(m:string)=>{setToast(m);clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(''),4500)};
 async function reload(){try{const d=await request('/api/app');setData({...initial,...d});setError('');return d;}catch(e:any){setError(e.message);return null;}finally{setLoading(false)}}
 const mutate=async(action:string,payload:any)=>{try{const result=await request('/api/app',{action,payload});await reload();return result;}catch(e){await reload();throw e;}};
 useEffect(()=>{reload()},[]);

 useEffect(()=>{if(followBottom.current)bottom.current?.scrollIntoView({behavior:'instant'})},[current,data.conversations,optimistic,sending,streamProgress,streamText]);
 useEffect(()=>{function key(e:KeyboardEvent){if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();setDrawer(true);setSearching(true)}if(e.key==='Escape'){setDrawer(false);setModelOpen(false);setVoiceOpen(false);setMemoryModal(false);setAttachOpen(false)}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 useEffect(()=>{const t=setInterval(async()=>{if(tickLock.current)return;const due=data.tasks.find((t:any)=>t.enabled&&(t.nextRunAt||t.nextRun)&&new Date(t.nextRunAt||t.nextRun).getTime()<=Date.now());if(!due)return;tickLock.current=true;try{await mutate('runTask',{id:due.id,scheduled:true});notify('예약한 작업이 완료됐어요. 작업 기록을 확인해 주세요.');if('Notification' in window&&Notification.permission==='granted')new Notification('COSMIC의 작업이 완료됐어요',{body:due.title})}catch(e:any){notify(e.message)}finally{tickLock.current=false}},30000);return()=>clearInterval(t)},[data.tasks]);
 const conversation=data.conversations.find((c:any)=>c.id===current);const messages=conversation?.messages||[];
 function navigate(v:string){setJustReceived(null);setDrawer(false);setModelOpen(false);setHistoryOpen(false);setSettingsSection('');if(v==='chat')followBottom.current=true;setView(v)}
function openFull(v:string,section=''){setStage(v);setStageMobile(true);setSettingsSection(section);setModelOpen(false)}
 function connect(){setStage('settings');setStageMobile(true);setSettingsSection('providers');setModelOpen(false);setDrawer(false)}
 function newChat(){setProvider('auto');setModel('');setCurrent(null);setDraft('');setAttachments([]);setOptimistic(null);navigate('chat');setTimeout(()=>input.current?.focus(),50)}
 function prompt(s:string){followBottom.current=true;setProvider('auto');setModel('');setView('chat');setCurrent(null);setDraft(s);setTimeout(()=>input.current?.focus(),100)}
 function startCatalogTask(text:string){
  if(loading||sendLock.current)return;
  navigate('chat');
  setCurrent(null);
  setProvider('auto');
  setModel('');
  setDraft(text);
  setAttachments([]);
  void send(text,null,[],{provider:'auto',model:''});
 }
 async function send(override?:string,conversationOverride?:string|null,attachmentOverride?:string[],selection={provider,model}){
  const {provider:sendProvider,model:sendModel}=selection;
  const content=(typeof override==='string'?override:draft).trim();if(!content||sendLock.current)return;
  const service=detectService(content);
  const browserRequest=wantsBrowserSetup(content)||explicitBrowserCommand(content)||data.browserRecipes?.some((recipe:BrowserRecipe)=>matchesBrowserRecipe(recipe,content));
  if(!browserRequest&&!service&&!data.providers.some((p:any)=>p.connected)){notify('AI를 하나만 연결해 주시면 바로 도와드릴게요!');connect();return;}
  if(!browserRequest&&!service&&sendProvider!=='auto'&&(!sendModel||!data.providers.some((p:any)=>p.id===sendProvider&&p.connected))){notify('사용할 모델을 골라 주세요. 자동 선택에 맡기셔도 좋아요!');setModelOpen(true);return;}
  const targetConversation=conversationOverride===undefined?current:conversationOverride, ids=typeof override==='string'?(attachmentOverride||[]):[...attachments];
  const payload={conversationId:targetConversation,provider:sendProvider,model:sendModel,routingMode:sendProvider==='auto'?'auto':'manual',text:content,attachmentIds:ids};
  const fingerprint=JSON.stringify(payload);
  if(pendingSend.current?.fingerprint!==fingerprint)pendingSend.current={fingerprint,requestId:crypto.randomUUID()};
  streamVisible.current=0;setJustReceived(null);followBottom.current=true;sendLock.current=true;setSending(true);setDraft('');setCurrent(targetConversation);setView('chat');setOptimistic({role:'user',content,attachments:ids});setAttachments([]);setStreamText('');setStreamProgress([]);
  try{
   const response=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,requestId:pendingSend.current.requestId,stream:true})});
   const result=await readChatResponse(response,event=>{
    if(event.type==='status'&&event.text)setStreamProgress(previous=>[...previous.filter(p=>p.id!=='local-ack'&&p.id!==event.id),event].slice(-100));
    if(event.type==='delta'&&event.text)setStreamText(previous=>previous+event.text);
   });
   const newest=[...result.conversation.messages].reverse().find((message:any)=>message.role==='assistant');
   if(newest)setJustReceived({id:newest.id,from:streamVisible.current});
   setData((previous:any)=>({...previous,conversations:[result.conversation,...previous.conversations.filter((c:any)=>c.id!==result.conversation.id)]}));
   setCurrent(result.conversation.id);setOptimistic(null);pendingSend.current=null;void reload();
  }catch(e:any){if(e.retryable===true&&(!e.requestId||e.requestId===pendingSend.current?.requestId))pendingSend.current=null;setDraft(content);setAttachments(ids);setOptimistic(null);notify(e.message||'답변 연결이 잠깐 끊겼어요. 같은 요청을 다시 보내면 이어서 확인할게요.');void reload();}finally{sendLock.current=false;setSending(false);setStreamText('');setStreamProgress([]);}
 }
 function actionsForMessage(message:any,index:number){
  const previous=[...messages.slice(0,index)].reverse().find((m:any)=>m.role==='user');
  if(isPublicNaverResearch(previous?.content||''))return [];
  return Array.isArray(message.actions)?message.actions:[];
 }
 function openConnection(action:any,message:any){
  const index=messages.findIndex((m:any)=>m.id===message.id);
  const previous=[...messages.slice(0,index)].reverse().find((m:any)=>m.role==='user');
  const original=message.pendingTask?.text||previous?.content||'';
  setConnectionAction({...action,text:original,attachmentIds:message.pendingTask?.attachmentIds||previous?.attachments?.map((f:any)=>typeof f==='string'?f:f.id).filter(Boolean)||[],conversationId:current});
 }
 function resumeConnection(){const pending=connectionAction;setConnectionAction(null);if(pending?.text)void send(pending.text,pending.conversationId??undefined,pending.attachmentIds);}

 async function upload(list:FileList|null){if(!list)return;for(const file of Array.from(list)){if(file.size>5*1024*1024){notify('파일은 한 개당 5MB까지 첨부할 수 있어요.');continue}try{const content=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve((r.result as string).split(',')[1]);r.onerror=reject;r.readAsDataURL(file)});const r=await mutate('saveFile',{name:file.name,type:file.type||'application/octet-stream',size:file.size,content});const id=r.file?.id||r.id||r.record?.id;if(id)setAttachments(a=>[...a,id].slice(0,4));notify(file.name+' 파일을 보관함에 저장했어요.')}catch(e:any){notify(e.message)}}setAttachOpen(false);if(fileInput.current)fileInput.current.value=''}
 function startVoice(){const S=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;if(!S){notify('이 브라우저는 음성 입력을 지원하지 않아요. Chrome에서 이용해 주세요.');return}if(listening){recognition.current?.stop();return}const r=new S();r.lang='ko-KR';r.interimResults=false;r.continuous=false;r.onresult=(e:any)=>setDraft(d=>d+(d?' ':'')+e.results[0][0].transcript);r.onend=()=>setListening(false);r.onerror=()=>{setListening(false);notify('마이크 권한과 연결 상태를 확인해 주세요.')};recognition.current=r;try{r.start();setListening(true);setVoiceOpen(false)}catch{notify('음성 입력을 시작하지 못했어요.')}}
 function speak(text:string){if(!('speechSynthesis'in window)){notify('음성 읽기를 지원하지 않는 브라우저예요.');return}speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text.replace(/[#*`]/g,''));u.lang='ko-KR';speechSynthesis.speak(u);notify('응답을 읽고 있어요. 다시 누르면 처음부터 읽어요.')}
 async function saveMessage(m:any){try{const bytes=new TextEncoder().encode(m.content);let binary='';bytes.forEach(b=>binary+=String.fromCharCode(b));await mutate('saveFile',{name:(conversation?.title||'COSMIC의 답변').slice(0,40)+'.md',type:'text/markdown',size:bytes.length,content:btoa(binary)});notify('답변을 보관함에 저장했어요.')}catch(e:any){notify(e.message)}}
 const connectedCount=data.providers.filter((p:any)=>p.connected).length;const isAuto=provider==='auto';
 const assistantName=data.profile.assistantName&&data.profile.assistantName!=='자몽'?data.profile.assistantName:'COSMIC';
 const tabActive=(id:string)=>view===id;const userName=data.profile.name?.split(' ')[0]||'동료';
 const renderNav=(mobile=false)=>menu.map(item=><button key={item.id} className={(mobile?'bottom-item':'nav-item')+(tabActive(item.id)?' active':'')} onClick={()=>navigate(item.id)} aria-label={item.name}><item.icon size={mobile?25:21} strokeWidth={tabActive(item.id)?2.4:1.8}/><span>{item.id==='settings'?`나의 ${assistantName}`:item.name}</span></button>);
 return <div className="workspace">
  {loading&&<div className="loading-state"><Mascot size={70} thinking/><span>워크스페이스를 불러오고 있어요</span></div>}
  {drawer&&<button className="drawer-scrim" aria-label="메뉴 닫기" onClick={()=>setDrawer(false)}/>}
  <OfficeSidebar active={office} collapsed={officeCollapsed&&!drawer} open={drawer} userName={data.profile.name||'한평생'} onSelect={id=>{setOffice(id);setStage(null);setDrawer(false);setStageMobile(true)}} onToggle={()=>setOfficeCollapsed(!officeCollapsed)} onClose={()=>setDrawer(false)}/>
  <OfficeStage officeId={office} agentTitle={stage?STAGE_TITLES[stage]:undefined} onCloseAgent={()=>setStage(null)} mobileOpen={stageMobile} onMobileClose={()=>setStageMobile(false)} agentContent={stage?<>
    {stage==='connections'&&<><BrowserWorkPanel onPrompt={prompt}/><ConnectionsPanel data={data} mutate={mutate} notify={notify} onPrompt={prompt}/></>}
    {stage==='contacts'&&<ContactsPanel data={data} mutate={mutate} notify={notify}/>}
    {stage==='library'&&<LibraryPanel data={data} mutate={mutate} notify={notify}/>}
    {stage==='settings'&&<SettingsPanel data={data} mutate={mutate} notify={notify} initialSection={settingsSection} onConnections={()=>openFull('connections')}/>}
    {stage==='tasks'&&<><div className="agent-profile"><Mascot size={92}/><h1>{assistantName}</h1><span>말한 일은 꼼꼼하게, 매일의 일은 가볍게.</span></div><TasksPanel data={data} mutate={mutate} notify={notify} onPrompt={prompt} initialTab={taskTab as 'tasks'|'activity'}/></>}
    {stage==='memories'&&<><div className="section-heading"><div><div className="eyebrow">작은 기억이, 더 좋은 도움으로</div><h1>기억 노트</h1><p>{assistantName}이 알아 두면 좋을 정보를 알려 주세요.</p></div><button className="btn btn-primary" onClick={()=>setMemoryModal(true)}><Plus size={17}/>기억 추가</button></div><div className="info-banner"><NotebookPen size={20}/><span>저장한 기억은 AI에게 대화의 배경으로 전달돼요.<br/><small>업무 방식, 자주 쓰는 표현, 선호하는 답변 형식을 적어 보세요.</small></span></div>{data.memories.length===0?<div className="empty-state"><NotebookPen size={36}/><h3>당신을 조금 더 알고 싶어요</h3><p>“나는 영업팀에서 일하고 있어.”<br/>“보고서는 핵심부터 짧게 정리해 줘.”</p><button className="btn btn-subtle" onClick={()=>{setMemoryText('보고서는 핵심부터 짧게 정리해 줘.');setMemoryModal(true)}}>첫 기억 남기기</button></div>:<div className="memory-grid">{data.memories.map((m:any)=><div className="card memory-card" key={m.id}><NotebookPen size={20}/><p>{m.content}</p><div><span>{new Date(m.createdAt).toLocaleDateString('ko-KR')}</span><button className="icon-btn" aria-label="기억 삭제" onClick={async()=>{try{await mutate('deleteMemory',{id:m.id})}catch(e:any){notify(e.message)}}}><Trash2 size={16}/></button></div></div>)}</div>}</>}
  </>:undefined}/>
  <main className={'main-area agent-panel '+(view==='chat'?'chat-area':'')}>
   <header className="agent-head">
    <div className="cosmic-tabs"><button className="icon-btn mobile-menu" aria-label="한평생 오피스 메뉴 열기" onClick={()=>setDrawer(true)}><Menu size={22}/></button>{menu.map(item=><button key={item.id} className={'cosmic-tab'+(tabActive(item.id)?' active':'')} onClick={()=>navigate(item.id)} aria-current={tabActive(item.id)?'page':undefined}><item.icon size={18} strokeWidth={tabActive(item.id)?2.3:1.9}/><span>{item.id==='settings'?`나의 ${assistantName}`:item.name}</span></button>)}</div>
    <div className="agent-chips">
     <button className={'agent-chip'+(view==='tasks'?' active':'')} onClick={()=>{navigate('tasks');setTaskTab('tasks')}}><Clock3 size={13}/>예약 작업{data.tasks.length>0&&<b>{data.tasks.length}</b>}</button>
     <button className={'agent-chip'+(view==='memories'?' active':'')} onClick={()=>navigate('memories')}><NotebookPen size={13}/>기억 노트</button>
     <button className={'agent-chip'+(view==='connections'?' active':'')} onClick={()=>navigate('connections')}><Link2 size={13}/>연결창고{data.connections.filter((c:any)=>c.status==='connected'&&c.enabled).length>0&&<b>{data.connections.filter((c:any)=>c.status==='connected'&&c.enabled).length}</b>}</button>
     <div className="history-wrap"><button className="agent-history-btn" aria-expanded={historyOpen} onClick={()=>setHistoryOpen(!historyOpen)}>최근 대화<ChevronDown size={13}/></button>
      {historyOpen&&<><button className="popover-scrim" aria-label="최근 대화 닫기" onClick={()=>setHistoryOpen(false)}/><div className="history-pop">
       <div className="history-head"><span>최근 대화</span><button className="icon-btn" aria-label="대화 검색" onClick={()=>setSearching(!searching)}><Search size={16}/></button></div>
       {searching&&<div className="history-search"><Search size={15}/><input autoFocus placeholder="대화 검색" value={search} onChange={e=>setSearch(e.target.value)}/></div>}
       <div className="conversation-list">{data.conversations.filter((c:any)=>c.title.toLowerCase().includes(search.toLowerCase())).map((c:any)=><div className={'history-item '+(current===c.id&&view==='chat'?'selected':'')} key={c.id}><button onClick={()=>{setCurrent(c.id);setOptimistic(null);setProvider('auto');setModel('');navigate('chat');setHistoryOpen(false)}}><MessageCircle size={15}/><span>{c.title}</span></button><button className="delete-conv icon-btn" aria-label={c.title+' 삭제'} onClick={async()=>{if(!confirm('이 대화를 삭제할까요?'))return;try{await mutate('deleteConversation',{id:c.id});if(current===c.id)setCurrent(null)}catch(e:any){notify(e.message)}}}><Trash2 size={14}/></button></div>)}{data.conversations.length===0&&<p className="history-empty">새로운 대화를 시작해 보세요.<br/>함께한 이야기가 여기에 쌓여요.</p>}</div>
      </div></>}
     </div>
     <button className="agent-new" aria-label="새로운 대화" title="새로운 대화 (⌘K)" onClick={newChat}><Plus size={15}/></button>
    </div>
   </header>
   {error&&<div className="connection-error"><span>{error}</span><button onClick={()=>reload()}>다시 시도</button><a href="/signin-with-chatgpt?return_to=/" target="_top">로그인</a></div>}
   {view==='explore'?<CatalogPanel onStart={startCatalogTask} disabled={loading||sending}/>:view!=='chat'?<div className="agent-page">
    {view==='contacts'&&<ContactsPage data={data} mutate={mutate} notify={notify} onFull={openFull} onPrompt={prompt}/>}
    {view==='library'&&<LibraryPage data={data} mutate={mutate} notify={notify} onFull={openFull}/>}
    {view==='settings'&&<SettingsPage data={data} mutate={mutate} notify={notify} onFull={openFull} assistantName={assistantName} isAuto={isAuto} onAuto={()=>{setProvider('auto');setModel('')}} onProvider={id=>{const p=data.providers.find((x:any)=>x.id===id);if(!p?.connected){connect();return}setProvider(id);setModel(p.model||'');setView('chat');setModelOpen(true)}}/>}
    {view==='tasks'&&<TasksPage data={data} mutate={mutate} notify={notify} onFull={openFull}/>}
    {view==='memories'&&<MemoriesPage data={data} mutate={mutate} notify={notify} onFull={openFull} assistantName={assistantName}/>}
    {view==='connections'&&<ConnectionsPage data={data} mutate={mutate} notify={notify} onFull={openFull} onConnection={(serviceId,connectionId)=>setConnectionAction({serviceId,connectionId})}/>}
   </div>:<>
   <div className="chat-viewport">
    <button className="agent-status" onClick={()=>{navigate('tasks');setTaskTab('activity')}} aria-label={assistantName+'이 한 일 보기'}><span className="agent-status-face"><Mascot size={sending?36:30} thinking={sending}/></span><span className="agent-status-tag"><b>{assistantName}</b><small>{sending?'일하는 중':'대기 중'}</small></span></button>
    <div className={'chat-scroll '+(!messages.length&&!optimistic?'is-empty':'')} onScroll={e=>{const el=e.currentTarget;followBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<120;}}>
    {!messages.length&&!optimistic?<div className="welcome"><div className="welcome-label"><span/>한평생의 새로운 업무 파트너</div><div className="welcome-avatar"><Mascot size={150} variant="full"/><span className="sparkle sparkle-one">✧</span><span className="sparkle sparkle-two">✦</span></div><h1>복잡한 일은 가볍게,<br/><span>{assistantName}에게 맡겨보세요.</span></h1><p>자료 정리부터 아이디어까지.<br className="mobile-br"/> 당신의 일에, 조금 더 여유를.</p><div className="prompt-grid">{[{icon:'📊',tag:'매출 · 데이터',title:'숫자 속 인사이트 찾기',text:'이번 달 매출 데이터를 분석하려고 해. 파일을 올리면 매출 추이, 담당자별 성과, 개선할 점을 정리해 줘. 우선 어떤 데이터가 필요한지 알려 줘.'},{icon:'📝',tag:'문서 · 정리',title:'회의록, 깔끔하게 정리',text:'회의 메모를 정리해 줘. 핵심 논의, 결정 사항, 담당자별 할 일, 마감일로 구분해 줘. 지금부터 회의 내용을 보내줄게.'},{icon:'💡',tag:'마케팅 · 기획',title:'다음 광고의 아이디어',text:'40~60대 대상 사회복지사 교육 광고를 기획하고 있어. 유튜브 브이로그 협찬에 자연스럽게 녹일 수 있는 콘텐츠 아이디어 5개를 제안해 줘.'},{icon:'💬',tag:'상담 · 영업',title:'마음이 통하는 상담 문구',text:'사회복지사 자격증 과정에 관심 있는 고객에게 보낼 첫 상담 메시지를 작성해 줘. 부담을 주지 않으면서 최종 학력과 관심 분야를 자연스럽게 물어보는 따뜻한 문구로 써 줘.'}].map((p,i)=><button className="prompt-card" key={i} onClick={()=>prompt(p.text)}><span className="prompt-emoji">{p.icon}</span><span className="prompt-tag">{p.tag}</span><b>{p.title}</b><span className="prompt-plus"><Plus size={16}/></span></button>)}</div><button className="explore-link" onClick={()=>navigate('explore')}>어떤 일을 맡길 수 있나요?<ChevronRight size={15}/></button></div>:<div className="message-list"><div className="conversation-date">{new Date().toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'long'})}</div>{[...messages,...(optimistic?[optimistic]:[])].map((m:any,i)=><div className={'message-row '+m.role} key={m.id||i}>{m.role==='assistant'&&<div className="message-avatar"><Mascot size={40}/></div>}<div className="message-content">{m.role==='assistant'&&<div className="message-author">{assistantName}</div>}{m.role==='assistant'?<><AssistantBubbles text={m.content} reveal={justReceived?.id===m.id} initialVisible={justReceived&&justReceived.id===m.id?justReceived.from:undefined} onReveal={(count,complete)=>{if(followBottom.current)bottom.current?.scrollIntoView({behavior:'instant'});if(complete&&justReceived?.id===m.id)setJustReceived(null);}}/>{m.browserSetup&&<div className="browser-work-controls"><button type="button" onClick={()=>navigate('connections')}>브라우저 업무 설정</button></div>}{Array.isArray(m.artifacts)&&m.artifacts.filter((file:any)=>typeof file?.fileId==='string'&&/^[0-9a-f-]{36}$/i.test(file.fileId)).map((file:any)=><a className="chat-artifact" key={file.fileId} href={'/api/files/'+file.fileId} download><FileText size={18}/><span>{file.name}</span><Download size={16}/></a>)}{m.browserJobId&&<BrowserWorkJob id={m.browserJobId}/>}<ChatSources sources={m.sources} searchSuggestionsHtml={m.searchSuggestionsHtml}/><ChatWorkCard progress={m.progress||[]} active={false}/></>:<div className="message-bubble"><Markdown text={m.content}/>{m.attachments?.length>0&&<div className="message-files">{m.attachments.map((f:any,i:number)=><span key={i}><Paperclip size={14}/>{typeof f==='string'?(data.files.find((a:any)=>a.id===f)?.name||'첨부 파일'):f.name||'첨부 파일'}</span>)}</div>}</div>}{m.role==='assistant'&&actionsForMessage(m,i).filter((a:any)=>a.type==='connect_service').map((a:any,j:number)=><ChatServiceCard key={a.serviceId||j} action={a} connections={data.connections} disabled={sending} onConnect={()=>openConnection(a,m)}/>)}{m.role==='assistant'&&<div className="message-actions"><button className="icon-btn" aria-label="답변 복사" onClick={()=>navigator.clipboard.writeText(m.content).then(()=>notify('답변을 복사했어요.')).catch(()=>notify('클립보드 접근을 허용해 주세요.'))}><Copy size={15}/></button><button className="icon-btn" aria-label="보관함에 저장" onClick={()=>saveMessage(m)}><Download size={15}/></button><button className="icon-btn" aria-label="답변 읽어주기" onClick={()=>speak(m.content)}><Volume2 size={16}/></button></div>}</div></div>)}{sending&&<div className="message-row assistant"><div className="message-avatar"><Mascot size={40} thinking/></div><div className="message-content streaming-message"><div className="message-author">{assistantName}</div>{!streamText&&streamProgress.find((p:any)=>p.phase==='started'&&p.serviceId)?.text&&<AssistantBubbles text={streamProgress.find((p:any)=>p.phase==='started'&&p.serviceId).text}/>}<AssistantBubbles text={streamText} streaming onReveal={(count)=>{streamVisible.current=count;if(followBottom.current)bottom.current?.scrollIntoView({behavior:'instant'});}}/><ChatWorkCard progress={streamProgress} active request={optimistic?.content}/>{!streamText&&!streamProgress.some((p:any)=>p.task)&&<TypingBubble/>}</div></div>}<div ref={bottom}/></div>}
    </div>
   </div>
   <div className="composer-wrap"><div className={'composer '+(listening?'listening':'')}>
    {attachments.length>0&&<div className="attachments">{attachments.map(id=><span key={id}><FileText size={15}/>{data.files.find((f:any)=>f.id===id)?.name||'파일'}<button aria-label="첨부 취소" onClick={()=>setAttachments(a=>a.filter(x=>x!==id))}><X size={13}/></button></span>)}</div>}
    <textarea ref={input} rows={1} aria-label="메시지 입력" placeholder={listening?'듣고 있어요...':'메시지를 보내거나, 하고 싶은 일을 말해 주세요'} value={draft} onChange={e=>{setDraft(e.target.value);e.target.style.height='auto';e.target.style.height=Math.min(e.target.scrollHeight,150)+'px'}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
    <div className="composer-tools"><div className="composer-left"><button className={'icon-btn '+(attachOpen?'selected':'')} aria-label="파일 첨부" onClick={()=>setAttachOpen(!attachOpen)}><Plus size={24}/></button><span className="composer-hint">무엇이든 편하게 맡겨 주세요</span>{attachOpen&&<div className="attachment-menu"><button onClick={()=>fileInput.current?.click()}><Paperclip size={18}/>내 기기에서 파일 첨부</button><p>PDF · 엑셀 · 워드 · 이미지, 최대 5MB</p>{data.files.slice(0,4).map((f:any)=><button key={f.id} onClick={()=>{setAttachments(a=>Array.from(new Set([...a,f.id])).slice(0,4));setAttachOpen(false)}}><FileText size={16}/><span>{f.name}</span></button>)}</div>}</div><div className="composer-right"><div className="model-wrap"><button className={'model-pill compact '+(provider?'has-model':'')} onClick={()=>setModelOpen(!modelOpen)} title={isAuto?(connectedCount?'업무에 맞는 AI 자동 선택':'API 키 연결 후 자동 선택'):model||'수동 모델 선택'}><span className={'provider-symbol '+provider}>{isAuto?<Sparkles size={13}/>:<ProviderMark provider={provider}/>}</span><span>{isAuto?'자동 선택':pname[provider]}</span><ChevronDown size={13}/></button>{modelOpen&&<><button className="popover-scrim" aria-label="모델 메뉴 닫기" onClick={()=>setModelOpen(false)}/><div className="model-menu"><b>AI 선택 방식</b><p>연결된 AI {connectedCount}개 · 업무에 맞게 선택해요.</p><button className={'auto-model-option '+(isAuto?'active':'')} onClick={()=>{setProvider('auto');setModel('');setModelOpen(false)}}><span className="provider-symbol auto"><Sparkles size={16}/></span><span><strong>자동 선택</strong><small>업무와 첨부 자료에 맞춰 모델 선택</small></span>{isAuto&&<Check size={17}/>}</button><div className="manual-model-caption">직접 선택하기</div>{['openai','anthropic','google'].map(id=>{const p=data.providers.find((p:any)=>p.id===id);return <div className="provider-option" key={id}><button onClick={()=>{if(!p?.connected){connect();return}setProvider(id);setModel(p.model||'')}}><span className={'provider-symbol '+id}><ProviderMark provider={id}/></span><strong>{pname[id]}</strong>{p?.connected?<span className="connected-label">연결됨</span>:<span>연결하기</span>}{provider===id&&<Check size={16}/>}</button>{p?.connected&&provider===id&&<select aria-label="수동 AI 모델 선택" value={model} onChange={e=>{setModel(e.target.value);if(e.target.value)setModelOpen(false)}}><option value="">수동으로 사용할 모델 선택</option>{(p.models?.length?p.models:[{id:p.model,name:p.model}]).filter((m:any)=>m.id).map((m:any)=><option key={m.id} value={m.id}>{m.name||m.id}</option>)}</select>}</div>})}<button className="btn btn-subtle full-width" onClick={connect}><Settings2 size={16}/>API 연결 관리</button></div></>}</div><button className={'icon-btn '+(listening?'recording':'')} aria-label="음성 입력" onClick={startVoice}><Mic size={21}/></button><button className="send-button" aria-label={draft.trim()?'메시지 보내기':'음성 대화 안내'} disabled={sending} onClick={()=>draft.trim()?send():setVoiceOpen(true)}>{sending?<Loader2 className="spin" size={21}/>:draft.trim()?<ArrowUp size={23}/>:<Volume2 size={21}/>}</button></div></div>
   </div><div className="composer-note"><ShieldCheck size={12}/><span>중요한 정보는 한 번 더 확인해 주세요.</span><span className="keyboard-note">Enter 전송 · Shift + Enter 줄바꿈</span></div></div>
   </>}
   <nav className="bottom-nav">{renderNav(true)}</nav>
  </main>
  {connectionAction&&(connectionAction.serviceId==='naver-mail'&&(!connectionAction.connectionId||data.connections.find((c:any)=>c.id===connectionAction.connectionId)?.protocol==='naver-mail')?<NaverMailDialog data={data} mutate={mutate} notify={notify} connectionId={connectionAction.connectionId} resumeLabel={connectionAction.text?'이어서 확인하기':undefined} onClose={()=>setConnectionAction(null)} onConnected={resumeConnection}/>:<ConnectionsPanel data={data} mutate={mutate} notify={notify} initialServiceId={connectionAction.serviceId} connectionId={connectionAction.connectionId} dialogOnly onClose={()=>setConnectionAction(null)} onConnected={resumeConnection}/>)}
  <input type="file" ref={fileInput} multiple hidden onChange={e=>upload(e.target.files)}/>
  {toast&&<div role="status" className="toast"><Check size={17}/><span>{toast}</span><button className="icon-btn" onClick={()=>setToast('')} aria-label="알림 닫기"><X size={15}/></button></div>}
  {memoryModal&&<div className="modal-backdrop" onClick={()=>setMemoryModal(false)}><div className="modal" role="dialog" aria-modal="true" aria-label="기억 추가" onClick={e=>e.stopPropagation()}><div className="dialog-head"><h2>기억해 둘게요</h2><button className="icon-btn" onClick={()=>setMemoryModal(false)} aria-label="닫기"><X size={21}/></button></div><p className="muted">다음 대화에서도 참고할 수 있는 나만의 업무 맥락</p><textarea className="field" rows={5} placeholder="예: 나는 한평생 영업팀에서 일해. 고객에게 보낼 문구는 따뜻하고 간결하게 써 줘." value={memoryText} onChange={e=>setMemoryText(e.target.value)} maxLength={4000}/><button className="btn btn-primary full-width" disabled={!memoryText.trim()} onClick={async()=>{try{await mutate('saveMemory',{content:memoryText});setMemoryModal(false);setMemoryText('');notify('기억 노트에 저장했어요.')}catch(e:any){notify(e.message)}}}>기억 저장하기</button></div></div>}
  {voiceOpen&&<div className="modal-backdrop" onClick={()=>setVoiceOpen(false)}><div className="modal voice-modal" role="dialog" aria-modal="true" aria-label="음성으로 대화하기" onClick={e=>e.stopPropagation()}><button className="icon-btn modal-close" onClick={()=>setVoiceOpen(false)} aria-label="닫기"><X size={21}/></button><Mascot size={105}/><h2>말로도 편하게 맡겨 주세요</h2><p>음성으로 입력하고, 답변을 소리로 들을 수 있어요.<br/>외부 전화 발신은 아직 연결되어 있지 않아요.</p><button className="btn btn-primary" onClick={startVoice}><Mic size={18}/>음성 입력 시작</button><small>브라우저의 마이크 권한이 필요해요.</small></div></div>}
 </div>
}
