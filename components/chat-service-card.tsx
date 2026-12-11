'use client';
import {Link2,CheckCircle2} from 'lucide-react';
import {getService} from '../lib/services';
import {ServiceLogo} from './service-logo';
import './chat-service-card.css';

export function ChatServiceCard({action,connections=[],onConnect,disabled=false}:{action:any;connections?:any[];onConnect:()=>void;disabled?:boolean}){
 const service=getService(action.serviceId);
 const linked=connections.find(c=>(action.connectionId?c.id===action.connectionId:c.serviceId===service.id)&&c.status==='connected'&&c.enabled&&c.aiEnabled&&(c.protocol!=='naver-mail'||c.approvedTools?.includes('count_today')));
 return <div className="chat-service-card"><div className="chat-service-title"><ServiceLogo serviceId={service.id} size={42}/><div><strong>{service.name}</strong><span>{linked?'연결 준비 완료':'업무에 필요한 연결'}</span></div>{linked&&<CheckCircle2 size={17}/>}</div><p>{linked?'연결했어요! 이제 맡겨주신 일을 이어서 확인할 수 있어요.':service.id==='naver-mail'?'네이버메일을 연결하면 오늘 받은 메일 수를 확인할 수 있어요. 연결 정보는 채팅에 남지 않아요.':`${service.name} 연결과 사용 권한을 한 번만 확인해 주세요. 설정을 마치면 이 대화로 돌아와 이어서 도와드릴게요!`}</p><button type="button" disabled={disabled} onClick={onConnect}>{linked?<CheckCircle2 size={17}/>:<Link2 size={17}/>} {linked?'이어서 확인하기':action.label||'연결하기'}</button></div>;
}
