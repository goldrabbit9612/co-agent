const SITE='https://jamong-work-ai.yan9612211214412.chatgpt.site';
const validSelector=value=>typeof value==='string'&&value.length>0&&value.length<=300&&!/^(?:html|body|\*|:root)$/i.test(value.trim());
const isSite=sender=>{try{return new URL(sender.url).origin===SITE&&sender.frameId===0;}catch{return false;}};
const isPopup=sender=>sender.url===chrome.runtime.getURL('setup.html');
let busy=false;
void chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
let storageQueue=Promise.resolve();
function serialize(action){const work=storageQueue.then(action);storageQueue=work.catch(()=>{});return work;}
function recipeEffect(recipe){return recipe.steps.length?'write':'read';}
async function sync(){
 return serialize(async()=>{
  const {deviceId,recipes=[]}=await chrome.storage.local.get(['deviceId','recipes']);
  if(!deviceId){
   const former=crypto.randomUUID();
   await chrome.storage.local.set({deviceId:former});
   return {deviceId:former,recipes:[]};
  }
  const live=[];
  for(const recipe of recipes){
   try{
    if(await chrome.permissions.contains({origins:[recipe.origin+'/*']}))live.push(recipe);
   }catch{}
  }
  return {deviceId,recipes:live.map(({id,revision,name,aliases,effect})=>({id,revision,name,aliases,effect}))};
 });
}
async function register(candidate){
 const {name,aliases,origin,path,tabId,steps,resultSelector,readySelector}=candidate??{};
 const validSteps=Array.isArray(steps)&&steps.length<=12&&steps.every(step=>step&&validSelector(step.selector)&&
  (step.type==='click'||step.type==='fill'&&typeof step.value==='string'&&step.value.length<=1000));
 if(!validSteps||!validSelector(resultSelector)||!validSelector(readySelector)||
    readySelector===resultSelector||typeof name!=='string'||!name.trim()||
    !Array.isArray(aliases)||aliases.length>8||aliases.some(a=>typeof a!=='string'||a.length>120))throw Error('단계, 로그인 후 표시되는 화면 요소, 결과 위치를 확인해 주세요.');
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin||origin===SITE||typeof path!=='string'||!path.startsWith('/')||path.includes('?')||path.includes('#'))throw Error('업무 주소가 올바르지 않아요.');
 const tab=await chrome.tabs.get(tabId);
 if(new URL(tab.url).origin!==origin||new URL(tab.url).pathname!==path)throw Error('등록 중 업무 화면이 바뀌었어요.');
 const recipe={id:crypto.randomUUID(),revision:crypto.randomUUID(),name:name.trim().slice(0,80),aliases,origin,path,tabId,
  steps:steps.map(step=>({type:step.type,selector:step.selector,...(step.type==='fill'?{value:step.value}:{})})),resultSelector,readySelector};
 recipe.effect=recipeEffect(recipe);
 return serialize(async()=>{
  const {recipes=[],deviceId}=await chrome.storage.local.get(['recipes','deviceId']);
  if(recipes.length>=30)throw Error('최대 30개까지 등록할 수 있어요.');
  if(recipes.some(r=>r.name===recipe.name))throw Error('이미 등록한 이름이에요. 먼저 기존 업무를 삭제해 주세요.');
  await chrome.storage.local.set({deviceId:deviceId||crypto.randomUUID(),recipes:[...recipes,recipe]});
  return {ok:true};
 });
}
async function performInTab(recipe,step){
 if(location.origin!==recipe.origin||location.pathname!==recipe.path)return {error:'login'};
 const pick=selector=>{
  const items=document.querySelectorAll(selector);
  if(items.length!==1)return null;
  const node=items[0];
  return node instanceof HTMLElement&&node.getClientRects().length&&!node.closest('form[autocomplete="off"] input[type="password"]')?node:null;
 };
 if(recipe.readySelector&&!pick(recipe.readySelector))return {error:'login'};
 if(step.type==='check'){
  const node=pick(recipe.resultSelector);
  return {text:node&&node.matches(':not(input):not(textarea):not(select):not([contenteditable])')?node.innerText.trim().slice(0,3000):''};
 }
 const node=pick(step.selector);
 if(!node||node.closest('[aria-disabled="true"],[inert]')||node.matches(':disabled'))return {error:'screen'};
 if(step.type==='fill'){
  if(!(node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement)||node.readOnly||
     node instanceof HTMLInputElement&&!['text','search','number'].includes(node.type)||/pass(word)?|token|secret|otp|auth/i.test([node.name,node.id,node.autocomplete].join(' ')))return {error:'screen'};
  const proto=node instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(node,step.value);
  node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
 }else{
  if(!(node instanceof HTMLButtonElement)||node.form?.querySelector('input[type="password"]'))return {error:'screen'};
  node.click();
 }
 return {ok:true};
}
async function execute(job){
 if(busy)return {error:'recipe'};
 busy=true;
 let tabId;
 try{
  const {recipes=[]}=await chrome.storage.local.get('recipes');
  const recipe=recipes.find(r=>r.id===job.recipeId&&r.revision===job.recipeRevision);
  if(!recipe||!await chrome.permissions.contains({origins:[recipe.origin+'/*']}))return {error:'recipe'};
  ({id:tabId}=await chrome.tabs.create({url:recipe.origin+recipe.path,active:false}));
  if(!Number.isInteger(tabId))return {error:'recipe'};
  for(let iteration=0;iteration<25;iteration++){
   const tab=await chrome.tabs.get(tabId);
   if(tab.status==='complete')break;
   if(iteration===24)return {error:'screen'};
   await new Promise(resolve=>setTimeout(resolve,400));
  }
  const tab=await chrome.tabs.get(tabId);
  if(new URL(tab.url||'about:blank').origin!==recipe.origin)return {error:'login'};
  const onTab=async step=>{
   const [wrapped]=await chrome.scripting.executeScript({target:{tabId},func:performInTab,args:[recipe,step]});
   return wrapped?.result||{error:'screen'};
  };
  let initial;
  for(let i=0;i<10;i++){
   initial=await onTab({type:'check'});
   if(!initial.error)break;
   await new Promise(resolve=>setTimeout(resolve,400));
  }
  if(initial?.error)return initial;
  // A write recipe must produce a new visible completion value.
  for(const step of recipe.steps){const result=await onTab(step);if(!result.ok)return result;}
  for(let i=0;i<10;i++){
   const result=await onTab({type:'check'});
   if(result.error)return result;
   if(result.text&&(!recipe.steps.length||result.text!==initial.text))return {ok:true,result:result.text};
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  return {error:'screen'};
 }catch{return {error:'screen'};}finally{if(Number.isInteger(tabId))await chrome.tabs.remove(tabId).catch(()=>{});busy=false;}
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 let task;
 if(isSite(sender)&&message.type==='sync')task=busy?Promise.resolve(null):sync();
 else if(isSite(sender)&&message.type==='execute')task=execute(message.job);
 else if(isPopup(sender)&&message.type==='register')task=register(message.recipe);
 else if(isPopup(sender)&&message.type==='remove')task=serialize(async()=>{
  const {recipes=[]}=await chrome.storage.local.get('recipes');
  await chrome.storage.local.set({recipes:recipes.filter(r=>r.id!==message.id)});return {ok:true};
 });
 else return;
 task.then(respond,error=>respond({error:error.message}));return true;
});
