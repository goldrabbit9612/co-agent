/** Public research planning. No model call, credentials, or assistant instructions enter state. */
export type ResearchState = {
 kind:'practicum'|'public';
 request:string;
 region?:string;
 schedule?:'weekdays'|'weekends'|'any';
 date?:string;
 dateMeaning?:'seminar'|'placement'|'unspecified';
 clarified:boolean;
 awaiting:'region'|'schedule'|null;
};
export type ResearchContext = {messages?:{role:string;content:string}[];state?:ResearchState|null};
export type ResearchPlan = {action:'none'|'clarify'|'search';query?:string;question?:string;state:ResearchState|null};

const practicum=/(?:사회\s*복지(?:사)?.{0,35}실습|현장\s*실습|실습처|실습\s*(?:기관|자리|할\s*곳))/;
const findIntent=/(?:찾아\s*(?:줘|주|봐|보|줄|야|달|요|$)|구해\s*(?:줘|주|봐|줄|달)|구할\s*(?:수|곳)|알아\s*봐|알아\s*보|검색|조사|추천\s*(?:해|하|좀)|비교\s*(?:해|하|조사))/i;
const howTo=/(?:어떻게|방법|요령|하는\s*법|찾는\s*법).{0,20}(?:찾|구하|검색|알려|설명)|(?:찾|구하|검색).{0,10}(?:방법|요령|하는\s*법|찾는\s*법)/;
const skipQuestion=/(?:됐고|묻지\s*말|질문\s*(?:그만|없이|하지)|그냥|일단|빨리|알아서).{0,30}(?:찾|검색|조사|진행|해|해줘)|(?:바로|계속|이어서|더)\s*(?:찾|검색|조사|진행)/;
const cancelIntent=/^(?:그만|취소|멈춰|중단|됐어|나중에|고마워|감사|수고|안녕)/;

