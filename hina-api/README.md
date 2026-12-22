# hina-api

한국 포에버 계정용 독립 Worker입니다. Sea의 설정이나 라우트를 사용하지 않습니다. 프로덕션의 WOW_CLIENT_ID, WOW_CLIENT_SECRET(Secret), WOW_REDIRECT_URI는 Cloudflare에서만 관리합니다. 콜백은 https://hina-api.wnalstlr777.workers.dev/oauth/battle-net/callback 입니다. 요청 URL에 인증 코드가 포함될 수 있으므로 원문 요청 로그와 분석 도구를 활성화하지 마세요.

## 배포

GitHub Actions의 Deploy hina-api를 main에서 수동 실행합니다. 저장소 Actions Secrets에 CLOUDFLARE_ACCOUNT_ID와 해당 계정의 Workers Scripts Edit 권한을 가진 CLOUDFLARE_API_TOKEN이 필요합니다. Wrangler는 기존 변수를 유지합니다. Cloudflare Workers Builds를 이용할 경우 저장소 루트에서 빌드 명령은 `npm ci --prefix hina-api && npm test --prefix hina-api`, 배포 명령은 `npm run deploy --prefix hina-api`입니다. 최초 배포에서 SQLite Durable Object 바인딩 PRIVATE를 생성합니다. 배포 후 `node hina-api/verify.mjs`로 로그인을 따라가지 않고 보호 상태와 리디렉션을 검사할 수 있습니다.

## 실제 확인

Worker 첫 화면에서 공식 로그인을 선택하고 wow.profile에 동의합니다. HTTP 200, 한국 포에버 네임스페이스, 목록과 상세 프로필 ID가 모두 확인되어야 상세 정보가 표시됩니다. 표시된 인원과 게임 내 목록을 비교합니다. 빈 목록, 접근 거부, 불일치는 지원 여부를 확정할 수 없습니다. 이름 등록은 기존 개인 서버에서 계속 가능합니다.

세션은 Secure, HttpOnly 쿠키로 구분합니다. 토큰은 세션 전용 Durable Object에 만료 시각까지 저장하며 갱신 토큰은 보관하지 않습니다. 6시간마다 목록을 갱신하며 상세 조회에 실패하면 1시간 후 다시 시도합니다. 만료 후 재로그인해야 합니다. 연동 해제는 이 브라우저의 세션과 예약을 삭제합니다. 전체 앱 권한 철회는 Battle.net 연결 관리에서 진행합니다. 계정 및 캐릭터별 성장 기록은 별도 비공개 저장소에 남으며, 새 관측 시 최근 91일만 유지합니다. 본캐 선택은 로그인 세션 단위입니다.

## 테스트

`npm ci --prefix hina-api && npm test --prefix hina-api`로 Worker 빌드와 모의 OAuth 테스트를 실행합니다. 브라우저 검수는 루트의 Playwright 의존성 설치 후 hina-api 디렉터리에서 `npx wrangler dev --local --port 8796`을 시작하고 루트에서 `node hina-api/browser.mjs`를 실행합니다. 브라우저 테스트의 캐릭터와 계정 응답은 모의 자료입니다.

## GAME 안에서 연결

배포된 히나의 GAME → 내 캐릭터 → Battle.net 계정 연결을 누릅니다. 같은 브라우저에 유효한 동의가 있으면 연결 창이 기존 세션을 확인하고 닫힙니다. 새 로그인에는 공식 동의를 거칩니다. 다음 방문부터 연동 상태 확인, 계정 동기화, 장비 보기, 계정 연동 해제를 본체에서 처리합니다.

대시보드와 Worker는 일회용 연결 요청만 교환합니다. Worker의 로그인 세션과 사이트별로 격리한 대시보드 쿠키는 HttpOnly이며 Battle.net 토큰은 서버에만 남습니다. 브라우저에서 팝업과 사이트별 쿠키를 허용해야 합니다. 대시보드 쿠키 수명은 최대 24시간이고 실제 권한은 Battle.net 토큰 만료에 따릅니다. 캐릭터 소속은 사용자 토큰으로 확인하고, 상세는 공개 API와 소속 ID를 대조한 후 저장합니다. 로그인 세션마다 별도 수집하며 일부 상세 조회에 실패해도 목록과 이전 기록을 보존합니다.
