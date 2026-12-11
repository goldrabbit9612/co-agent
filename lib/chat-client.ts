export type ChatEvent = {type:string;id?:string;text?:string;serviceId?:string;phase?:string;at?:string;task?:{id:string;title:string};message?:string;result?:any;retryable?:boolean;requestId?:string};
export class ChatResponseError extends Error {
 constructor(message:string,public retryable=false,public requestId?:string){super(message);this.name='ChatResponseError';}
}

/** Decode public events without retrying paid calls; a complete frame is authoritative. */
export async function readChatResponse(response:Response,onEvent:(event:ChatEvent)=>void){
 if(!response.ok || !response.headers.get('content-type')?.includes('application/x-ndjson')){
  const data:any=await response.json();
  if(!response.ok || data.error)throw new ChatResponseError(data.error||'요청을 이어가지 못했어요. 잠시 후 다시 확인해 주세요.',data.retryable===true,data.requestId);
  if(!data?.conversation?.id)throw new ChatResponseError('완료된 답변을 확인하지 못했어요. 같은 요청으로 다시 확인해 주세요.');
  return data;
 }
 if(!response.body)throw new ChatResponseError('응답 연결이 열리지 않았어요. 다시 확인해 주세요.');
 const reader=response.body.getReader(), decoder=new TextDecoder();let buffer='',result:any;
 const consume=(line:string)=>{
  if(!line.trim())return;
  let event:ChatEvent;try{event=JSON.parse(line);}catch{throw new ChatResponseError('응답을 읽다가 연결이 끊겼어요. 같은 요청을 다시 확인해 주세요.');}
  if(event.type==='error')throw new ChatResponseError(event.message||'요청을 마치지 못했어요. 잠시 후 다시 확인해 주세요.',event.retryable===true,event.requestId);
  if(event.type==='complete'){
   if(!event.result?.conversation?.id)throw new ChatResponseError('완료된 답변을 확인하지 못했어요. 같은 요청으로 다시 확인해 주세요.');
   result=event.result;return;
  }
  if(event.type==='status'||event.type==='delta')onEvent(event);
 };
 try{
  while(true){
   const chunk=await reader.read();if(chunk.done)break;
   buffer+=decoder.decode(chunk.value,{stream:true});
   if(buffer.length>8*1024*1024)throw new ChatResponseError('답변이 너무 길어요. 요청을 나눠 주시면 이어서 도와드릴게요.');
   let index;while((index=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,index));buffer=buffer.slice(index+1);if(result)return result;}
  }
  buffer+=decoder.decode();consume(buffer);
  if(!result)throw new ChatResponseError('답변 연결이 중간에 끊겼어요. 같은 요청을 다시 보내면 처리 결과를 확인할게요.');
  return result;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
