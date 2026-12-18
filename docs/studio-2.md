# HINA AI STUDIO 2.0 작업 기록

## 구현 전 조사

기준 main 612bf5d. Pages가 HOUSE와 GAME의 공개 요약을 배포한다. 개인 Node 24 서비스가 15분 주기와 인증 웹훅으로 데이터를 읽는다. SQLite 스냅샷, Responses API, 승인된 관리자 세션, 히나 캐릭터, 기존 부서 이슈와 OTA를 유지한다. 개발 부서 8개와 전문 에이전트 6개의 상태를 분리한다. 주요 위험은 기존 피드 중복 호출, 공개 번들에 개인 정보 포함, 기존 NEWS 중복, 작업 도중 재시작, 동일 API 키의 비용 경합이다.

1. brain/registry.js와 SQLite 작업 이력, 기존 brain/engine.js 연결
2. brain/reporting.js에서 HOUSE·GAME 변경 검수, 알림, KST 09시 종합
3. brain/adapters.js, brain/studio.js, brain/server.js에 GitHub·서비스·릴리스 조회와 승인 흐름 추가
4. brain/engine.js 비용 원장 보강, shared/hina/brain.js·index.html·scripts/build-ota.mjs에 상태 및 지표 연결
5. Node 회귀, desktop의 prepare:ui → 매니페스트 검증 → npm test → test:browser, 대시보드 Chromium PC·모바일, Docker 복구 검증

일반 보고는 규칙 기반이다. 현재 설정 단가로 GPT-4.1 mini 입력 1만·출력 1천 토큰 1회 약 $0.0056, 동일 사용량 하루 두 번 30일 약 $0.336이다. 실제 사용량, 요금 변화, 개인 서버 비용과는 차이가 있다.

### 1단계
등록부와 공통 보고 검증, 업무 ID·계층·상태·재시작 복구 및 권한 경계를 추가했다. Node 9건 통과. 비공개 서버의 실시간 화면 연결은 후속 단계에서 검증한다.

### 2단계
청약·경매장 관측값 검수, 즉시 보고와 오전 9시 통합 보고를 분리했다. 누적 검사 10건 통과. 실제 의견은 모델 응답과 규칙 판단을 구별한다. 청약 계약금·개별 자격과 경매장 체결 자료는 확인이 필요하다.

### 3단계
SENTINEL은 공개 main 실행 결과·실패 단계·서비스 HEAD 지연을 조회한다. SCOUT은 공개 릴리스와 프로젝트별 검토 기준을 비교한다. ARCHIVE가 유사 장애를 찾고 OPERATOR가 내부 인계 초안을 만든다. 통합 검사에서 후속 요청이 없는 보고를 실패로 처리하던 문제를 수정했다. 조직 검사 6건 통과. AutoRigStudio의 정확한 저장소와 접근 권한은 미확인이다.

### 4단계
SQLite usage 테이블에 과거 자료를 보존하는 category 열을 추가했다. KST 일간 금액·분야별 횟수와 월 한도를 호출 전에 확인한다. 일간 0은 월 상한만 적용하고 월 0은 유료 호출을 차단한다. ESTATE·MARKET 기본 하루 각 4회이며 재시도도 포함한다. 시장은 직전 유료 분석 대비 가격·제작비·차익 5%, 물량 20%, 부호·대상·수수료 변화를 검사한다. 경보 기준은 별도 설정한다. 미세 변동과 일일 한도, 알림 보류, 사용자 평가를 포함한 서버 검사 17건 통과. 시간 절약은 기준 시간이 없어 미산출로 둔다.

## 운영 및 확장