function publicRequest(input:string):string {
 return input.replace(/https?:\/\/\S+/gi,'').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'')
  .replace(/(?:\+?82[-\s]?)?0?1[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,'')
  .replace(/(?:비밀번호|password|토큰|token|api[_\s-]?key)\s*[:=]\s*\S+/gi,'')
  .replace(/\s+/g,' ').trim().slice(0,700);
}
function privateCafeTask(input:string):boolean {
 return /(?:카페|게시글|게시판)/.test(input)&&/(?:내가\s*가입|가입한|회원\s*전용|비공개|(?:글|댓글)\s*(?:써|올려)|가입해|탈퇴해)/.test(input);
}
function privateTask(input:string):boolean {
 if(privateCafeTask(input))return true;
 if(/(?:한평생\s*오피스|사내|내부\s*(?:문서|자료|시스템)|우리\s*(?:회사|팀)의?\s*(?:매출|문서|자료|고객)|내\s*(?:메일|일정|계정|문서|드라이브|고객|직원)|받은\s*(?:편지|메일)|읽지\s*않은\s*메일|계좌|주민등록|비밀번호|로그인|API\s*키|인증정보)/i.test(input))return true;
 if(/(?:보관함|기억\s*노트|내\s*(?:파일|자료|연락처)|(?:아까|전에|방금|내가|우리).{0,15}(?:올린|올렸|보낸|저장|첨부|업로드)|(?:저장|첨부|업로드)(?:한|된|해\s*둔|해\s*놓은)?\s*(?:파일|자료|문서|연락처|기록|메모)|(?:고객|직원|문의)\s*(?:DB|디비|명단|기록|자료))/i.test(input))return true;
 return /(?:네이버\s*메일|gmail|아웃룩|outlook|구글\s*드라이브|google\s*drive|캘린더|slack|슬랙|노션|notion)/i.test(input)
  && !/(?:공식\s*문서|사용법|설정\s*방법|연동\s*방법|요금|가격|장단점)/.test(input);
}
const regionNames='서울특별시|서울|부산광역시|부산|대구광역시|대구|인천광역시|인천|광주광역시|광주|대전광역시|대전|울산광역시|울산|세종특별자치시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충청남도|충북|충남|전북특별자치도|전라북도|전라남도|전북|전남|경상북도|경상남도|경북|경남|제주특별자치도|제주도|제주|의정부|강릉|수원|성남|고양|용인|부천|안산|안양|남양주|화성|평택|시흥|파주|김포|광명|군포|하남|오산|이천|안성|양주|구리|포천|의왕|여주|동두천|과천|가평|양평|연천|춘천|원주|동해|태백|속초|삼척|홍천|횡성|영월|평창|정선|철원|화천|양구|인제|고성|양양|청주|충주|제천|천안|공주|보령|아산|서산|논산|계룡|당진|전주|군산|익산|정읍|남원|김제|목포|여수|순천|나주|광양|포항|경주|김천|안동|구미|영주|영천|상주|문경|경산|창원|진주|통영|사천|김해|밀양|거제|양산|서귀포';
function regionOf(input:string):string|undefined {
 const matches=[...input.matchAll(new RegExp(`(?:${regionNames})(?:시|군)?(?:\\s*[가-힣]{1,5}(?:구|동))?`,'g'))].map(m=>({text:m[0],at:m.index!}));
 const local=[...input.matchAll(/([가-힣]{2,6}(?:구|군))(?:에서|에|로|쪽|근처|\s|[.!?,]|$)/g)]
  .filter(m=>!['친구','요구','연구','도구'].includes(m[1])).map(m=>({text:m[1],at:m.index!}));
 const all=[...matches,...local].sort((a,b)=>a.at-b.at);
 if(!all.length)return undefined;
 // "인천 말고 강릉" and similar corrections use the newest explicit location.
 const correction=input.search(/말고|대신|아니라|아니고|제외/);
 const chosen=correction>=0?all.filter(m=>m.at>correction):all;
 const items=chosen.length?chosen:all;
 // Retain city + district, while avoiding duplicate nested matches.
 return items.filter((m,i)=>!items.some((other,j)=>j<i&&m.at>=other.at&&m.at<other.at+other.text.length)).map(m=>m.text.trim()).join(' ').slice(0,60)||undefined;
}
function scheduleOf(input:string):ResearchState['schedule'] {
 if(/(?:평일.{0,15}주말|주말.{0,15}평일).{0,15}(?:모두|둘\s*다|상관없|아무)|요일.{0,10}상관없|아무\s*요일|언제든/.test(input))return 'any';
 if(/평일.{0,8}(?:안\s*돼|안\s*되|불가|못|어려)/.test(input))return 'weekends';
 if(/주말.{0,8}(?:안\s*돼|안\s*되|불가|못|어려)/.test(input))return 'weekdays';
 if(/주말.{0,12}(?:말고|아니라|아니고|제외).{0,12}평일/.test(input))return 'weekdays';
 if(/평일.{0,12}(?:말고|아니라|아니고|제외).{0,12}주말/.test(input))return 'weekends';
 if(/주말|토요일|일요일|토[·ㆍ/\s]?일/.test(input))return 'weekends';
 if(/평일|주중|월요일|화요일|수요일|목요일|금요일/.test(input))return 'weekdays';
 return undefined;
}
function dateOf(input:string):string|undefined {
 return input.match(/(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일(?:\s*(?:부터|이후|까지|전|쯤))?|(?:\d{4}[./-])?\d{1,2}[./-]\d{1,2}(?:일)?(?:\s*(?:부터|이후|까지|전|쯤))?/)?.[0];
}
function updateConditions(state:ResearchState,input:string):ResearchState {
 const region=regionOf(input),schedule=scheduleOf(input),date=dateOf(input);
 const meaning:ResearchState['dateMeaning']=/세미나\s*(?:시작|개강)|세미나.{0,15}\d/.test(input)?'seminar':/(?:현장실습|실습\s*시작|나갈|나가야|출근)/.test(input)?'placement':undefined;
 return {...state,...(region?{region}:{}),...(schedule?{schedule}:{}),...(date?{date,dateMeaning:meaning||(/세미나/.test(input)?'seminar':'unspecified')}:meaning&&state.date?{dateMeaning:meaning}:{})};
}
function fresh(input:string,kind:ResearchState['kind']):ResearchState {
 return updateConditions({kind,request:publicRequest(input),clarified:false,awaiting:null},input);
}
function restored(value:unknown):ResearchState|null {
 if(!value||typeof value!=='object')return null;
 const s=value as ResearchState;
 if(!['practicum','public'].includes(s.kind)||typeof s.request!=='string'||!s.request.trim()||privateTask(s.request))return null;
 return {kind:s.kind,request:publicRequest(s.request),...(typeof s.region==='string'?{region:s.region.slice(0,60)}:{}),...(['weekdays','weekends','any'].includes(s.schedule||'')?{schedule:s.schedule}:{}),...(typeof s.date==='string'?{date:s.date.slice(0,60)}:{}),...(['seminar','placement','unspecified'].includes(s.dateMeaning||'')?{dateMeaning:s.dateMeaning}:{}),clarified:s.clarified===true,awaiting:s.awaiting==='region'||s.awaiting==='schedule'?s.awaiting:null};
}
function explicitResearch(input:string):boolean {
 return findIntent.test(input)||(practicum.test(input)&&/(?:필요|못\s*구|구하|구했|가능한\s*곳)/.test(input));
}
const naverCafe=/(?:맘\s*카페|(?:네이버|naver)\s*(?:의\s*)?카페)/i;
const naverPublicCorrection=/(?:네이버|naver).{0,12}(?:계정\s*)?연결\s*없(?:이|어도).{0,20}(?:찾|검색|조사)/i;

export function isPublicNaverResearch(input:string):boolean {
 if(cancelIntent.test(input)||howTo.test(input)||privateTask(input))return false;
 return (naverCafe.test(input)&&explicitResearch(input))||naverPublicCorrection.test(input);
}

function refineNaverSearch(previous:ResearchState|null,input:string):ResearchState {
 const scope=naverCafe.test(input)?publicRequest(input):'네이버 맘카페 공개 게시글에서 찾아줘';
 if(previous?.kind==='practicum'&&!practicum.test(input)){
  return {...previous,request:publicRequest(previous.request+' '+scope),awaiting:null};
 }
 return fresh(scope,practicum.test(input)?'practicum':'public');
}

function conditionReply(input:string,state:ResearchState):boolean {
 if(input.length>180||privateTask(input)||cancelIntent.test(input))return false;
 // Only objectless commands continue a pending task. A new object starts a new task.
 if(/^(?:(?:됐고|그냥|일단|빨리|알아서|바로|계속|이어서|더|질문\s*(?:그만|없이|하지\s*말고)|묻지\s*말고)\s*)+(?:찾아\s*(?:줘|봐|주세요)|검색해\s*줘|조사해\s*줘|진행해\s*줘|해\s*줘)[.!\s]*$/.test(input))return true;
 if(explicitResearch(input))return false;
 if(/^(?:몰라(?:요)?|모르겠(?:어|어요)|아직\s*(?:몰라|모르겠어|정하지\s*않았어)|상관없(?:어|어요)|아무(?:데나|때나)|없어(?:요)?|네|응|예)[.!\s]*$/.test(input))return true;
 const region=regionOf(input),date=dateOf(input);
 if(!region&&!date&&!scheduleOf(input)&&!/세미나\s*시작|현장실습\s*(?:기간|시작)/.test(input))return false;
 // Reject unrelated sentences that happen to contain a weekday or date.
 let rest=input;
 if(region)for(const part of region.split(/\s+/))rest=rest.replaceAll(part,'');
 if(date)rest=rest.replace(date,'');
 rest=rest.replace(/(?:사회복지|현장실습|실습|세미나|시작일|시작|기간|평일|주말|주중|토요일|일요일|월요일|화요일|수요일|목요일|금요일|토[·ㆍ/]일|요일|가능|괜찮|좋겠|좋|원해|원하|상관없|모두|둘\s*다|아무|언제든|말고|아니라|아니고|대신|근처|살고|살아|있어|해줘|부탁|할\s*수|했으면|이었으면|나갈|나가야|출근|안\s*돼|안\s*되|못|불가|어려)/g,'');
 return /^(?:(?:저는|나는|제가|내가|로|으로|에서|에|쪽|이야|이요|예요|이에요|입니다|부터|이후|까지|전|쯤|만|요|해|어|면|이면|도|는|은|을|를|가|고|데|겠|이|했|수)|[.!?,\s])*$/.test(rest);
}
/** Existing conversations can resume without keeping any generated assistant text. */
function migrate(messages:ResearchContext['messages']):ResearchState|null {
 let candidate:ResearchState|null=null;
 for(const message of (messages||[]).slice(-16)){
  const content=typeof message.content==='string'?message.content.slice(0,2000):'';
  if(message.role==='user'){
   if(!privateTask(content)&&!howTo.test(content)&&practicum.test(content)&&explicitResearch(content))candidate=fresh(content,'practicum');
   else if(candidate&&isPublicNaverResearch(content))candidate=refineNaverSearch(candidate,content);
   else if(candidate&&conditionReply(content,candidate))candidate=updateConditions({...candidate,awaiting:null},content);
   else candidate=null;
  }else if(message.role==='assistant'&&candidate&&/[?？]|(?:어느|언제|평일|주말|기간).{0,60}(?:알려|인가요|가능하|정해져)/.test(content)){
   const current=candidate as ResearchState;
   candidate={...current,clarified:true,awaiting:!current.region?'region':!current.schedule?'schedule':null};
  }
 }
 return candidate;
}
function queryFor(state:ResearchState):string {
 const isPracticum=state.kind==='practicum';
 const day=state.schedule==='weekdays'?'평일':state.schedule==='weekends'?'주말':state.schedule==='any'?'평일 또는 주말':'';
 const date=state.date?`${state.date}${isPracticum?(state.dateMeaning==='seminar'?' 세미나 시작 (현장실습 시작일 미확정)':state.dateMeaning==='placement'?' 현장실습 시작 희망':''):''}`:'';
 // Preserve other user criteria (budget, institution type, exhaustive research).
 // Locations/days/dates are emitted from current state, so corrections win.
 let criteria=state.request.replace(new RegExp(`(?:${regionNames})(?:시|군)?(?:\\s*[가-힣]{1,5}(?:구|동))?`,'g'),' ')
  .replace(/(?:평일|주말|주중|월요일|화요일|수요일|목요일|금요일|토요일|일요일|토[·ㆍ/]일)/g,' ')
  .replace(/(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일(?:\s*(?:부터|이후|까지|전|쯤))?|(?:\d{4}[./-])?\d{1,2}[./-]\d{1,2}(?:일)?(?:\s*(?:부터|이후|까지|전|쯤))?/g,' ')
  .replace(/\s+/g,' ').trim();
 if(isPracticum)criteria=criteria.replace(/(?:세미나\s*(?:시작일|시작|개강)|현장실습\s*시작일)/g,'');
 return [state.region||'',isPracticum?'사회복지 현장실습 실습생 모집 공고 선정 기관':'',day,date,criteria].filter(Boolean).join(' ').slice(0,1000);
}

export function planResearch(input:string,context:ResearchContext={}):ResearchPlan {
 const value=input.trim();
 if(!value||privateTask(value)||cancelIntent.test(value)||howTo.test(value))return {action:'none',state:null};
 const previous=restored(context.state)||migrate(context.messages);
 let state:ResearchState|null=null;
 if(isPublicNaverResearch(value)){
  if(naverPublicCorrection.test(value)&&!previous)return {action:'none',state:null};
  state=refineNaverSearch(previous,value);
 }else if(practicum.test(value)&&explicitResearch(value)){
  state=fresh(value,'practicum');
  // A repeat request to the same ongoing task must not restart a question loop.
  if(previous?.kind==='practicum')state=updateConditions({...previous,request:publicRequest(`${previous.request} ${state.request}`),awaiting:null},value);
 }else if(previous&&conditionReply(value,previous))state=updateConditions({...previous,awaiting:null},value);
 else if(explicitResearch(value))state=fresh(value,'public');
 if(!state)return {action:'none',state:null};
 if(state.kind==='practicum'&&!state.clarified&&!skipQuestion.test(value)){
  if(!state.region&&!isPublicNaverResearch(value)){
   return {action:'clarify',question:'어느 지역에서 실습할 곳을 찾으세요?',state:{...state,clarified:true,awaiting:'region'}};
  }
 }
 return {action:'search',query:queryFor(state),state:{...state,awaiting:null}};
}
