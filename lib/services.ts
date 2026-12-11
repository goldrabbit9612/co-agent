/** Brand identity is independent of available integration capabilities. */
export type ServiceDefinition = { id: string; name: string; aliases: string[]; description: string; category: string; logo: string; color: string; connectionMode: 'naver-mail' | 'direct'; featured?: boolean };
export const services: ServiceDefinition[] = [
  {
    "id": "hanpyeongsaeng",
    "name": "한평생오피스",
    "aliases": [
      "한평생오피스",
      "한평생 오피스"
    ],
    "description": "매출, 상담, 학사 업무를 한곳에서",
    "category": "우리 회사 업무",
    "logo": "",
    "color": "#e82b88",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "custom",
    "name": "직접 연결",
    "aliases": [],
    "description": "우리 팀의 API 또는 MCP 서버 연결",
    "category": "우리 회사 업무",
    "logo": "",
    "color": "#737983",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "naver-mail",
    "name": "네이버메일",
    "aliases": [
      "네이버 메일",
      "네이버메일",
      "naver mail",
      "navermail"
    ],
    "description": "네이버메일 계정을 연결하고 받은 메일을 확인해요",
    "category": "메일과 일정",
    "logo": "/brands/naver.svg",
    "color": "#03C75A",
    "connectionMode": "naver-mail",
    "featured": true
  },
  {
    "id": "naver",
    "name": "NAVER",
    "aliases": [
      "네이버",
      "naver"
    ],
    "description": "네이버 서비스의 연결 정보를 모아두세요",
    "category": "국내 서비스",
    "logo": "/brands/naver.svg",
    "color": "#03C75A",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "kakaotalk",
    "name": "KakaoTalk",
    "aliases": [
      "카카오톡",
      "카톡",
      "kakaotalk",
      "kakao talk"
    ],
    "description": "팀에서 사용하는 카카오톡 연동을 관리해요",
    "category": "국내 서비스",
    "logo": "/brands/kakaotalk.svg",
    "color": "#FFCD00",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "kakao",
    "name": "Kakao",
    "aliases": [
      "카카오",
      "kakao"
    ],
    "description": "카카오 서비스와 연결할 수 있는 도구를 등록해요",
    "category": "국내 서비스",
    "logo": "/brands/kakao.svg",
    "color": "#FFCD00",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "google",
    "name": "Google",
    "aliases": [
      "구글",
      "google"
    ],
    "description": "업무에 사용하는 Google 연결을 관리해요",
    "category": "문서와 협업",
    "logo": "/brands/google.svg",
    "color": "#4285F4",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "gmail",
    "name": "Gmail",
    "aliases": [
      "지메일",
      "g메일",
      "구글 메일",
      "구글메일",
      "gmail"
    ],
    "description": "메일을 읽고 필요한 업무를 정리해요",
    "category": "메일과 일정",
    "logo": "/brands/gmail.svg",
    "color": "#EA4335",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "drive",
    "name": "Google Drive",
    "aliases": [
      "구글 드라이브",
      "구글드라이브",
      "google drive",
      "googledrive"
    ],
    "description": "업무 파일과 공유 자료를 찾아봐요",
    "category": "문서와 협업",
    "logo": "/brands/googledrive.svg",
    "color": "#4285F4",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "calendar",
    "name": "Google Calendar",
    "aliases": [
      "구글 캘린더",
      "구글캘린더",
      "google calendar",
      "googlecalendar"
    ],
    "description": "다가오는 일정과 회의를 살펴봐요",
    "category": "메일과 일정",
    "logo": "/brands/googlecalendar.svg",
    "color": "#4285F4",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "google-docs",
    "name": "Google Docs",
    "aliases": [
      "구글 문서",
      "구글문서",
      "google docs"
    ],
    "description": "문서에 담긴 내용을 업무에 활용해요",
    "category": "문서와 협업",
    "logo": "/brands/googledocs.svg",
    "color": "#4285F4",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "google-sheets",
    "name": "Google Sheets",
    "aliases": [
      "구글 시트",
      "구글시트",
      "구글 스프레드시트",
      "google sheets"
    ],
    "description": "표와 업무 데이터를 함께 살펴봐요",
    "category": "문서와 협업",
    "logo": "/brands/googlesheets.svg",
    "color": "#34A853",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "youtube",
    "name": "YouTube",
    "aliases": [
      "유튜브",
      "youtube"
    ],
    "description": "영상과 채널 관련 업무를 연결해요",
    "category": "마케팅과 콘텐츠",
    "logo": "/brands/youtube.svg",
    "color": "#FF0000",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "github",
    "name": "GitHub",
    "aliases": [
      "깃허브",
      "깃헙",
      "github"
    ],
    "description": "저장소와 개발 업무를 함께 확인해요",
    "category": "개발과 자동화",
    "logo": "/brands/github.svg",
    "color": "#181717",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "notion",
    "name": "Notion",
    "aliases": [
      "노션",
      "notion"
    ],
    "description": "팀의 문서와 지식을 업무에 활용해요",
    "category": "문서와 협업",
    "logo": "/brands/notion.svg",
    "color": "#000000",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "dropbox",
    "name": "Dropbox",
    "aliases": [
      "드롭박스",
      "dropbox"
    ],
    "description": "팀이 보관한 파일과 자료를 찾아봐요",
    "category": "문서와 협업",
    "logo": "/brands/dropbox.svg",
    "color": "#0061FF",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "zoom",
    "name": "Zoom",
    "aliases": [
      "줌",
      "zoom"
    ],
    "description": "회의 관련 업무와 자료를 모아보세요",
    "category": "문서와 협업",
    "logo": "/brands/zoom.svg",
    "color": "#0B5CFF",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "figma",
    "name": "Figma",
    "aliases": [
      "피그마",
      "figma"
    ],
    "description": "디자인 파일과 협업 내용을 확인해요",
    "category": "마케팅과 콘텐츠",
    "logo": "/brands/figma.svg",
    "color": "#F24E1E",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "trello",
    "name": "Trello",
    "aliases": [
      "트렐로",
      "trello"
    ],
    "description": "보드에 담긴 할 일과 진행 상황을 확인해요",
    "category": "문서와 협업",
    "logo": "/brands/trello.svg",
    "color": "#0052CC",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "jira",
    "name": "Jira",
    "aliases": [
      "지라",
      "jira"
    ],
    "description": "이슈와 프로젝트 진행 상황을 확인해요",
    "category": "개발과 자동화",
    "logo": "/brands/jira.svg",
    "color": "#0052CC",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "asana",
    "name": "Asana",
    "aliases": [
      "아사나",
      "asana"
    ],
    "description": "팀의 업무와 마감일을 확인해요",
    "category": "문서와 협업",
    "logo": "/brands/asana.svg",
    "color": "#F06A6A",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "linear",
    "name": "Linear",
    "aliases": [
      "리니어",
      "linear"
    ],
    "description": "제품 개발 이슈와 업무를 함께 살펴봐요",
    "category": "개발과 자동화",
    "logo": "/brands/linear.svg",
    "color": "#5E6AD2",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "airtable",
    "name": "Airtable",
    "aliases": [
      "에어테이블",
      "airtable"
    ],
    "description": "업무 데이터베이스와 표를 활용해요",
    "category": "문서와 협업",
    "logo": "/brands/airtable.svg",
    "color": "#18BFFF",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "discord",
    "name": "Discord",
    "aliases": [
      "디스코드",
      "discord"
    ],
    "description": "커뮤니티와 팀 대화의 맥락을 확인해요",
    "category": "문서와 협업",
    "logo": "/brands/discord.svg",
    "color": "#5865F2",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "telegram",
    "name": "Telegram",
    "aliases": [
      "텔레그램",
      "telegram"
    ],
    "description": "업무에 필요한 메시지 연동을 관리해요",
    "category": "문서와 협업",
    "logo": "/brands/telegram.svg",
    "color": "#26A5E4",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "instagram",
    "name": "Instagram",
    "aliases": [
      "인스타그램",
      "인스타",
      "instagram"
    ],
    "description": "콘텐츠와 채널 운영 정보를 확인해요",
    "category": "마케팅과 콘텐츠",
    "logo": "/brands/instagram.svg",
    "color": "#FF0069",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "facebook",
    "name": "Facebook",
    "aliases": [
      "페이스북",
      "facebook"
    ],
    "description": "페이지와 마케팅 관련 업무를 연결해요",
    "category": "마케팅과 콘텐츠",
    "logo": "/brands/facebook.svg",
    "color": "#0866FF",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "zapier",
    "name": "Zapier",
    "aliases": [
      "자피어",
      "재피어",
      "zapier"
    ],
    "description": "앱 사이의 반복 업무를 연결해요",
    "category": "개발과 자동화",
    "logo": "/brands/zapier.svg",
    "color": "#FF4F00",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "hubspot",
    "name": "HubSpot",
    "aliases": [
      "허브스팟",
      "hubspot"
    ],
    "description": "고객과 영업 업무를 함께 살펴봐요",
    "category": "영업과 고객관리",
    "logo": "/brands/hubspot.svg",
    "color": "#FF7A59",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "stripe",
    "name": "Stripe",
    "aliases": [
      "스트라이프",
      "stripe"
    ],
    "description": "결제 관련 조회용 연결을 관리해요",
    "category": "영업과 고객관리",
    "logo": "/brands/stripe.svg",
    "color": "#635BFF",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "paypal",
    "name": "PayPal",
    "aliases": [
      "페이팔",
      "paypal"
    ],
    "description": "결제 내역 조회용 연결을 관리해요",
    "category": "영업과 고객관리",
    "logo": "/brands/paypal.svg",
    "color": "#002991",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "shopify",
    "name": "Shopify",
    "aliases": [
      "쇼피파이",
      "shopify"
    ],
    "description": "스토어와 주문 관련 업무를 연결해요",
    "category": "영업과 고객관리",
    "logo": "/brands/shopify.svg",
    "color": "#7AB55C",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "wordpress",
    "name": "WordPress",
    "aliases": [
      "워드프레스",
      "wordpress"
    ],
    "description": "사이트와 콘텐츠 업무를 함께 살펴봐요",
    "category": "마케팅과 콘텐츠",
    "logo": "/brands/wordpress.svg",
    "color": "#21759B",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "confluence",
    "name": "Confluence",
    "aliases": [
      "컨플루언스",
      "confluence"
    ],
    "description": "팀의 지식과 프로젝트 문서를 확인해요",
    "category": "문서와 협업",
    "logo": "/brands/confluence.svg",
    "color": "#172B4D",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "clickup",
    "name": "ClickUp",
    "aliases": [
      "클릭업",
      "clickup"
    ],
    "description": "할 일과 프로젝트 진행 상황을 확인해요",
    "category": "문서와 협업",
    "logo": "/brands/clickup.svg",
    "color": "#7B68EE",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "box",
    "name": "Box",
    "aliases": [
      "박스 클라우드",
      "box"
    ],
    "description": "업무 문서와 공유 파일을 활용해요",
    "category": "문서와 협업",
    "logo": "/brands/box.svg",
    "color": "#0061D5",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "claude",
    "name": "Claude",
    "aliases": [
      "클로드",
      "claude"
    ],
    "description": "Anthropic Claude의 업무 연결을 관리해요",
    "category": "AI 서비스",
    "logo": "/brands/claude.svg",
    "color": "#D97757",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "gemini",
    "name": "Gemini",
    "aliases": [
      "제미나이",
      "gemini"
    ],
    "description": "Google Gemini의 업무 연결을 관리해요",
    "category": "AI 서비스",
    "logo": "/brands/googlegemini.svg",
    "color": "#8E75B2",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "perplexity",
    "name": "Perplexity",
    "aliases": [
      "퍼플렉시티",
      "perplexity"
    ],
    "description": "정보 탐색과 관련 자료를 살펴봐요",
    "category": "AI 서비스",
    "logo": "/brands/perplexity.svg",
    "color": "#1FB8CD",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "make",
    "name": "Make",
    "aliases": [
      "메이크 자동화",
      "make.com"
    ],
    "description": "앱 간 자동화에 필요한 연결을 관리해요",
    "category": "개발과 자동화",
    "logo": "/brands/make.svg",
    "color": "#6D00CC",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "n8n",
    "name": "n8n",
    "aliases": [
      "엔에잇엔",
      "n8n"
    ],
    "description": "우리 팀의 워크플로와 연결해요",
    "category": "개발과 자동화",
    "logo": "/brands/n8n.svg",
    "color": "#FF91AC",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "slack",
    "name": "Slack",
    "aliases": [
      "슬랙",
      "slack"
    ],
    "description": "채널 속 대화를 업무의 맥락으로",
    "category": "문서와 협업",
    "logo": "/brands/slack.png",
    "color": "#4A154B",
    "connectionMode": "direct",
    "featured": true
  },
  {
    "id": "outlook",
    "name": "Outlook",
    "aliases": [
      "아웃룩",
      "outlook"
    ],
    "description": "업무 메일과 일정에 필요한 연결을 관리해요",
    "category": "메일과 일정",
    "logo": "/brands/outlook.svg",
    "color": "#0078D4",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "teams",
    "name": "Microsoft Teams",
    "aliases": [
      "마이크로소프트 팀즈",
      "팀즈",
      "microsoft teams"
    ],
    "description": "회의와 팀 대화 관련 업무를 연결해요",
    "category": "문서와 협업",
    "logo": "/brands/teams.svg",
    "color": "#6264A7",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "excel",
    "name": "Microsoft Excel",
    "aliases": [
      "마이크로소프트 엑셀",
      "엑셀",
      "microsoft excel",
      "excel"
    ],
    "description": "스프레드시트와 업무 데이터를 활용해요",
    "category": "문서와 협업",
    "logo": "/brands/excel.svg",
    "color": "#217346",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "onedrive",
    "name": "Microsoft OneDrive",
    "aliases": [
      "원드라이브",
      "onedrive",
      "one drive"
    ],
    "description": "회사 파일과 공유 자료를 살펴봐요",
    "category": "문서와 협업",
    "logo": "/brands/onedrive.svg",
    "color": "#0078D4",
    "connectionMode": "direct",
    "featured": false
  },
  {
    "id": "openai",
    "name": "ChatGPT",
    "aliases": [
      "챗GPT",
      "챗지피티",
      "chatgpt",
      "openai"
    ],
    "description": "OpenAI ChatGPT 관련 업무 연결을 관리해요",
    "category": "AI 서비스",
    "logo": "/brands/openai.svg",
    "color": "#000000",
    "connectionMode": "direct",
    "featured": false
  }
];
const legacyIds: Record<string, string> = { 'hanpyeongsaeng-office': 'hanpyeongsaeng', 'naver_mail': 'naver-mail', 'navermail': 'naver-mail', 'google-drive': 'drive', 'google-calendar': 'calendar', 'googledrive': 'drive', 'googlecalendar': 'calendar' };
export function getService(id?: string): ServiceDefinition { return services.find(service => service.id === (legacyIds[id || ''] || id)) || services[1]; }
const normalized = (text: string) => text.toLocaleLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Most-specific brand name wins; Latin names must be whole words. */
export function detectService(text: string): ServiceDefinition | undefined {
 const source = normalized(text);
 const candidates = services.flatMap(service => service.aliases.map(alias => ({ service, alias: normalized(alias) }))).sort((a, b) => b.alias.length - a.alias.length);
 return candidates.find(({ alias }) => { if (!alias) return false; const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return /[가-힣]/.test(alias) ? source.includes(alias) : new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(source); })?.service;
}