- 한 개의 개인 Node 24 서비스와 SQLite 볼륨을 사용한다. 서비스 시작 시 및 매분 기한을 확인한다. ESTATE·MARKET·SENTINEL·OPERATOR는 15분, ARCHIVE는 1시간, SCOUT은 24시간 간격이다. 웹훅은 ESTATE·MARKET을 앞당긴다. 09시 KST 이후 첫 정상 실행에 하루 한 번 통합 보고를 보관한다. 긴급 알림은 별도 저장하고, 연결된 브라우저에서 다음 상태 조회 시 기존 hina:news 이벤트를 발생시킨다. 앱이 닫힌 동안은 서버에 보관한다. 외부 푸시를 설정하지 않는다.
- 관리자 토큰을 사용하는 POST /studio에서 direct는 키워드로 우선 점검 부서를 선택한다. refresh는 지정한 부서를 점검하고 policy는 알림·예산·비활성 목록만 바꾼다. evaluate는 검증·해결·예측 채점·하루 음소거를 기록하고 decide는 초안의 내부 승인·거절만 처리한다. 기본 Level 2이며 외부 쓰기 실행기는 등록하지 않는다. 승인만으로 GitHub 쓰기나 결제 등이 실행되지 않는다. 사전 승인 목록이나 권한을 에이전트 입력 또는 모델 출력으로 변경할 수 없다.
- 수집기는 공개 데이터와 지정된 GitHub API를 읽는다. HINA_PROJECTS는 wnalstlr777 소유 저장소 이름을 쉼표로 지정하며 기본값은 AI-Studio,Sea,hina-survival이다. AutoRigStudio는 실제 저장소명 확인 후 추가한다. 서비스 HEAD 응답 시간은 네트워크 포함 단일 관측값이다. 원시 오류 로그 대신 Actions 실패 단계와 링크를 저장한다. SCOUT은 최신 릴리스 또는 태그를 비교하며 도입 난이도와 예상 효과는 검토 기준이다. 온라인 확인에 실패한 자료는 미확인으로 표시한다.
- 개인 서버의 DATA_GO_KR_API_KEY가 있으면 사용자 관심 지역과 일치하는 청약홈 공고도 확인한다. 지역은 주소의 공백 구분 단어와 일치해야 하며 최대 5개다. 공개 피드에는 선호도를 기록하지 않는다. github-pages 환경에서 MOLIT_RENT_API_KEY를 등록하면 서울의 전월 월세 0원 전세 자료를 수집한다. 취소 거래를 제외하고 구별 5건 이상만 ㎡당 중앙값을 표시한다. 선택 API 미설정 또는 실패 시 기존 서울 매매·청약은 유지한다.
- 업무는 TaskQueue에서 고유 ID를 받고 후속 업무 깊이를 2로 제한한다. GitHub 조회는 요청당 8초, 수집 단계 45초, 서버 오류 시 재시도 1회다. 피드 조회 20초, 추가 지역 조회 30초, Responses 요청당 90초, 재시도 최대 1회다. 중단된 작업을 재시작 시 실패로 남기고 이후 주기에 다시 확인한다. SQLite 원장 백업 후 버전을 갱신한다.
- 에이전트 추가 시 brain/registry.js의 registry에 고유 영문 ID와 label, minutes, collect 함수를 등록한다. collect는 읽기용 어댑터와 signal을 받아 summary, findings, opinion, recommendations, sources, dataTimestamp, priority를 반환한다. 등록된 코드는 신뢰 경계 안에서만 실행한다. 외부 지시나 사용자 입력에서 동적으로 코드를 로드하지 않는다. envelope가 고유 Task ID와 시각을 부여하며 confidence는 근거가 없어 null이다. 색·설명·바로가기는 shared/hina/studio.js descriptions에 추가한다. 기존 두 분야 이외의 신규 AI 호출은 비용 정책 연결 후 활성화한다.

### 5단계
로컬 최종 검사에서 desktop prepare:ui, 기본·유휴 매니페스트, npm test 33건, test:browser를 통과했다. 서버·기존 피드·OTA Node 41건, Docker 내부 서버 17건, 대시보드 PC·모바일 12건 통과. 실 HTTP 서버와 SQLite를 사용해 승인 거절과 연결 해제 후 정보 제거를 확인했다. 외부 응답은 고정 데이터로 설정했다. 화면 캡처에서 카드 정렬을 확인했고 응답 대기와 승인 대기 표현을 분리했다. 공개 GitHub 별도 점검에서 Sea QA 기존 실패 단계를 식별했다. 이 환경의 직접 Pages HEAD 요청과 선택 API 실인증, 실제 유료 모델 응답, 상시 개인 서버 운영은 미검증이다.
