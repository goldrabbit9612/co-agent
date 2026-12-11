# 자몽 개발 및 배포

- GitHub `goldrabbit9612/co-agent`의 `main`을 개발 기준으로 사용한다. Codex에서 이 저장소를 열고 브랜치에서 작업한다.
- Node.js 22.13 이상에서 `npm ci`, `npm run dev`로 개발한다. 배포 전 `node_modules/.bin/tsc --noEmit`, `node --experimental-transform-types --test tests/*.test.ts`, `npm run build`로 확인한다.
- Site 프로젝트 ID는 `appgprj_6b1c42278ce08191a2f32ad2e57b99a0`이다. 운영 주소는 https://jamong-work-ai.yan9612211214412.chatgpt.site 이다. `.openai/hosting.json`의 프로젝트 ID와 D1 `DB`, R2 `BUCKET` 바인딩을 유지한다.
- 배포 작업에서는 Sites 도구로 기존 프로젝트와 접근 범위를 확인하고, 해당 Site의 쓰기 권한을 발급받아 Sites 소스 도구로 별도 체크아웃을 연다. GitHub의 승인된 커밋 범위를 `git diff --binary <이전 GitHub 커밋>..<배포할 GitHub 커밋>`으로 내보내고 Site 체크아웃에서 `git apply --3way`로 반영한다. 첫 기준은 GitHub의 전체 소스 가져오기 커밋과 Site 커밋 `0a05ea24616855ae7ba0d95acb9f169b60bcfc78`이다. 이미 Site에서 변경된 파일에 충돌이 생기면 두 변경을 확인해 합친다.
- Sites 소스 도구로 빌드, 커밋, 업로드 및 배포 아카이브 생성을 진행한다. 기존 Site의 접근 범위에 맞는 배포 도구를 사용하고 성공 상태를 확인한다. 배포할 때마다 GitHub 커밋과 Site 커밋을 함께 기록한다. GitHub 푸시와 운영 배포는 각각 실행한다.
- API 키와 커넥터 인증정보는 기존 Site 런타임과 커넥터 서버에 둔다. 로컬 환경 파일, 키, DB 덤프, 업로드 데이터, 빌드 산출물은 커밋하지 않는다.
