// 한평생 오피스 메뉴 (임시). 실제 화면은 한평생 오피스 연동 후 하나씩 채운다.
import {
  Activity, Briefcase, CalendarDays, ChartColumn, ClipboardList, Clapperboard, Clock, Database,
  DoorOpen, FileCheck, GraduationCap, House, LayoutGrid, Mail, MessageSquare, Network, Phone,
  Presentation, ScanText, UserRound, type LucideIcon,
} from 'lucide-react';

export type OfficeItem = { id: string; name: string; icon?: LucideIcon; children?: OfficeItem[] };
export type OfficeGroup = { caption: string; items: OfficeItem[] };

export const officeMenu: OfficeGroup[] = [
  {
    caption: '즐겨찾기',
    items: [
      { id: 'sales', name: '통합매출', icon: ChartColumn },
      { id: 'workroom', name: '한평생 워크룸', icon: Briefcase },
      { id: 'inquiry-db', name: '문의 DB', icon: Database },
    ],
  },
  {
    caption: '메뉴',
    items: [
      { id: 'home', name: '홈', icon: House },
      { id: 'workspace', name: '워크스페이스', icon: LayoutGrid },
      {
        id: 'work', name: '업무', icon: ClipboardList, children: [
          { id: 'phone-consult', name: '전화상담', icon: Phone },
          { id: 'work-request', name: '업무요청', icon: ClipboardList },
          { id: 'minutes', name: '회의록', icon: Presentation },
          { id: 'meeting-room', name: '회의실 예약', icon: DoorOpen },
          { id: 'receipt-ocr', name: '영수증 OCR', icon: ScanText },
          { id: 'content-studio', name: '콘텐츠 스튜디오', icon: Clapperboard },
          { id: 'live-sales', name: '실시간 매출 현황', icon: Activity },
        ],
      },
      { id: 'mail', name: '메일', icon: Mail },
      { id: 'board', name: '게시판', icon: MessageSquare },
      { id: 'calendar', name: '캘린더', icon: CalendarDays },
      { id: 'attendance', name: '근태·휴가', icon: Clock },
      { id: 'approval', name: '전자결재', icon: FileCheck },
      { id: 'hr', name: '인사', icon: UserRound },
    ],
  },
  {
    caption: '사업부',
    items: [
      { id: 'credit-bank', name: '학점은행제 사업부', icon: GraduationCap },
      { id: 'org-chart', name: '조직도', icon: Network },
    ],
  },
];

export function findOfficeItem(id: string): { item: OfficeItem; parent?: OfficeItem } | undefined {
  for (const group of officeMenu) {
    for (const item of group.items) {
      if (item.id === id) return { item };
      const child = item.children?.find((c) => c.id === id);
      if (child) return { item: child, parent: item };
    }
  }
  return undefined;
}
