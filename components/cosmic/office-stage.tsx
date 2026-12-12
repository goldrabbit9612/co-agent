'use client';
import type { ReactNode } from 'react';
import { Bell, ChevronRight, Construction, ExternalLink, X } from 'lucide-react';
import { findOfficeItem } from './office-menu';

// 가운데 화면. 한평생 오피스 메뉴 화면(지금은 임시 구성) 또는 COSMIC 관리 화면(연락처·보관함 등)을 보여준다.
export function OfficeStage({ officeId, agentTitle, agentContent, onCloseAgent, mobileOpen, onMobileClose }: {
  officeId: string;
  agentTitle?: string;
  agentContent?: ReactNode;
  onCloseAgent: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}) {
  const found = findOfficeItem(officeId);
  const showingAgent = !!agentContent;
  const title = showingAgent ? agentTitle : found?.item.name || '홈';
  return (
    <section className={'office-stage' + (mobileOpen ? ' mobile-open' : '')} aria-label={title}>
      <header className="stage-bar">
        <button className="icon-btn stage-mobile-close" onClick={onMobileClose} aria-label="COSMIC으로 돌아가기">
          <X size={20} />
        </button>
        <div className="stage-crumb">
          {showingAgent ? <span>COSMIC</span> : <span>{found?.parent?.name || '한평생 오피스'}</span>}
          <ChevronRight size={13} />
          <b>{title}</b>
        </div>
        <div className="stage-actions">
          {showingAgent ? (
            <button className="stage-btn" onClick={onCloseAgent}>
              <X size={14} />
              {found?.item.name || '오피스'} 화면으로
            </button>
          ) : (
            <>
              <a className="stage-btn" href="https://korhrd-group-db.vercel.app" target="_blank" rel="noreferrer">
                경영업무포탈 <ExternalLink size={13} />
              </a>
              <button className="stage-bell" aria-label="알림">
                <Bell size={16} />
              </button>
            </>
          )}
        </div>
      </header>
      <div className="stage-scroll">
        {showingAgent ? (
          <div className="page-container">{agentContent}</div>
        ) : (
          <OfficePlaceholder name={found?.item.name || '홈'} />
        )}
      </div>
    </section>
  );
}

function OfficePlaceholder({ name }: { name: string }) {
  return (
    <div className="stage-placeholder">
      <div className="stage-head">
        <h1>{name}</h1>
        <span className="stage-chip">
          <Construction size={13} />
          화면 준비 중
        </span>
      </div>
      <p className="stage-desc">
        한평생 오피스의 <b>{name}</b> 화면이 들어올 자리예요. 지금은 레이아웃만 임시로 잡아 두었어요.
      </p>
      <div className="skeleton-tabs" aria-hidden="true">
        <span className="on" />
        <span />
        <span />
        <span />
      </div>
      <div className="skeleton-grid" aria-hidden="true">
        <div className="skeleton-card big">
          <i className="w40" />
          <i className="w70 tall" />
          {Array.from({ length: 7 }, (_, n) => (
            <div className="skeleton-row" key={n}>
              <i className="w20" />
              <i className="bar" style={{ width: 88 - n * 10 + '%' }} />
            </div>
          ))}
        </div>
        <div className="skeleton-side">
          <div className="skeleton-card">
            <i className="w50" />
            <i className="w90" />
            <i className="w80" />
            <i className="w60" />
          </div>
          <div className="skeleton-card">
            <i className="w50" />
            <i className="w90" />
            <i className="w70" />
          </div>
        </div>
      </div>
      <div className="skeleton-card table" aria-hidden="true">
        {Array.from({ length: 4 }, (_, n) => (
          <div className="skeleton-row" key={n}>
            <i className="w20" />
            <i className="w30" />
            <i className="w20" />
            <i className="w10" />
          </div>
        ))}
      </div>
    </div>
  );
}
