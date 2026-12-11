'use client';
import {useState} from 'react';
import {ExternalLink,Globe2} from 'lucide-react';
import './chat-sources.css';

/** These are provider-returned citations, never guessed links or thumbnail lookups. */
export function ChatSources({sources,searchSuggestionsHtml}:{sources:unknown;searchSuggestionsHtml?:unknown}) {
 const [expanded,setExpanded]=useState(false);
 const seen=new Set<string>();
 const links=(Array.isArray(sources)?sources:[]).flatMap(source=>{
  if(!source||typeof source.url!=='string')return [];
  try{
   const url=new URL(source.url);
   if(!['https:','http:'].includes(url.protocol)||url.username||url.password||seen.has(url.href))return [];
   seen.add(url.href);
   return [{url:url.href,host:url.hostname.replace(/^www\./,''),title:typeof source.title==='string'&&source.title.trim()?source.title.slice(0,200):url.hostname}];
  }catch{return [];}
 }).slice(0,12);
 const suggestions=typeof searchSuggestionsHtml==='string'&&searchSuggestionsHtml.length<=65536&&searchSuggestionsHtml.trim()?searchSuggestionsHtml:null;
 if(!links.length&&!suggestions)return null;
 const visible=expanded?links:links.slice(0,3);
 return <section className="chat-sources" aria-label="찾아본 자료">
  {links.length>0&&<><div className="chat-sources-label"><Globe2 size={14}/>찾아본 자료 <span>{links.length}</span></div>
  <div className="chat-source-list">{visible.map(link=><a className="chat-source" key={link.url} href={link.url} target="_blank" rel="noopener noreferrer"><span className="chat-source-icon"><Globe2 size={19}/></span><span><strong>{link.title}</strong><small>{link.host}</small></span><ExternalLink size={14}/></a>)}</div>
  {links.length>3&&<button className="chat-sources-expand" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'간략히 보기':`자료 ${links.length}개 모두 보기`}</button>}</>}
  {suggestions&&<div className="chat-search-suggestions"><span>Google 검색</span><iframe title="Google 검색 제안" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${suggestions}</body></html>`}/></div>}
 </section>;
}
