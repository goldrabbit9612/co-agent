'use client';
import { useState } from 'react';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { officeMenu, type OfficeItem } from './office-menu';

type Props = {
  active: string;
  collapsed: boolean;
  open: boolean;
  userName: string;
  onSelect: (id: string) => void;
  onToggle: () => void;
  onClose: () => void;
};

export function OfficeSidebar({ active, collapsed, open, userName, onSelect, onToggle, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [workOpen, setWorkOpen] = useState(true);
  const q = query.trim();
  const matches = (item: OfficeItem) => !q || item.name.includes(q) || !!item.children?.some((c) => c.name.includes(q));

  const button = (item: OfficeItem, sub = false) => {
    const Icon = item.icon;
    const isActive = active === item.id;
    return (
      <button
        key={item.id}
        className={'office-item' + (sub ? ' sub' : '') + (isActive ? ' active' : '')}
        onClick={() => onSelect(item.id)}
        title={collapsed ? item.name : undefined}
        aria-label={collapsed ? item.name : undefined}
        aria-current={isActive ? 'page' : undefined}
      >
        {Icon && (!sub || collapsed) && <Icon size={collapsed ? 19 : 17} strokeWidth={isActive ? 2.3 : 1.9} />}
        {!collapsed && <span>{item.name}</span>}
      </button>
    );
  };

  return (
    <aside className={'office-sidebar' + (collapsed ? ' collapsed' : '') + (open ? ' open' : '')} aria-label="한평생 오피스 메뉴">
      <div className="office-brand">
        <img src="/cosmic/logo.png" alt="" width={30} height={21} />
        {!collapsed && <b>COSMIC</b>}
        <button
          className="icon-btn office-collapse"
          onClick={() => (open ? onClose() : onToggle())}
          aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
          title={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      {collapsed ? (
        <button className="office-item office-search-icon" onClick={onToggle} aria-label="메뉴 찾기" title="메뉴 찾기">
          <Search size={17} />
        </button>
      ) : (
        <label className="office-search">
          <Search size={14} />
          <input placeholder="메뉴 찾기" aria-label="메뉴 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      <nav className="office-nav">
        {officeMenu.map((group) => {
          const items = group.items.filter(matches);
          if (!items.length) return null;
          return (
            <div className="office-group" key={group.caption}>
              {collapsed ? <div className="office-sep" /> : <div className="office-caption">{group.caption}</div>}
              {items.map((item) => {
                if (!item.children) return button(item);
                const Icon = item.icon;
                const expanded = workOpen || !!q;
                if (collapsed) {
                  const childActive = item.children.some((c) => c.id === active);
                  return (
                    <button key={item.id} className={'office-item' + (childActive ? ' active' : '')} onClick={onToggle} title={item.name} aria-label={item.name + ' 펼치기'}>
                      {Icon && <Icon size={19} strokeWidth={childActive ? 2.3 : 1.9} />}
                    </button>
                  );
                }
                return (
                  <div key={item.id}>
                    <button className="office-item office-parent" onClick={() => setWorkOpen(!workOpen)} aria-expanded={expanded}>
                      {Icon && <Icon size={17} strokeWidth={1.9} />}
                      <span>{item.name}</span>
                      <ChevronDown size={15} className={'office-chevron' + (expanded ? ' up' : '')} />
                    </button>
                    {expanded && item.children.filter((c) => !q || c.name.includes(q) || item.name.includes(q)).map((c) => button(c, true))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="office-user" title={collapsed ? userName : undefined}>
        <span className="office-avatar">{userName[0] || '한'}</span>
        {!collapsed && (
          <span>
            <b>{userName}</b>
            <small>(주)한평생그룹</small>
          </span>
        )}
      </div>
    </aside>
  );
}
