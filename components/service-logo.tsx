import { Building2, Plug } from 'lucide-react';
import { getService } from '../lib/services';

/** Real, locally hosted brand mark. Generic services use a clearly generic icon. */
export function ServiceLogo({ serviceId, size = 40, className = '' }: { serviceId?: string; size?: number; className?: string }) {
 const service = getService(serviceId);
 const bounded = Math.max(16, Math.min(size, 160));
 return <span className={`service-logo ${className}`} style={{ width: bounded, height: bounded, minWidth: bounded, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#fff', border: '1px solid #efeff1', borderRadius: Math.round(bounded * .26), overflow: 'hidden', verticalAlign: 'middle' }}>
  {service.logo ? <img src={service.logo} width={Math.round(bounded * .62)} height={Math.round(bounded * .62)} alt={`${service.name} 로고`} loading="lazy" style={{ objectFit: 'contain', display: 'block' }} /> : service.id === 'hanpyeongsaeng' ? <Building2 size={Math.round(bounded * .55)} color={service.color} aria-label="한평생오피스" role="img" /> : <Plug size={Math.round(bounded * .55)} color={service.color} aria-label="직접 연결" role="img" />}
 </span>;
}
export default ServiceLogo;
