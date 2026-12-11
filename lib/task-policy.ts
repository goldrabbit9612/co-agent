/** Local execution policy: no model call is spent deciding how much work to do. */
export type ExecutionTier = 'quick' | 'standard' | 'deep';
export type ExecutionBudget = {
 tier: ExecutionTier;
 maxOutputTokens: number;
 maxHistoryMessages: number;
 maxContextChars: number;
 maxToolRounds: number;
 maxToolCalls: number;
};
export type TaskAttachment = {type?:string;name?:string;image?:string;pdf?:string;text?:string;size?:number};

// Each limit is a ceiling, not an instruction to consume the entire allowance.
const BUDGETS: Record<ExecutionTier, Omit<ExecutionBudget,'tier'>> = {
 quick:{maxOutputTokens:800,maxHistoryMessages:8,maxContextChars:8000,maxToolRounds:2,maxToolCalls:2},
 standard:{maxOutputTokens:2200,maxHistoryMessages:16,maxContextChars:24000,maxToolRounds:3,maxToolCalls:5},
 deep:{maxOutputTokens:5000,maxHistoryMessages:24,maxContextChars:48000,maxToolRounds:5,maxToolCalls:8},
};

export function isTaskFollowup(input:string):boolean {
 const value=input.trim();
 if(value.length>180)return false;
 return /^(?:네|넵|응|예|좋아(?:요)?|알겠어(?:요)?|yes|ok|okay)[!.,\s]*$/i.test(value)
  || /(?:그거|그걸|그것|이거|이걸|다시|계속|이어서|앞에서|앞서|말한|더\s*(?:짧|길|자세)|수정해|바꿔)/i.test(value)
  || /^(?:(?:평일|주말|토요일|일요일)(?:만|실습|에|으로|이었으면|이면|가능|좋|원|\s|해|요|돼|도|괜찮|할|수|있|어|겠|는|데|을|를|은|면|했|으면|좋겠어요|\.)*)$/i.test(value)
  || /^(?:(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일|\d{1,2}[./-]\d{1,2})(?:부터|까지|이후|전|쯤|에|시작|가능|이야|이요|요|\s|해|줘|로|부탁|[.!])*$/i.test(value);
}

const deepWork=/(?:심층|정밀|종합|다각도|전수|상세(?:한)?\s*(?:분석|조사|보고서)|근본\s*원인|원인.{0,10}분석|비교.{0,10}분석|통계.{0,8}분석|데이터.{0,8}분석|매출.{0,20}분석|손익.{0,20}분석|재무.{0,10}분석|전환율.{0,15}분석|검증.{0,10}(?:가설|모델)|시뮬레이션|아키텍처|시스템\s*설계|보안.{0,8}(?:감사|취약|분석)|프로그램.{0,10}(?:만들|구현)|(?:코드|소스|앱|서버|기능).{0,12}(?:구현|개발|디버깅)|버그.{0,10}(?:수정|해결)|테스트.{0,10}배포|사업계획서|투자제안서|계약서.{0,12}(?:검토|작성)|\b(?:debug|architecture|comprehensive|in.depth|statistical analysis)\b)/i;
const executionIntent=/(?:찾아|찾아줘|구해|조사|검색|최신|공고|실습처|비교|예약|연결|연동|업로드|다운로드|엑셀|보고서|제안서|기획|조회|확인해|정리해|만들|구현|분석|기억|저장|연락처|메모해|등록|\b(?:search|research|compare|connect|create|schedule|remember|save)\b)/i;
const quickIntent=/(?:^(?:안녕(?:하세요)?|반가워(?:요)?|고마워(?:요)?|감사(?:해|합니다)|수고했어|잘\s*했어)[!.,\s]*$|번역|translate|한\s*줄|한\s*문장|짧게|간단(?:히|하게|한)|뜻(?:이|을|\s)|무슨\s*뜻|맞춤법|오타|문장.{0,8}다듬|몇\s*시|몇\s*일|몇\s*월|요일|\b(?:hello|thanks|hi)\b)/i;

/** Keep task-specific follow-ups at the parent's scope; clear new requests override it. */
export function executionBudget(input:string,previous='',files:TaskAttachment[]=[]):ExecutionBudget {
 const value=input.trim();
 const attachedText=files.reduce((length,file)=>length+(file.text?.length||0),0);
 let tier:ExecutionTier='standard';
 if(deepWork.test(value)||value.length>2500||attachedText>16000||files.length>=3)tier='deep';
 else if(files.length)tier='standard';
 else if(value.length<=1200&&/(?:번역|translate|맞춤법|오타|더\s*짧게|한\s*줄로|문장.{0,8}다듬)/i.test(value)&&!/(?:찾아|조사|검색|연결|연동|구현|분석|예약|기억|저장|연락처|메모|등록)/.test(value))tier='quick';
 else if(isTaskFollowup(value)&&previous.trim())tier=executionBudget(previous,'',[]).tier;
 else if(value.length<=1200&&quickIntent.test(value)&&!executionIntent.test(value))tier='quick';
 // A direct, short explanatory question needs no premium planning or tool budget.
 else if(value.length<=180&&/(?:뭐야|무엇(?:이야|인가|인지)|차이(?:가|는|점)|설명해|알려줘|알려\s*줘|\?$)/.test(value)&&!executionIntent.test(value))tier='quick';
 return {tier,...BUDGETS[tier]};
}
