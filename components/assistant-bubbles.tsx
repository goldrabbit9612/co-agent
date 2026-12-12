'use client';
import {useEffect,useRef,useState} from 'react';
import {splitChatBubbles} from '../lib/chat-presentation';
import {Markdown} from './chat-markdown';
import './assistant-bubbles.css';

export function AssistantBubbles({text,streaming=false,reveal=false,initialVisible,onReveal}:{text:string;streaming?:boolean;reveal?:boolean;initialVisible?:number;onReveal?:(count:number,complete:boolean)=>void}) {
 const bubbles=splitChatBubbles(text||'');
 const progressive=streaming||reveal;
 const [visible,setVisible]=useState(()=>progressive?Math.max(1,initialVisible||1):bubbles.length);
 const catchingUp=useRef(false), callback=useRef(onReveal), alreadyDelivered=useRef(initialVisible||0);
 callback.current=onReveal;
 const shown=progressive?Math.min(visible,bubbles.length):bubbles.length;
 useEffect(()=>{
  if(!progressive){setVisible(bubbles.length);catchingUp.current=false;return;}
  if(visible>=bubbles.length){catchingUp.current=false;return;}
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){setVisible(bubbles.length);return;}
  if(bubbles.length-visible===1&&!catchingUp.current){setVisible(bubbles.length);return;}
  // Only stagger a backlog that arrived together; normal token streaming is immediate.
  catchingUp.current=true;
  const step=Math.max(1,Math.ceil(bubbles.length/8));
  const timer=setTimeout(()=>setVisible(current=>Math.min(current+step,bubbles.length)),120);
  return()=>clearTimeout(timer);
 },[bubbles.length,visible,progressive]);
 useEffect(()=>{callback.current?.(shown,shown===bubbles.length)},[shown,bubbles.length]);
 if(!bubbles.length)return null;
 return <div className={'assistant-bubbles '+(progressive?'is-arriving':'')} aria-busy={streaming||shown<bubbles.length}>
  {bubbles.slice(0,shown).map((bubble,index)=><div className={'message-bubble '+(index>=alreadyDelivered.current?'new-bubble':'')} key={index}>
   <Markdown text={bubble}/>
   {streaming&&index===shown-1&&<span className="streaming-cursor" aria-hidden="true"/>}
  </div>)}
 </div>;
}

export function TypingBubble(){return <div className="typing-status" role="status" aria-label="COSMIC이 답변을 준비하고 있어요"><div className="thinking-bubble" aria-hidden="true"><span/><span/><span/></div></div>;}
