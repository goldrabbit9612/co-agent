const el=id=>document.getElementById(id);
const status=message=>{el('status').textContent=message;};
el('recipe').value=JSON.stringify({readySelector:'[data-testid="dashboard"]',steps:[],resultSelector:'[data-testid="sales-total"]'},null,2);
async function browserTab(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const url=new URL(tab?.url||'about:blank');
 if(url.protocol!=='https:'||url.origin==='https://jamong-work-ai.yan9612211214412.chatgpt.site'||url.username||url.password)throw Error('로그인한 HTTPS 업무 화면을 먼저 열어 주세요.');
 return {tab,url};
}
async function refresh(){
 const {recipes=[]}=await chrome.storage.local.get('recipes');
 el('recipes').replaceChildren(...recipes.map(recipe=>{
  const li=document.createElement('li'), button=document.createElement('button');
  button.textContent='삭제';li.append(document.createTextNode(recipe.name+' '),button);
  button.onclick=async()=>{try{await chrome.runtime.sendMessage({type:'remove',id:recipe.id});await refresh();}catch{status('삭제하지 못했어요.');}};
  return li;
 }));
}
el('save').onclick=async()=>{
 try{
  const {tab,url}=await browserTab();
  const name=el('name').value.trim(), aliases=el('aliases').value.split('\n').map(s=>s.trim()).filter(Boolean);
  const recipe=JSON.parse(el('recipe').value);
  if(!name||aliases.length>8||aliases.some(a=>a.length>120))throw Error('업무 이름과 요청 문장을 확인해 주세요.');
  if(url.search||url.hash)throw Error('쿼리와 해시가 없는 업무 페이지를 열어 주세요.');
  if(!await chrome.permissions.request({origins:[url.origin+'/*']}))throw Error('업무 도메인 권한이 필요해요.');
  const saved=await chrome.runtime.sendMessage({type:'register',recipe:{...recipe,name,aliases,origin:url.origin,path:url.pathname,tabId:tab.id}});
  if(!saved?.ok)throw Error(saved?.error||'업무를 등록하지 못했어요.');
  status('등록했어요. 같은 Chrome에서 자몽을 열고 업무 이름이나 등록한 문장으로 요청하세요.');
  await refresh();
 }catch(error){status(error.message);}
};
void refresh();
