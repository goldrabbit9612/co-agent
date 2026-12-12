'use client';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// 카탈로그: 분야별로 COSMIC에게 맡길 업무. [시작]을 누르면 새 채팅에서 요청이 바로 전송된다.
type Task = { title: string; desc: string; tag: string; icon: string; prompt: string };
type Category = { id: string; name: string; icon: string; tasks: Task[] };

const I = (name: string) => `/cosmic/icons/${name}.png`;

export const catalog: Category[] = [
  {
    id: 'sales', name: '영업', icon: I('target'), tasks: [
      { title: '상담 기록 후속 연락 정리', desc: '상담 메모에서 고객 관심사와 망설이는 이유를 뽑아 후속 연락 목록을 만들어요.', tag: '문의 DB · 매일', icon: I('bubble'), prompt: '오늘 상담 기록을 정리해 줘. 고객별 관심 과정, 망설이는 이유, 다음 연락 시점과 추천 멘트를 표로 만들어 줘. 상담 메모를 붙여 넣을게.' },
      { title: '미결제 상담 고객 리스트', desc: '상담은 했지만 결제로 이어지지 않은 고객을 담당자별로 모아요.', tag: '문의 DB · 통합매출', icon: I('clipboard'), prompt: '상담은 했지만 아직 결제하지 않은 고객을 담당자별로 정리해 줘. 상담일, 관심 과정, 미결제 이유, 다음 액션을 표로 보여 줘.' },
      { title: '담당자별 목표 달성률', desc: '이번 달 목표 대비 매출과 남은 금액을 담당자별로 보여줘요.', tag: '통합매출 · 월간', icon: I('medal'), prompt: '이번 달 담당자별 매출과 목표 대비 달성률, 남은 금액을 정리해 줘. 목표 금액은 내가 알려 줄게.' },
    ],
  },
  {
    id: 'mkt', name: '마케팅', icon: I('megaphone'), tasks: [
      { title: '광고 채널별 성과 비교', desc: '당근·네이버·메타 광고비 대비 문의 수를 한 표로 비교해요.', tag: '광고 데이터 · 주간', icon: I('bars'), prompt: '이번 주 광고 채널별(당근, 네이버, 메타) 광고비, 문의 수, 문의당 비용을 한 표로 비교하고 개선점을 알려 줘.' },
      { title: '중장년 맞춤 광고 문구', desc: '과정 강점을 담아 채널에 맞는 광고 문구를 제안해요.', tag: '마케팅 · 광고 기획', icon: I('bulb'), prompt: '40~60대 대상 사회복지사 과정 광고 문구를 채널별(당근, 네이버, 유튜브)로 5개씩 제안해 줘.' },
      { title: '블로그 글 초안 작성', desc: '키워드만 주면 네이버 블로그용 글 초안을 써요.', tag: '콘텐츠 스튜디오', icon: I('docpen'), prompt: '네이버 블로그 글 초안을 써 줘. 키워드와 대상 독자를 알려 줄게. 제목 3안, 소제목 구성, 본문 초안 순서로 써 줘.' },
    ],
  },
  {
    id: 'fin', name: '재무', icon: I('moneybag'), tasks: [
      { title: '이번 달 지출 분석', desc: '경영업무포탈 지출을 항목별로 묶고, 전월보다 늘어난 곳을 짚어요.', tag: '경영업무포탈 · 월간', icon: I('pie'), prompt: '이번 달 지출을 항목별로 묶어 정리하고, 전월보다 많이 늘어난 항목과 이유를 짚어 줘. 지출 내역 파일을 올릴게.' },
      { title: '자금일보 작성', desc: '통장 입출금 내역을 올리면 일자별 자금 현황표로 정리해요.', tag: '엑셀 업로드 · 매일', icon: I('coins'), prompt: '통장 입출금 내역으로 자금일보를 만들어 줘. 전일 잔액, 입금, 출금, 당일 잔액과 주요 거래를 정리해 줘. 내역 파일을 올릴게.' },
      { title: '3개월 현금흐름 예측', desc: '매출·고정비 추이로 앞으로 3개월 잔고를 미리 그려봐요.', tag: '통합매출 · 경영업무포탈', icon: I('trend'), prompt: '최근 매출과 고정비 추이를 바탕으로 앞으로 3개월 현금흐름을 예측해 줘. 월별 예상 입금, 지출, 잔고를 표로 보여 줘.' },
    ],
  },
  {
    id: 'acc', name: '회계', icon: I('calc'), tasks: [
      { title: '영수증 계정과목 분류', desc: '영수증 OCR 결과를 계정과목별로 나누고 누락 증빙을 찾아요.', tag: '영수증 OCR', icon: I('checklist'), prompt: '영수증 내역을 계정과목별로 분류하고, 증빙이 빠졌거나 확인이 필요한 건을 따로 표시해 줘. 영수증 목록을 올릴게.' },
      { title: '법인카드 사용내역 정리', desc: '카드 내역을 사용자·용도별로 정리하고 확인이 필요한 건을 표시해요.', tag: '엑셀 업로드 · 월간', icon: I('card'), prompt: '법인카드 사용내역을 사용자별, 용도별로 정리하고 확인이 필요한 건을 표시해 줘. 카드 내역 파일을 올릴게.' },
      { title: '부가세 신고 자료 준비', desc: '분기 매출·매입 자료를 모아 세무사 전달용 파일로 만들어요.', tag: '통합매출 · 분기', icon: I('calc'), prompt: '이번 분기 부가세 신고 준비 자료를 정리해 줘. 매출·매입 합계와 세무사에게 전달할 확인 목록을 만들어 줘.' },
    ],
  },
  {
    id: 'hr', name: '인사', icon: I('people'), tasks: [
      { title: '근태·휴가 현황 요약', desc: '이번 달 지각·연차 사용을 팀별로 한 장에 요약해요.', tag: '근태·휴가 · 월간', icon: I('calendar'), prompt: '이번 달 근태와 휴가 사용 현황을 팀별로 요약해 줘. 지각, 연차 사용, 남은 연차를 표로 보여 줘.' },
      { title: '영업직 성과 리포트', desc: '담당자별 매출과 상담 건수를 엮어 월간 성과표를 만들어요.', tag: '통합매출 · 문의 DB', icon: I('trophy'), prompt: '영업 담당자별 이번 달 매출, 상담 건수, 결제 전환율을 묶어 월간 성과 리포트를 만들어 줘.' },
      { title: '채용 공고 초안', desc: '직무와 조건만 알려주면 채용 공고문을 써드려요.', tag: '인사', icon: I('useradd'), prompt: '채용 공고 초안을 써 줘. 직무, 근무 조건, 우대 사항을 알려 줄게. 회사 소개는 교육 기업 한평생그룹으로 써 줘.' },
    ],
  },
];

