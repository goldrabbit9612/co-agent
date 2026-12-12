'use client';
import {ProviderMark} from '../provider-mark';
import { useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, Download, Mail, Maximize2, Phone, Plus, Search, Trash2, X } from 'lucide-react';
import { services } from '../../lib/services';
import { ServiceLogo } from '../service-logo';

// 오른쪽 COSMIC 패널 안에서 여는 화면들 (연락처 · 보관함 · 나의 COSMIC · 예약 작업 · 기억 노트 · 연결창고).
// 세부 편집이 필요한 일은 기존 전체 화면(가운데)을 열어서 처리한다.

type Mutate = (action: string, payload?: any) => Promise<any>;
type Common = { data: any; mutate: Mutate; notify: (m: string) => void; onFull: (view: string, section?: string) => void };

const ICON = (n: string) => `/cosmic/icons/${n}.png`;

function Chips({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="ap-chips" role="tablist">
      {items.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} className={'ap-chip' + (value === id ? ' active' : '')} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Segmented({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="ap-seg" role="tablist">
      {items.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} className={value === id ? 'active' : ''} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, label, onClick, disabled }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className={'ap-toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled}>
      <span />
    </button>
  );
}

function FullLink({ onClick, children = '전체 화면에서 관리' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button className="ap-full" onClick={onClick}>
      <Maximize2 size={13} />
      {children}
    </button>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="ap-empty">{text}</div>;
}

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const today = new Date();
  const diff = Math.floor((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (diff <= 0) return '오늘';
  if (diff < 7) return '이번 주';
  return '이전';
};
const when = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

/* ── 연락처 ── */
export function ContactsPage({ data, mutate, notify, onFull, onPrompt }: Common & { onPrompt: (s: string) => void }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const contacts: any[] = data.contacts || [];
  const groups = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = contacts.filter((c) => !k || [c.name, c.team, c.company, c.role].some((v: string) => (v || '').toLowerCase().includes(k)));
    const map = new Map<string, any[]>();
    for (const c of list) {
      const key = c.team || c.company || '기타';
      map.set(key, [...(map.get(key) || []), c]);
    }
    return [...map.entries()];
  }, [contacts, q]);
  async function save(form: HTMLFormElement) {
    const fd = new FormData(form);
    setBusy(true);
    try {
      await mutate('saveContact', Object.fromEntries(fd.entries()));
      setAdding(false);
      notify('연락처를 저장했어요.');
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ap">
      <div className="ap-row">
        <label className="ap-search">
          <Search size={14} />
          <input placeholder="이름, 팀, 기관 검색" aria-label="연락처 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="ap-primary" onClick={() => setAdding(!adding)}>
          {adding ? <X size={14} /> : <Plus size={14} />}
          {adding ? '닫기' : '추가'}
        </button>
      </div>
      {adding && (
        <form className="ap-card ap-form" onSubmit={(e) => { e.preventDefault(); save(e.currentTarget); }}>
          <input name="name" placeholder="이름" aria-label="이름" required maxLength={80} />
          <div className="ap-row">
            <input name="team" placeholder="팀 · 소속" aria-label="팀 · 소속" maxLength={100} />
            <input name="role" placeholder="직함" aria-label="직함" maxLength={100} />
          </div>
          <div className="ap-row">
            <input name="phone" placeholder="전화번호" aria-label="전화번호" maxLength={60} />
            <input name="email" type="email" placeholder="이메일" aria-label="이메일" maxLength={200} />
          </div>
          <button className="ap-primary" disabled={busy}>저장</button>
        </form>
      )}
      <div className="ap-list">
        {groups.length === 0 && <Empty text={contacts.length ? '찾는 연락처가 없어요.' : '함께 일하는 사람을 추가해 보세요.'} />}
        {groups.map(([team, people]) => (
          <section key={team} className="ap-group">
            <div className="ap-group-head"><b>{team}</b><span>{people.length}명</span></div>
            <div className="ap-card ap-stack">
              {people.map((c: any) => (
                <div className="ap-person" key={c.id}>
                  <span className="ap-avatar">{(c.name || '?').slice(0, 1)}</span>
                  <div className="ap-grow">
                    <div className="ap-title">{c.name} {c.role && <small>{c.role}</small>}</div>
                    <div className="ap-sub">{[c.company, c.team].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ') || '소속 미입력'}</div>
                  </div>
                  {c.phone ? <a className="ap-icon" href={'tel:' + c.phone} aria-label={c.name + '에게 전화'} title={c.phone}><Phone size={14} /></a> : <span className="ap-icon off" aria-hidden="true"><Phone size={14} /></span>}
                  {c.email ? <a className="ap-icon" href={'mailto:' + c.email} aria-label={c.name + '에게 메일'} title={c.email}><Mail size={14} /></a> : <span className="ap-icon off" aria-hidden="true"><Mail size={14} /></span>}
                  <button className="ap-icon cosmic" aria-label={c.name + '에게 보낼 메시지 초안 부탁'} title="COSMIC에게 연락 초안 부탁" onClick={() => onPrompt(`${c.name}${c.role ? ' ' + c.role : ''}님께 보낼 메시지 초안을 써 줘. 용건은 `)}>
                    <img src="/cosmic/logo.png" alt="" width={18} height={13} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <FullLink onClick={() => onFull('contacts')}>연락처 수정 · 삭제는 전체 화면에서</FullLink>
    </div>
  );
}

/* ── 보관함 ── */
const fileKind = (f: any) => {
  const n = (f.name || '').toLowerCase();
  if (/\.(xlsx|xls|csv)$/.test(n)) return 'sheet';
  if (/^image\//.test(f.type || '')) return 'image';
  if (/\.(docx|md|txt|pdf|json)$/.test(n)) return 'doc';
  return 'etc';
};
const KIND_ICON: Record<string, string> = { sheet: 'bars', doc: 'docpen', image: 'pie', etc: 'checklist' };
const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB');

export function LibraryPage({ data, mutate, notify, onFull }: Common) {
  const [filter, setFilter] = useState('all');
  const files: any[] = data.files || [];
  const total = files.reduce((a, f) => a + (f.size || 0), 0);
  const shown = files.filter((f) => filter === 'all' || fileKind(f) === filter);
  const groups = ['오늘', '이번 주', '이전'].map((g) => [g, shown.filter((f) => dayLabel(f.createdAt) === g)] as const).filter(([, l]) => l.length);
  return (
    <div className="ap">
      <div className="ap-card ap-summary">
        <b>보관함</b>
        <span>파일 {files.length}개 · {size(total)}</span>
        <small>COSMIC이 만든 문서, 올린 파일, 저장한 답변이 모여요.</small>
      </div>
      <Chips items={[['all', '전체'], ['doc', '문서'], ['sheet', '표'], ['image', '이미지']]} value={filter} onChange={setFilter} />
      <div className="ap-list">
        {groups.length === 0 && <Empty text={files.length ? '이 종류의 파일이 없어요.' : '아직 보관한 파일이 없어요.'} />}
        {groups.map(([g, list]) => (
          <section key={g} className="ap-group">
            <div className="ap-group-head"><b>{g}</b></div>
            {list.map((f: any) => (
              <div className="ap-card ap-file" key={f.id}>
                <span className="ap-tile"><img src={ICON(KIND_ICON[fileKind(f)])} alt="" width={28} height={28} /></span>
                <div className="ap-grow">
                  <div className="ap-title ellipsis">{f.name}</div>
                  <div className="ap-sub">{when(f.createdAt)} · {size(f.size || 0)}</div>
                </div>
                <a className="ap-icon" href={'/api/files/' + f.id} download aria-label={f.name + ' 내려받기'}><Download size={14} /></a>
                <button className="ap-icon" aria-label={f.name + ' 삭제'} onClick={async () => { if (!confirm('이 파일을 보관함에서 삭제할까요?')) return; try { await mutate('deleteFile', { id: f.id }); } catch (e: any) { notify(e.message); } }}><Trash2 size={14} /></button>
              </div>
            ))}
          </section>
        ))}
      </div>
      <FullLink onClick={() => onFull('library')} />
    </div>
  );
}

/* ── 나의 COSMIC ── */
const PNAME: Record<string, [string, string, string]> = {
  openai: ['GPT', 'OpenAI', '아이디어부터 일상 업무까지'],
  anthropic: ['Claude', 'Anthropic', '긴 문서를 읽고 명확하게 정리'],
  google: ['Gemini', 'Google', '다양한 관점으로 업무를 도와요'],
};
export function SettingsPage({ data, onFull, assistantName, isAuto, onAuto, onProvider }: Common & { assistantName: string; isAuto: boolean; onAuto: () => void; onProvider: (id: string) => void }) {
  const providers: any[] = data.providers || [];
  const usage = data.usage || {};
  const connected = providers.filter((p) => p.connected).length;
  return (
    <div className="ap">
      <div className="ap-card ap-profile">
        <span className="ap-face"><img src="/cosmic/face.png" alt="" width={46} height={46} /></span>
        <div className="ap-grow">
          <div className="ap-name">{assistantName}</div>
          <div className="ap-sub">{(data.profile?.name || '한평생') + '님의 업무 파트너'}</div>
        </div>
        <button className="ap-ghost" onClick={() => onFull('settings')}>이름·말투</button>
      </div>
      <div className="ap-group-head"><b>연결된 AI</b><span>{connected}개 연결</span></div>
      <div className="ap-card ap-stack">
        <button className={'ap-ai auto' + (isAuto ? ' on' : '')} onClick={onAuto}>
          <span className="ap-ai-badge auto">✦</span>
          <span className="ap-grow"><b>자동 선택</b><small>업무와 첨부 자료에 맞춰 AI를 골라요</small></span>
          <span className={'ap-toggle' + (isAuto ? ' on' : '')} aria-hidden="true"><span /></span>
        </button>
        {['openai', 'anthropic', 'google'].map((id) => {
          const p = providers.find((x) => x.id === id);
          return (
            <button className="ap-ai" key={id} onClick={() => onProvider(id)}>
              <span className={'ap-ai-badge ' + id}><ProviderMark provider={id}/></span>
              <span className="ap-grow"><b>{PNAME[id][0]} <em>{PNAME[id][1]}</em></b><small>{PNAME[id][2]}</small></span>
              <span className={'ap-state' + (p?.connected ? ' ok' : '')}>{p?.connected ? '연결됨' : '연결하기'}</span>
            </button>
          );
        })}
      </div>
      <div className="ap-group-head"><b>업무 방식</b></div>
      <div className="ap-card ap-pad">
        <div className="ap-quote">{data.profile?.instructions || `${assistantName}이 모든 대화에서 지킬 업무 방식과 답변 원칙을 적어 보세요.`}</div>
        <button className="ap-link" onClick={() => onFull('settings')}>수정</button>
      </div>
      <div className="ap-group-head"><b>사용량</b><span>요금은 각 AI 회사에서 따로 청구</span></div>
      <div className="ap-card ap-pad ap-stats">
        <div><small>AI 호출</small><b>{(usage.requests || 0).toLocaleString('ko-KR')}<em> 회</em></b></div>
        <div><small>입력 토큰</small><b>{(usage.inputTokens || 0).toLocaleString('ko-KR')}</b></div>
        <div><small>출력 토큰</small><b>{(usage.outputTokens || 0).toLocaleString('ko-KR')}</b></div>
      </div>
      <div className="ap-card ap-stack">
        <button className="ap-rowlink" onClick={() => onFull('settings', 'providers')}>API 키 연결 관리<ChevronRight size={14} /></button>
        <button className="ap-rowlink" onClick={() => onFull('settings')}>전체 설정 · 사용 가이드<ChevronRight size={14} /></button>
      </div>
    </div>
  );
}

/* ── 예약 작업 ── */
const REPEAT: Record<string, string> = { daily: '매일', weekdays: '평일 매일', weekly: '매주', once: '한 번' };
const taskIcon = (t: any) => {
  const s = (t.title || '') + (t.prompt || '');
  if (/자금|현금|지출/.test(s)) return 'coins';
  if (/광고|마케팅|채널/.test(s)) return 'bars';
  if (/목표|달성|성과/.test(s)) return 'medal';
  if (/근태|휴가|일정/.test(s)) return 'calendar';
  if (/메일/.test(s)) return 'bubble';
  return 'clipboard';
};
export function TasksPage({ data, mutate, notify, onFull }: Common) {
  const [tab, setTab] = useState('list');
  const tasks: any[] = data.tasks || [];
  const activity: any[] = data.activity || [];
  const on = tasks.filter((t) => t.enabled);
  const next = on.map((t) => t.nextRun || t.nextRunAt).filter(Boolean).sort()[0];
  return (
    <div className="ap">
      <div className="ap-row">
        <Segmented items={[['list', '예약 목록'], ['done', 'COSMIC이 한 일']]} value={tab} onChange={setTab} />
        <button className="ap-primary push" onClick={() => onFull('tasks')}><Plus size={14} />예약 만들기</button>
      </div>
      {tab === 'list' ? (
        <>
          <div className="ap-note">
            <b>켜진 예약 {on.length}개</b>{next ? ` · 다음 실행 ${when(next)}` : ''}
            <small>COSMIC이 열려 있을 때 정해진 시간에 실행돼요.</small>
          </div>
          <div className="ap-list">
            {tasks.length === 0 && <Empty text="반복해서 챙길 일을 예약해 보세요. 카탈로그 업무도 예약할 수 있어요." />}
            {tasks.map((t) => (
              <div className={'ap-card ap-file' + (t.enabled ? '' : ' dim')} key={t.id}>
                <span className="ap-tile"><img src={ICON(taskIcon(t))} alt="" width={30} height={30} /></span>
                <div className="ap-grow">
                  <div className="ap-title ellipsis">{t.title}</div>
                  <div className="ap-sub dark">{(REPEAT[t.frequency] || '매일') + ' ' + (t.time || '')}</div>
                  <div className="ap-sub">{t.enabled ? '다음 실행 · ' + when(t.nextRun || t.nextRunAt) : '꺼져 있어요'}</div>
                </div>
                <Toggle on={!!t.enabled} label={t.title + (t.enabled ? ' 끄기' : ' 켜기')} onClick={async () => { try { await mutate('toggleTask', { id: t.id, enabled: !t.enabled }); } catch (e: any) { notify(e.message); } }} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="ap-list">
          {activity.length === 0 && <Empty text="COSMIC이 한 일이 여기에 쌓여요." />}
          {activity.slice(0, 40).map((a) => (
            <div className="ap-card ap-run" key={a.id}>
              <span className={'ap-dot' + (a.status === 'failed' ? ' warn' : '')}>{a.status === 'failed' ? '!' : '✓'}</span>
              <div className="ap-grow">
                <div className="ap-title">{a.title}</div>
                {a.detail && <div className="ap-sub dark">{a.detail}</div>}
                <div className="ap-sub">{when(a.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── 기억 노트 ── */
export function MemoriesPage({ data, mutate, notify, assistantName }: Common & { assistantName: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const memories: any[] = data.memories || [];
  return (
    <div className="ap">
      <form className="ap-card ap-form" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; setBusy(true); try { await mutate('saveMemory', { content: text }); setText(''); notify('기억 노트에 저장했어요.'); } catch (err: any) { notify(err.message); } finally { setBusy(false); } }}>
        <label htmlFor="ap-memory"><b>{assistantName}이 기억해 둘 내용</b></label>
        <textarea id="ap-memory" rows={2} maxLength={4000} placeholder="예: 보고서는 결론부터 짧게 써 줘" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="ap-row">
          <small className="ap-muted">비밀번호 · API 키는 기억에 저장하지 않아요</small>
          <button className="ap-primary push" disabled={busy || !text.trim()}>기억하기</button>
        </div>
      </form>
      <div className="ap-list">
        {memories.length === 0 && <Empty text="업무 방식, 자주 쓰는 표현, 선호하는 답변 형식을 알려 주세요." />}
        {memories.map((m) => (
          <div className="ap-card ap-memory" key={m.id}>
            <div className="ap-grow">
              <p>{m.content}</p>
              <small>{new Date(m.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}</small>
            </div>
            <button className="ap-icon plain" aria-label="기억 삭제" onClick={async () => { try { await mutate('deleteMemory', { id: m.id }); } catch (e: any) { notify(e.message); } }}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <p className="ap-foot">저장한 기억은 대화할 때 {assistantName}이 배경으로 참고해요.</p>
    </div>
  );
}

/* ── 연결창고 ── */
export function ConnectionsPage({ data, onFull, onConnection }: Common & { onConnection: (serviceId: string, connectionId?: string) => void }) {
  const [tab, setTab] = useState('mine');
  const [q, setQ] = useState('');
  const list: any[] = (data.connections || []).filter((c: any) => c.status !== 'revoked');
  const ok = list.filter((c) => c.status === 'connected').length;
  const featured = services.filter((s) => (q.trim() ? [s.name, ...(s.aliases || [])].some((n) => n.toLowerCase().includes(q.trim().toLowerCase())) : s.featured)).slice(0, 12);
  return (
    <div className="ap">
      <div className="ap-row">
        <Segmented items={[['mine', '내 연결'], ['add', '추가하기']]} value={tab} onChange={setTab} />
        <span className="ap-muted push">연결됨 <b className="ok">{ok}</b> · 확인 필요 <b className="warn">{list.length - ok}</b></span>
      </div>
      {tab === 'mine' ? (
        <div className="ap-list">
          {list.length === 0 && <Empty text="아직 연결한 서비스가 없어요. 추가하기에서 연결해 보세요." />}
          {list.map((c) => {
            const connected = c.status === 'connected';
            const allowed = connected && c.enabled && c.aiEnabled;
            return (
              <div className="ap-card ap-conn" key={c.id}>
                <div className="ap-row">
                  <ServiceLogo serviceId={c.serviceId} size={32} />
                  <div className="ap-grow">
                    <div className="ap-title">{c.name} <small>{c.protocol === 'mcp' ? 'MCP' : c.protocol === 'naver-mail' ? '커넥터' : 'API'}</small></div>
                    <div className="ap-sub ellipsis">{c.lastError || c.description || '연결 정보'}</div>
                  </div>
                  <span className={'ap-pill' + (connected ? (c.enabled ? ' ok' : '') : ' warn')}>{connected ? (c.enabled ? '연결됨' : '일시 중지') : '확인 필요'}</span>
                </div>
                <div className="ap-row ap-conn-foot">
                  <span>COSMIC 사용 허용</span>
                  <small>{connected ? (c.approvedTools?.length ? `허용 도구 ${c.approvedTools.length}개` : '권한 설정에서 고르기') : '연결 확인 후 허용 가능'}</small>
                  <Toggle on={allowed} label={c.name + ' 권한 설정 열기'} onClick={() => onConnection(c.serviceId, c.id)} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <label className="ap-search">
            <Search size={14} />
            <input placeholder="연결할 서비스 검색" aria-label="연결할 서비스 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="ap-grid">
            {featured.map((s) => (
              <div className="ap-card ap-svc" key={s.id}>
                <ServiceLogo serviceId={s.id} size={30} />
                <div className="ap-grow"><div className="ap-title ellipsis">{s.name}</div><div className="ap-sub">{s.category}</div></div>
                <button className="ap-mini" onClick={() => onConnection(s.id)}>연결</button>
              </div>
            ))}
          </div>
          <div className="ap-card ap-pad ap-sub dark">목록에 없는 서비스는 <b>API 주소</b>나 <b>MCP 주소</b>로 직접 연결할 수 있어요. 연결을 확인한 뒤에만 COSMIC이 사용하도록 허용돼요.</div>
        </>
      )}
      <FullLink onClick={() => onFull('connections')} />
    </div>
  );
}
