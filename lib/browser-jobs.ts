/** Device-published task names. Browser selectors and login sessions stay on the device. */
export type BrowserRecipe = {id:string; name:string; aliases:string[]; effect:'read'|'write'; revision:string};
const uuid = /^[0-9a-f-]{36}$/i;
export const isBrowserId = (value:unknown):value is string => typeof value==='string'&&uuid.test(value);
export function browserRecipes(value:unknown):BrowserRecipe[]|null {
 if(!Array.isArray(value)||value.length>30)return null;
 const recipes:BrowserRecipe[]=[];
 for(const item of value){
  if(!item||!isBrowserId(item.id)||!isBrowserId(item.revision)||typeof item.name!=='string'||!item.name.trim()||item.name.length>80||
    !['read','write'].includes(item.effect)||!Array.isArray(item.aliases)||item.aliases.length>8||
    item.aliases.some((alias:unknown)=>typeof alias!=='string'||!alias.trim()||alias.length>120)||recipes.some(r=>r.id===item.id))return null;
  recipes.push({id:item.id,name:item.name.trim(),aliases:item.aliases,effect:item.effect,revision:item.revision});
 }
 return recipes;
}
export const browserCommand = (text:string) => text.normalize('NFKC').trim().toLowerCase().replace(/[.!。]+$/,'').replace(/\s+/g,' ');
export const wantsBrowserSetup=(text:string) => /(?:브라우저로?|직접\s*로그인|로그인해서|로그인한\s*화면|웹\s*화면에서)/.test(text)&&/(?:작업|업무|실행|들어가|연결|조회|배정|변경|해줘|해\s*줘)/.test(text);
export const explicitBrowserCommand = (text:string) => /^\/실행(?:\s|$)/.test(text.trim());
export function matchesBrowserRecipe(recipe:BrowserRecipe, input:string) {
 const command=browserCommand(input.trim().replace(/^\/실행\s+/, ''));
 return [recipe.name,...recipe.aliases].some(alias=>browserCommand(alias)===command);
}
export const browserResultErrors:Record<string,string> = {
 login:'로그인 상태를 확인해 주세요. 연결한 업무 탭에서 다시 로그인할 수 있어요.',
 recipe:'등록한 작업이나 업무 탭이 바뀌었어요. 연결 상태를 확인해 주세요.',
 screen:'예상한 화면이나 완료 표시를 찾지 못했어요. 변경 작업이었다면 다시 요청하기 전에 업무 화면에서 반영 여부를 확인해 주세요.',
};