const tabs = [{ id: 'all', name: '전체', icon: '' }, ...catalog.map(({ id, name, icon }) => ({ id, name, icon }))];
const WINDOW = 4;

export function CatalogPanel({ onStart, disabled }: { onStart: (prompt: string) => void; disabled: boolean }) {
  const [cat, setCat] = useState('all');
  const [start, setStart] = useState(0);
  const max = tabs.length - WINDOW;
  const groups = useMemo(() => catalog.filter((c) => cat === 'all' || c.id === cat), [cat]);
  return (
    <div className="catalog">
      <div className="catalog-tabs">
        <button className="catalog-arrow" onClick={() => setStart(Math.max(0, start - 1))} disabled={start === 0} aria-label="이전 분야">
          <ChevronLeft size={15} />
        </button>
        <div className="catalog-tab-window" role="tablist" aria-label="업무 분야">
          {tabs.slice(start, start + WINDOW).map((t) => (
            <button key={t.id} role="tab" aria-selected={cat === t.id} className={'catalog-tab' + (cat === t.id ? ' active' : '')} onClick={() => setCat(t.id)}>
              {t.icon && <img src={t.icon} alt="" width={16} height={16} />}
              {t.name}
            </button>
          ))}
        </div>
        <button className="catalog-arrow" onClick={() => setStart(Math.min(max, start + 1))} disabled={start >= max} aria-label="다음 분야">
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="catalog-list">
        {groups.map((g) => (
          <section key={g.id} className="catalog-group">
            <div className="catalog-group-head">
              <b>{g.name}</b>
              <span>{g.tasks.length}개</span>
            </div>
            {g.tasks.map((t) => (
              <article className="catalog-card" key={t.title}>
                <div className="catalog-icon">
                  <img src={t.icon} alt="" width={32} height={32} />
                </div>
                <div className="catalog-copy">
                  <h3>{t.title}</h3>
                  <p>{t.desc}</p>
                  <small>{t.tag}</small>
                </div>
                <button className="catalog-start" disabled={disabled} onClick={() => onStart(t.prompt)}>
                  시작
                </button>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
