const endpoint='/api/app';
async function request(action,payload){
 const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload})});
 if(!response.ok)throw Error('자몽 연결을 확인해 주세요.');
 return response.json();
}
async function poll(){
 try{
  const connected=await chrome.runtime.sendMessage({type:'sync'});
  if(!connected?.deviceId)return;
  const {job}=await request('browserHeartbeat',connected);
  if(!job)return;
  const result=await chrome.runtime.sendMessage({type:'execute',job});
  await request('browserJobResult',{id:job.id,lease:job.lease,deviceId:connected.deviceId,...result});
 }catch{}finally{setTimeout(poll,5000);}
}
void poll();
