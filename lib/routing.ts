/**
 * Task-policy routing, not a claim of benchmark superiority. No classifier API call.
 * Family bands based on supported catalogs; relative policy, not dollar-price comparison:
 * https://developers.openai.com/api/docs/models
 * https://platform.claude.com/docs/en/models/overview
 * https://ai.google.dev/gemini-api/docs/models
 * Only model IDs returned by a connected provider are eligible. Unknown families,
 * preview/experimental endpoints, and special-purpose models require manual use.
 */
import {executionBudget,isTaskFollowup,type ExecutionBudget,type ExecutionTier} from './task-policy.ts';
export {executionBudget,type ExecutionBudget,type ExecutionTier} from './task-policy.ts';
export type RoutingProvider = 'openai' | 'anthropic' | 'google';
export type Category = 'coding' | 'analysis' | 'writing' | 'visual' | 'general';
export type Catalog = {id: RoutingProvider; models: {id: string; name?: string; capabilities?: any; line?: string; lifecycle?: string}[]};
export type Routing = {mode:'auto'|'manual'; category:Category; label:string; reason:string; provider:RoutingProvider; model:string; basis:'task-policy'|'user-selection';tier?:ExecutionTier;budget?:ExecutionBudget};
const labels:Record<Category,string> = {coding:'개발·시스템 연동',analysis:'데이터·논리 분석',writing:'문서·글쓰기',visual:'이미지·자료 이해',general:'일반 업무'};
const patterns: [Category, RegExp][] = [
 ['coding', /(?:\b(?:api|mcp|sql|python|javascript|typescript|react|debug|code|coding|webhook|oauth)\b|코딩|개발|소스코드|프로그램.*연결|시스템.*연동|오피스.*연결|버그|코드.*(?:작성|수정|분석)|연동|자동화.*(?:구현|만들))/i],
 ['analysis', /(?:\b(?:math|statistics|analysis|revenue)\b|매출|손익|전환율|등록률|통계|수학|계산|수치|데이터.*분석|재무|확률|논리|추론|원인.*분석|비교.*분석|엑셀.*분석)/i],
 ['writing', /(?:\b(?:write|writing|copywriting|summari[sz]e|translate)\b|문구|글쓰기|작성|초안|요약|번역|회의록|보고서|제안서|기획|콘텐츠|카피|광고|메일|이메일|문서|계약서|읽어)/i],
 ['visual', /(?:\b(?:image|photo|picture|screenshot|vision)\b|이미지|사진|캡처|스크린샷|도표|차트|그림|시각)/i],
];
export function classifyTask(input:string, previous='', files:{type?:string;name?:string;image?:string;pdf?:string}[]=[]):Category {
 const direct=patterns.find(([,pattern])=>pattern.test(input));
 if(direct) return direct[0];
 if(files.some(f=>f.image||f.pdf||/^image\//.test(f.type||'')||f.type==='application/pdf')) return 'visual';
 if(files.some(f=>/\.(xlsx|csv)$/i.test(f.name||''))) return 'analysis';
 if(files.some(f=>/\.(docx|txt|md)$/i.test(f.name||''))) return 'writing';
 // A short follow-up inherits the previous user's task; unrelated new tasks do not.
 if(isTaskFollowup(input)) return patterns.find(([,p])=>p.test(previous))?.[0]||'general';
 return 'general';
}
const preferred:Record<Category,Record<RoutingProvider,number>> = {
 coding:{anthropic:22,openai:15,google:8},analysis:{openai:24,anthropic:14,google:12},
 writing:{anthropic:24,openai:12,google:8},visual:{google:24,openai:15,anthropic:12},
 general:{openai:20,anthropic:15,google:10},
};
function capabilityDisabled(model:any,key:string){const c=model.capabilities?.[key];return c===false||c?.supported===false;}
export function rankModel(provider:RoutingProvider,model:Catalog['models'][number],needsVision:boolean,category:Category):number|null {
 const id=model.id.toLowerCase();
 if(/preview|experimental|\bexp\b|audio|realtime|transcrib|tts|image|embedding|search|codex|cyber|rosalind|robot|live|computer-use|deep-research|^gpt-.*-pro(?:-|$)|thinking-exp|ft:/.test(id))return null;
 if(model.lifecycle && !['active','available','stable'].includes(model.lifecycle))return null;
 if(capabilityDisabled(model,'tool_use')||capabilityDisabled(model,'function_calling'))return null;
 if(needsVision&&(capabilityDisabled(model,'vision')||capabilityDisabled(model,'image_input')))return null;
 let score:number|null=null;
 if(provider==='openai'){
  const current=/^gpt-(\d+)(?:\.(\d+))?-(astra|sol|terra|luna)(?:-\d{4}-\d{2}-\d{2})?$/.exec(id);
  const older=/^gpt-(4o|4\.1|5(?:\.[0-9]+)?)(?:-(mini|nano|pro))?(?:-\d{4}-\d{2}-\d{2})?$/.exec(id);
  if(current && Number(current[1])<=6){const tier:any={astra:100,sol:83,terra:73,luna:52};score=tier[current[3]]+Number(current[1])*2+Number(current[2]||0)/10;}
  else if(older){score=(older[2]==='nano'?42:older[2]==='mini'?55:older[2]==='pro'?93:85)+(older[1].startsWith('5')?8:0)+parseFloat(older[1])/10;}
  else if(!needsVision && /^o[134](?:-mini)?(?:-\d{4}-\d{2}-\d{2})?$/.test(id)){score=id.includes('mini')?54:91;}
 }else if(provider==='anthropic'){
  const current=/^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  const legacy=/^claude-(\d+)(?:-(\d+))?-(opus|sonnet|haiku)(?:-\d{8})?$/.exec(id);
  if(current||legacy){const family=current?.[1]||legacy![3],major=Number(current?.[2]||legacy![1]),minor=Number(current?.[3]||legacy?.[2]||0);if(major>5)return null;const tier:any={fable:category==='analysis'?106:98,opus:102,sonnet:82,haiku:52};score=tier[family]+major+minor/10;}
 }else{
  const next=/^gemini-4-(carbon|neon|hydrogen)(?:-\d{3})?$/.exec(id);
  const older=/^gemini-(2(?:\.\d+)?|3(?:\.\d+)?)-(pro|flash|flash-lite)(?:-\d{3}|-latest)?$/.exec(id);
  if(next){const tier:any={carbon:107,neon:92,hydrogen:75};score=tier[next[1]];}
  else if(older){const tier:any={pro:99,flash:76,'flash-lite':52};score=tier[older[2]]+parseFloat(older[1]);}
 }
 return score===null?null:score+preferred[category][provider];
}
/** Relative resource bands within the known model families, not live price quotes. */
function resourceBand(provider:RoutingProvider,model:string):number {
 const id=model.toLowerCase();
 if(provider==='openai'){
  if(/-nano(?:-|$)/.test(id))return 0;
  if(/-(?:luna|mini)(?:-|$)/.test(id))return 1;
  if(/-(?:terra|sol)(?:-|$)/.test(id))return 2;
  return 3;
 }
 if(provider==='anthropic')return /haiku/.test(id)?1:/sonnet/.test(id)?2:3;
 return /flash-lite/.test(id)?0:/hydrogen/.test(id)?1:/(?:flash|neon)/.test(id)?2:3;
}
function routingScore(provider:RoutingProvider,model:Catalog['models'][number],vision:boolean,category:Category,tier:ExecutionTier):number|null {
 const quality=rankModel(provider,model,vision,category);
 if(quality===null)return null;
 const band=resourceBand(provider,model.id);
 // Deep work prioritizes capability. Quick/standard work first choose an adequate
 // lower-resource family, then use task suitability/quality within that family.
 if(tier==='deep')return quality;
 if(tier==='quick')return quality+preferred[category][provider]*0.5-band*1000;
 const distance=band===2?0:band<2?2-band:(band-2)*2;
 return quality+preferred[category][provider]*0.5-distance*1000;
}
export function selectRoute(catalogs:Catalog[],input:string,previous='',files:any[]=[]):Routing|null {
 const category=classifyTask(input,previous,files);
 const budget=executionBudget(input,previous,files);
 const vision=files.some(f=>f.image||f.pdf||/^image\//.test(f.type||'')||f.type==='application/pdf');
 const candidates=catalogs.flatMap(c=>c.models.map(m=>({provider:c.id,model:m.id,score:routingScore(c.id,m,vision,category,budget.tier)}))).filter(c=>c.score!==null).sort((a,b)=>b.score!-a.score!||a.model.localeCompare(b.model));
 const selected=candidates[0];if(!selected)return null;
 const reasons={quick:'간단한 답변에 맞는 가벼운 모델과 짧은 응답 한도',standard:'일반 업무에 맞는 균형형 모델과 제한된 도구 실행',deep:'복잡한 분석·실행에 맞는 상위 모델과 확장된 작업 한도'};
 return {mode:'auto',category,label:labels[category],reason:`${labels[category]} 요청에 ${reasons[budget.tier]}를 적용했어요.`,provider:selected.provider,model:selected.model,basis:'task-policy',tier:budget.tier,budget};
}
export function manualRoute(provider:RoutingProvider,model:string):Routing{return {mode:'manual',category:'general',label:'직접 선택',reason:'사용자가 직접 선택한 AI와 모델이에요.',provider,model,basis:'user-selection'};}
