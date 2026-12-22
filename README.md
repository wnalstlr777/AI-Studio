# AI-Studio — MS 사무실

- [MS 사무실 대시보드](https://wnalstlr777.github.io/AI-Studio/)
- [히나 Windows 비서 설치 파일·실행 안내](desktop/README.md)
- [Sea QA 설정](projects/sea.md)

## HINA MIND 로컬 미리보기

HINA-AI-CORE와 AI-Studio를 나란히 둡니다. 이미 설치된 CORE Python 환경으로 실제 학습 요약을 내보냅니다.

```bash
# HINA-AI-CORE 저장소 루트
.venv/bin/python -m training.mind_snapshot --watch --output ../AI-Studio/.local/hina-mind.json

# 별도 터미널에서 AI-Studio 저장소 루트
python3 -m http.server 8765 --bind 127.0.0.1
```

같은 컴퓨터의 브라우저에서 `http://127.0.0.1:8765/`를 엽니다. 로컬 피드는 [CORE 스냅샷 형식 v1](https://github.com/wnalstlr777/HINA-AI-CORE/blob/main/schemas/mind-snapshot-v1.schema.json)을 사용합니다. 로컬 집계는 Git에서 제외됩니다. 로컬 파일 없이 열면 공개 집계를 표시합니다.

## HINA MIND 공개 집계 갱신

CORE 루트에서 **공개가 승인된 체크포인트**를 명시해 공개용 파일을 생성합니다.

```bash
.venv/bin/python -m training.mind_snapshot --public \
  --checkpoint 'checkpoints/best(2).npz' \
  --output ../AI-Studio/mind/survival-summary.json

# AI-Studio 저장소 루트
node scripts/validate-mind-summary.mjs
git diff -- mind/survival-summary.json
```

공개 파일은 저장일(UTC), 완료 에피소드 수, 정책 업데이트 수와 최근 탐험 없는 평가의 집계만 포함합니다. 원본 NPZ, 로컬 식별자, 시각, 평가 이력, 개인 기록은 공개 경로 밖에 둡니다. 집계를 검토해 `main`에 반영하면 Pages가 검증 후 배포하고, 열려 있는 대시보드는 1분마다 공개 파일을 재확인합니다. 로컬 감시 모드는 공개 파일을 자동으로 올리지 않습니다.

영역은 `mind/domains.js`에 정의합니다. 실제 데이터가 연결되면 바깥 원에 경험, 안쪽 원에 검증된 능력을 표시합니다. 생존 경험은 100만 에피소드까지 고정 로그 눈금, 정책 평가는 10일까지 고정 선형 눈금을 사용합니다. 상한을 넘으면 원호가 포화되어도 실제 값은 계속 표시됩니다.

Windows 비서의 캐릭터 클릭은 기본 브라우저에서 이 Pages 주소를 엽니다. 데스크톱 창의 화면은 설치본에 포함됩니다. 에셋과 웹 화면의 갱신에는 기존 원격 애니메이션 경로와 Pages를 사용합니다.

## HINA OTA 및 PWA

PC와 모바일의 공용 웹 기능은 [OTA 배포·서명 절차](docs/hina-ota.md)를 따릅니다.
Pages 설치본을 로컬에서 확인하려면 커밋한 소스로 `bash scripts/stage-pages.sh /tmp/hina-web-preview`를 실행한 후 그 디렉터리를 HTTP로 서비스합니다.

## 지금 하는 게임 · 와우 포에버

대시보드는 한국 호드 경매장 스냅샷을 바탕으로 오늘의 재료 파밍·제작·재판매 후보를 짧게 표시합니다. 시세 수집은 매일 오전 6시 23분(KST)에 예약되며, 실제 시작 시각은 GitHub 스케줄러 상황에 따라 달라질 수 있습니다.

- `github-pages` 환경 시크릿에 Battle.net 애플리케이션의 `WOW_BLIZZARD_CLIENT_ID`와 `WOW_BLIZZARD_CLIENT_SECRET`을 설정합니다. 공개 배포 파일에는 수치 요약만 포함합니다.
- 매일 한국 호드 경매장 목록을 조회하고, 일반 매물과 상품 매물의 중복 경매 ID를 제거한 등록 건수가 가장 많은 곳을 고릅니다. 일부 경매장만 읽히면 해당 수집은 완료로 처리하지 않습니다.
- 파밍은 관측된 상위 채집 재료의 개당 예상 수령액을 보여줍니다. 변환·제작은 포에버 게임 데이터에서 확인한 제련·연금술 레시피를 비교합니다. Forever API가 제공하는 제작법은 현재 재료와 생산량을 사용하고, 미제공 항목은 Skillwright에 기록된 게임 데이터로 계산합니다. 실제 매물의 가격과 수량을 따라 한 번 제작할 재료비를 계산하며, 변환의 재사용 대기는 게임에서 확인해야 합니다.
- 재판매 후보는 여러 매물이 등록된 거래 재료 중 최저가 물량이 적고 수수료 5%를 뺀 개당 예상 차익이 매입가의 15% 이상인 항목입니다. 기준가는 등록가의 수량 가중 중앙값이며 체결가는 포함되지 않습니다. 수집 실패 시 새 시세를 만들지 않습니다.

[Forever API 경로 참고](https://us.forums.blizzard.com/en/blizzard/t/wow-forever-api-what-works-so-far-plus-a-ts-client/60334) · [시세·제작 자료](https://thott.bot/)

GAME의 **쿨타임 제작 수익**은 같은 한국 호드 경매장 스냅샷에서 완제품 최저 등록가와 재료 매입비를 비교합니다. 달빛 옷감 95시간, 아케이나이트·군단석 주괴 47시간(공유), 정제 소금 71시간을 사용합니다. 실제 체결가는 제공되지 않습니다. 수수료를 변경하려면 `github-pages` 환경 변수 `WOW_COOLDOWN_FEE_BPS`에 베이시스 포인트를 지정합니다(기본 500 = 5%). 최근 30일의 관측값을 최대 30개 보관하며 같은 경매장의 최근 7일 기록을 상세에 표시합니다. [포에버 쿨타임 데이터](https://github.com/ThreeLightsInTheDark/ProfessionsForever/blob/19e7361d61b36874912ab5053d1bf4f4f41a893f/Data/Cooldowns.lua)

### GAME · 쿨타임 제작 추세

- `WOW_COOLDOWN_HOURS`에 아이템 ID별 정수 시간을 JSON으로 지정할 수 있습니다. 예를 들어 `{"14342":95,"12360":47,"251290":47,"15409":71}`입니다. 생략한 항목은 `games/wow-cooldowns.js`의 기본값을 사용합니다.
- `wow-daily.json`의 `cooldown.history`는 기존 원본 보관 범위를 유지합니다. `cooldown.days`는 경매장과 KST 날짜별로 관측값을 집계해 원본 만료 뒤에도 보관합니다. 시세는 각 시점의 최저 개당 등록가이며 일별 최저·최고·마지막 값과 중앙값을 기록합니다. 원가·수수료·순이익·하루 수익은 관측 시점별 계산 결과의 중앙값입니다. 단위는 코퍼입니다. 피드가 4MiB 한도에 이르면 기존 배포를 유지하므로 그 전에 이력을 분리해야 합니다.
- 등락률은 현재 등록가와 해당 날짜 중앙값을 비교합니다. 이동평균은 연속 관측일만 사용합니다. 30일 연속 관측 후 7일·30일 평균의 중간값에 주간 평균 변화량의 절반을 더하고, 최근 7일 최대 절대편차만큼 범위를 둡니다. 통계적 신뢰구간이나 체결가 예측을 의미하지 않습니다.
- 전체 비교에서 캐릭터별로 공유 쿨타임당 하나를 선택합니다. 설정은 현재 브라우저에만 저장됩니다. 하루와 30일 합계는 각각 기존 제작별 환산값을 더하므로 코퍼 절사에 따라 표시된 하루 합계의 30배와 조금 다를 수 있습니다.

### GAME · 전문기술 수익 분석

기존 한국 호드 경매장 스냅샷과 같은 경매장 ID·관측 시각을 사용한다. 기본 수집 시각은 매일 06:23 KST다. GitHub Pages 변수 `WOW_REFRESH_HOURS`(1~168)를 지정하면 기존 HOUSE 예약 시각에도 수집 여부를 검사하고 지정 시간 이상 지난 경우에만 다시 수집한다. 화면의 확인 주기(기본 60분)는 배포된 파일만 읽는다. Blizzard 인증 정보는 브라우저로 보내지 않는다.

- [Skillwright](https://github.com/vBaustad/Skillwright/tree/main/Data) 포에버 빌드 1.60.1.71346의 제작법과 추출 그룹을 사용한다. [라이선스](games/forever/LICENSE). 같은 빌드의 소스에서 `python3 games/forever/import.py /path/to/Skillwright`로 재생성한다. 빌드를 바꿀 때 추출 자료도 다시 검토한다.
- 기존 수집기가 중복 경매 ID와 변형 아이템을 거른 후 포에버 아이템 API에서 수집당 최대 240개의 미조회 ID를 순차 조회한다. 등급·장비 분류·아이템 레벨로 그룹을 찾고 착용 레벨은 별도로 표시한다. 거래용품 7/12는 재료로 자동 등록한다. 소모품은 제작법과 현재 매물이 모두 필요하다. 미조회 장비는 조회 완료 후 표시한다.
- 재료 평균가는 등록 수량 가중 평균이다. 매입은 저가순 최대 64개 가격 구간 또는 묶음까지 계산하며 부족하면 보류한다. 두루마리 직접 제작과 구매 중 싼 쪽을 사용한다. 상점 가격과 남는 묶음의 잔존 가치는 반영하지 않는다. 추천 합계는 표시 순서에 따른 한 번씩의 매입 계획이며 전역 최적해를 보장하지 않는다.
- 판매 수수료는 기존 `WOW_COOLDOWN_FEE_BPS`를 초기 가정으로 사용한다. 서버 정책이 확인되기 전에는 새 패널의 추천을 보류한다. 기타 비용은 1회 고정액이다. 체결가·실제 거래량·판매 성공률은 현재 피드에서 확인할 수 없다.

**추출 자료 관리** — 클라이언트에는 그룹만 있고 확률은 없다. 검증되지 않은 클래식 확률을 넣지 않는다. `games/forever/drops.json`의 빈 그룹은 보류 상태다. 포에버 SkillwrightDB.de에서 캐릭터 정보를 제외한 집계만 JSON으로 내보내 최상위에 `game`(wow-forever), `build`, `source`(관측 출처), `de`를 둔다. `de`는 그룹 ID별로 추출 횟수 `n`과 재료 ID별 `mats`(seen, total, min, max)를 담는다.

```sh
node games/forever/observations.js /path/to/forever-observations.json > /tmp/forever-review.json
node --test games/wow-market.test.js games/profit.test.js
```

한 번에 한 종류가 나온 완전한 표본만 변환한다. 확률은 출현 비율을 만분율로 반올림하고 수량은 실제 관측 평균을 쓴다. 표본은 기본 미검증이다. 출처·빌드·그룹·분포·수량과 재료 ID를 검토한 뒤 해당 그룹만 drops.json에 병합한다. 검증이 끝난 그룹만 `verified`를 true로 설정한다. 게임 내 매매는 자동화하지 않는다.

## HINA AI BRAIN

[개인 서버 설치 및 운영](brain/README.md) · 청약과 GAME의 개인화 의견, 비용 관리 및 기억 저장에는 별도 서버가 필요합니다.

### GAME · 내 캐릭터

한국 포에버 ‘잠만 요’의 공개 전정실 항목만 GitHub Pages 갱신 시 수집합니다. 공개 기록 새로고침은 마지막 배포본을 다시 읽습니다. 즉시 원본을 갱신하려면 Pages 작업을 수동 실행하거나 [개인 서버](brain/README.md)에 연결하고 캐릭터 갱신을 누르세요. 추가 캐릭터의 등록과 관리는 개인 서버 전용입니다.

성장 그래프는 KST의 마지막 정상 관측을 사용합니다. 레벨 없는 장비의 평균과 관측하지 않은 날짜는 채우지 않습니다. 제작 가능 조건은 현재 숙련도와 확인된 제작법 이름으로 비교하며, 재료 보유 여부와 실제 남은 시간은 게임에서 확인해야 합니다. 방금 제작을 누르면 같은 쿨타임을 공유하는 제작법에 기록이 적용됩니다. 36시간이 지난 자료와 조건이 불확실한 제작법은 예상 합계에서 제외합니다. 히나의 오늘 할 일은 관측값을 비교하는 규칙으로 생성하며 유료 모델을 호출하지 않습니다.

### GAME 보호 성기사 장비 비교

내 캐릭터에서 한국 호드 60레벨 성기사의 공개 장비를 보호 탱커 기준으로 비교합니다. 현재 특성을 추론하지 않습니다. games/forever-bis.js에 포에버 전용 출처와 페이즈, 검증일, 부위별 아이템 ID를 고정했습니다. 새 페이즈에서는 순위와 가중치, 세트 효과, 획득처를 다시 확인해야 합니다. 효과 발동 빈도, 입장 가능 여부와 귀속은 추정하지 않습니다.

Pages 빌드가 기존 Battle.net 인증으로 한국어 아이템 정보와 아이콘을 주 단위로 확인합니다. wow-bis.json은 공용 아이템 자료와 경매장 등록가 및 재료비만 저장합니다. 장비 시세는 같은 경매장의 한국 시간 기준 일별 중앙값을 91일간 유지합니다. 새 품목의 과거 가격은 채우지 않습니다.
