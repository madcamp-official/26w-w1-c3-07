# 26w-w1-c3-07

## 공통과제 I : 웹 기반 프로젝트 (2인 1팀)

**목적:** 공통 과제를 함께 수행하며 웹 개발의 전체 흐름을 빠르게 익히고 협업에 적응하기

**결과물:** 기획부터 배포까지 완료된 웹 서비스와 관련 문서 일체

---

## 팀원

<!-- 실명·학교·GitHub 핸들 확정 후 수정 -->

| 이름 | 학교 | GitHub | 역할 |
|---|---|---|---|
| 팀원 1 |  |  | 프론트엔드/UI — 목적 위젯·3단계 경고·온보딩 UI, 디자인 시스템 |
| 팀원 2 |  |  | 로직/엔진 — DOM 관찰·관련성 엔진·세션 상태 관리·스토리지 설계 |

---

## 기획안

- **주제:** 똑바로 (Ttokbaro) — 유튜브 딴길 방지 Chrome 확장 프로그램. 유튜브에 들어온 이유를 잊지 않게 띄워주고, 목적에서 벗어나면 부엉이 마스코트 "똑똑이"가 단계적으로 경고한다 (Manifest V3 + 팝업/옵션 페이지)
- **목적:** 유튜브를 막는 대신 "지금 왜 여기 있는지"를 상시 상기시키는 것. 검색한 순간 검색어가 곧 목적이 되고, 목적과 무관한 영상으로 새면 점진적으로 개입해 목적 부합 시청 비율을 높인다 (확장 OFF 대비 +20%p가 1주차 검증 목표)
- **핵심 기능:**
  - 목적 위젯 — 현재 목적을 우하단에 상시 표시 (pill/카드/편집 3상태, 드래그 스냅)
  - 목적 자동 설정 — 유튜브 검색 실행 시 검색어를 LLM(프로바이더 4종 중 선택)으로 판단·정제해 목적화 (키 없으면 원문 폴백)
  - 이탈 감지 — 영상 제목·채널·태그와 목적의 관련도 점수(0~100) + 행동 신호로 이탈 판정
  - 3단계 경고 — L1 토스트(8초 자동 닫힘) → L2 확인창 → L3 전체화면 게이트(10초 카운트다운), 엄격도 3모드
  - 세션 리포트 — 세션 종료 배너 + 일간/주간 부합률 막대·이탈 로그·CSV 내보내기
  - 설정 — 엄격도 프리셋, 위젯·경고 옵션, 채널 허용 목록, LLM 프로바이더·모델·API 키
  - 온보딩 — 설치 후 유튜브 첫 방문 시 5스텝 오버레이(무료/유료 모델 선택 포함)
- **예상 사용자:** P1 검색형 학습자 (강의·튜토리얼을 검색해 보다가 추천 영상으로 새는 대학생·취준생) / P2 숏츠 헤비 유저 ("짧게 하나만"이 1시간이 되는 직장인)
- **팀원별 역할:** 팀원 1 = 프론트엔드/UI (위젯·경고·온보딩 UI, 디자인 시스템), 팀원 2 = 로직/엔진 (DOM 관찰, 관련성 엔진, 세션 상태 관리, 스토리지 설계)

상세: [docs/01_기획안.md](docs/01_기획안.md)

### 개발 일정

| 날짜 | 목표 |
|---|---|
| Day 1 (12/31) | 완료 — 기획·문서 3종·스캐폴드 + **MVP 전체 구현·통합** (테스트 83개 통과, 빌드 성공) |
| Day 2 (1/1) | 실사용 수동 테스트 (체크리스트 12항목) · 버그 수정 |
| Day 3 (1/2) | 실제 유튜브에서 튜닝: 관련도 임계치·경고 문안·LLM 프롬프트 |
| Day 4 (1/3) | OP-001 LLM 의미 매칭 (선택) + 리포트 고도화 |
| Day 5 (1/4) | 폴리시: 디자인·애니메이션·접근성 |
| Day 6 (1/5) | 베타 배포 (지인 테스트) · 피드백 반영 |
| Day 7 (1/6) | QA·회고·발표 준비 |

---

## 기능 명세서

상세: [docs/02_기능명세서.md](docs/02_기능명세서.md)

| 기능 | 설명 | 우선순위 |
|---|---|---|
| FR-001 목적 위젯 | 현재 목적 상시 표시. pill/카드/편집 3상태, 자유 위치 드래그(FR-012), 플레이어 겹침 시 자동 축소, x는 10분 숨김. 판정 대기 시청시간은 확정 판정으로 소급 귀속 — 이탈 전 게이지는 항상 100% 시작(v0.1.4). 목적 없는 동안은 세션 미기록 — "목적 없음" 카드(회색 게이지·"—"·타이머 미표시·[목적 설정하기])(v0.1.5) | 필수 |
| FR-002 목적 자동 설정 | 검색 실행 감지 시 검색어로 목적 즉시 설정(원문 먼저 표시). 정제 결과 도착 시 교체, 3초 타임아웃·키 없음 시 원문 폴백(조사 제거 왜곡 방지 v0.1.4). 탭 닫힘·무활동 종료 시 종료+1시간 TTL로 목적 보존·재방문 복원(v0.1.3), 사용자 [세션 종료]는 목적·위치 완전 초기화(v0.1.4) | 필수 |
| FR-003 이탈 감지 엔진 | 제목(0.5, 재생목록 병합 FR-011)/채널(0.2)/태그(0.3) 가중 토큰 오버랩 관련도 0~100 + 행동 신호 보정. 55↑ 부합 / 35~54 경계 / 34↓ 이탈. 경계는 LLM 의미 판정 보강(FR-010). 쇼츠 지원·전환 레이스 방어(v0.1.3). 광고 재생 중엔 판정·집계 보류(v0.1.4). 채널명 @ 정규화·URL 기준 즉시 시간 집계·캐시 판정 우선·목적 변경 즉시 재판정(v0.1.5) | 필수 |
| FR-004 3단계 경고 | L1 토스트(8초 자동 닫힘·10분 냉각) → L2 확인창(돌아가기/계속 보기/목적 교체) → L3 게이트(일시정지 + 10초 카운트다운). 엄격도 모드별 조합 + L1·L2·L3 사용 체크박스 실제 반영(v0.1.4). [계속 보기]는 반복 이탈 카운트 유지 → 연속 이탈 시 L3 사다리 작동(v0.1.4). 채널 30분 면제는 세션 경계·SW 재시작에도 유지하며 면제는 경고 표시만 억제(사다리 유지·부합 시간 미가산, v0.1.5). L3 게이트 중 새로고침 후에도 판정·경고 지속(v0.1.5) | 필수 |
| FR-005 세션 리포트 | 세션 종료 배너(총 시청·부합 비율·이탈·복귀) + 일간/주간 리포트, 이탈 로그 테이블, CSV 내보내기. 세션 시작 = 목적 설정 시점 — 목적 없는 시청 구간은 세션·일간 집계에서 제외(v0.1.5) | 필수 |
| FR-006 설정 | 엄격도 프리셋, 위젯 위치·크기, 경고 단계 on/off, 채널 허용 목록, LLM 프로바이더·모델·키(FR-008), 데이터 초기화(일간 집계 포함). LLM 무료/유료 세그먼트 + [온보딩 다시 보기] 클릭 시 유튜브 탭 전환·토스트(v0.1.5) | 필수 |
| FR-007 온보딩 | 설치 후 유튜브 첫 방문 시 5스텝(환영 → 작동 방식 → 엄격도 선택 → 모델 선택: 무료(기본)/유료 → 유료 연결), 건너뛰기 허용, 재방문 미표시 (v0.1.5) | 필수 |
| FR-008 LLM 프로바이더·모델 설정 | Gemini/OpenRouter/OpenAI/Anthropic 4종 + 모델 선택 + 프로바이더별 키·연결 테스트(background 경유) | v0.1.2 |
| FR-009 온보딩 LLM 연결 | 스텝4 모델 선택 — 무료는 같은 화면에서 키 입력·키 없이 완료가 기본값, 유료 선택 시 스텝5 유료 연결(OpenAI·Anthropic) (v0.1.5) | v0.1.2 |
| FR-010 LLM 관련성 판정 | 경계(35~54) 또는 맥락 있는 이탈(검색 직후·재생목록)을 LLM 의미 판정 — 캐시 300건·일일 예산 40회·fail-open | v0.1.2 |
| FR-011 재생목록 신호 | watch 페이지 큐 패널의 재생목록 제목을 제목 토큰에 병합 | v0.1.2 |
| FR-012 위젯 자유 드래그 | 위젯을 원하는 위치로 이동(뷰포트 clamp)·영구 저장, 코너 설정 변경 시 위치 초기화 | v0.1.2 |
| FR-013 홈 목적 물음 | 유튜브 홈(/) 도착·목적 없음 시 우하단 pill("이번엔 무엇을 보러 왔나요?") — [검색으로 정하기](검색창 포커스)/[직접 입력](목적 설정·세션 시작)/[닫기], 홈 방문마다 1회 | v0.1.5 |
| OP-001 LLM 의미 매칭 | → **FR-010으로 승격·구현(v0.1.2)** — 경계 케이스만 LLM 판정 + 캐시 + 일일 예산 | 구현됨 |
| OP-002 숏츠 전용 모드 | 숏츠 해시태그 관련도 + 연속 시청 쿨링오프 | 선택 (보류) |
| OP-005 자유 탐색 모드 | 세션 시작 N분간 경고 유예 — 실사용 데이터 확인 후 구현 재판단 | 선택 (보류) |
| OP-006 내장 AI 실험 | Chrome 내장 Translator(ko→en) + Gemini Nano 분류 — 한국어 품질 미보장, 실험 플래그로만 제공 | 선택 (보류) |

---

## IA 및 화면 설계서

### 서비스 구조 (IA)

브라우저 확장 특성상 "페이지"가 3계층으로 분산된다.

| 계층 | 위치 | 담당 화면 |
|---|---|---|
| L-Injection | youtube.com 위에 주입되는 오버레이 | 온보딩(S1), 목적 위젯(S2), 경고 UI(S3), 세션 종료 배너(S5-A) |
| L-Popup | 툴바 아이콘 팝업 (360px) | 팝업 대시보드(S4) |
| L-Options | chrome-extension:// 전체 페이지 (960px) | 상세 리포트(S5-B), 설정(S6) |

```mermaid
flowchart TD
  ROOT[똑바로 Chrome Extension]
  ROOT --> INJ[L-Injection · youtube.com 오버레이]
  ROOT --> POP[L-Popup · 툴바 팝업]
  ROOT --> OPT[L-Options · 옵션 페이지]
  INJ --> S1[S1 온보딩 · 최초 1회]
  INJ --> S2[S2 목적 위젯]
  INJ --> S3[S3 경고 UI L1/L2/L3]
  INJ --> S5A[S5-A 세션 종료 배너]
  POP --> S4[S4 팝업 대시보드]
  OPT --> S5B[S5-B 상세 리포트]
  OPT --> S6[S6 설정]
  S4 -->|상세 리포트| S5B
  S4 -->|설정| S6
  S5A -->|리포트 보기| S5B
  S3 -->|목적 변경| S2
```

### 페이지별 화면 설계

| 페이지 | 주요 UI 요소 | 사용자 행동 | 비고 |
|---|---|---|---|
| S1 온보딩 | 5스텝 오버레이(환영 → 작동 방식 → 엄격도 선택 → 무료/유료 모델 선택 → 유료 모델 연결), 진행 표시 | [다음]/[건너뛰기], 엄격도·요금제 선택 후 [설정 완료] | 설치 후 유튜브 첫 방문 1회, 재방문 미표시 |
| S2 목적 위젯 | pill(축소) / 카드(확장·부합률 게이지) / 편집(50자·최근 목적 칩) | 클릭 전환, 드래그 이동, 목적 변경·세션 종료 | 우하단 기본 4코너 스냅·위치 저장, 플레이어 겹침 자동 축소, x는 10분 숨김 |
| S3 경고 UI | L1 토스트(좌하단) / L2 확인 다이얼로그(딤+모달) / L3 전체화면 게이트 | [목적으로 돌아가기]·[계속 보기]·[목적 바꾸기] 선택 | L1 8초 자동 닫힘, L2 계속 시 해당 채널 30분 면제, L3 10초 카운트다운 |
| S4 팝업 대시보드 | 현재 목적·상태 도트, 세션 카드(경과·이탈·부합률), 오늘의 요약 3색 바 | 10분 일시정지·세션 종료·목적 변경, 리포트·설정 진입 | 유튜브 탭 밖에서도 접근 |
| S5 배너·리포트 | 종료 배너(시청·부합 비율·이탈·복귀) / 일간·주간 탭, 주간 막대, 이탈 로그 테이블 | [리포트 보기], CSV 내보내기, 통계 초기화 | 배너 6초 자동 소멸, 로그 90일 보관 |
| S6 설정 | 3탭(일반 / 경고·허용목록 / 데이터·고급) | 엄격도·위젯·경고 설정, 채널 허용 목록, LLM 프로바이더·모델·키·연결 테스트, 온보딩 다시 보기 | 변경 즉시 반영 |

상세·와이어프레임: [docs/03_IA_및_화면설계서.md](docs/03_IA_및_화면설계서.md)

---

## DB 스키마

서버·DB가 없다. 모든 데이터는 `chrome.storage.local`에 100% 로컬 저장되며 서버 전송·계정·클라우드 동기화는 없다. 아래 키 목록은 `src/core/types.ts`의 `STORAGE_KEYS`가 단일 기준.

### 테이블 목록

| 키 | 설명 | 데이터 타입 |
|---|---|---|
| ttokbaro:settings | 확장 설정 (엄격도·위젯·경고 on/off·허용 채널·LLM 프로바이더·모델·apiKeys 등) | `Settings` |
| ttokbaro:goal | 현재 세션의 목적 (문구·출처·설정 시각), 미설정 시 null | `Goal \| null` |
| ttokbaro:sessions | 세션 로그 (시청·부합 시간, 이탈/복귀 횟수) — 90일 보관 | `SessionLog[]` |
| ttokbaro:drift-events | 이탈 이벤트 상세 (영상·관련도·경고 단계·결과) — 90일 보관 | `DriftEvent[]` |
| ttokbaro:onboarded | 온보딩 완료 플래그 (재표시 방지) | `boolean` |
| ttokbaro:paused-until | 확장 일시정지 해제 시각 (0 = 일시정지 아님) | `number` (epoch ms) |
| ttokbaro:daily-bands | 일간 3색(부합/경계/이탈) 시청 집계 — 최대 14일 | `DailyBands[]` |
| ttokbaro:llm-verdicts | LLM 관련성 판정 캐시 (videoId+목적 해시 → 판정, 최대 300건) | `Record` |
| ttokbaro:llm-usage | LLM 일일 사용량 ({dayStart, count} — 하루 40회 상한) | `{dayStart, count}` |
| ttokbaro:schema-version | 스토리지 스키마 버전 (현재 1) | `number` |

### 주요 테이블 스키마

```ts
// src/core/types.ts 발췌 (전체 정의는 파일 참조)
interface SessionLog {
  sessionId: string;
  goal: string;
  goalSource: "auto-search-llm" | "auto-search-raw" | "manual" | "none";
  startedAt: number;
  endedAt: number | null; // null = 진행 중
  watchMs: number;        // 총 시청 시간
  onGoalMs: number;       // 목적 부합 시청 시간
  driftCount: number;     // 이탈 횟수
  returnedCount: number;  // 경고 후 복귀 횟수
  maxDriftMs: number;     // 최장 연속 이탈 지속
}

interface DriftEvent {
  sessionId: string;
  at: number;
  videoId: string; videoTitle: string; channel: string;
  score: number;                      // 관련도 0~100
  warningLevel: 1 | 2 | 3 | null;     // 표시된 경고 단계
  outcome: "returned" | "kept-watching" | "goal-changed" | "open";
}
```

### 관계

```mermaid
erDiagram
  SESSION_LOG ||--o{ DRIFT_EVENT : "sessionId"
  SESSION_LOG ||--|| GOAL : "세션당 목적 1개"
  SETTINGS ||..o{ DRIFT_EVENT : "엄격도·허용 채널이 판정에 영향"
  DAILY_BANDS {
    number dayStart
    number onGoalMs
    number borderlineMs
    number driftMs
  }
```

---

## API 문서

서버 API는 없다. ① content/popup/options ↔ background(Service Worker)의 **내부 메시지 프로토콜**과 ② 목적 정제에 쓰는 **외부 API(Gemini)**로 구성된다. 타입 정의는 `src/core/types.ts`가 단일 기준.

### ① 내부 메시지 프로토콜

- content ↔ background: long-lived Port `ttokbaro-content` (실시간 스트림·브로드캐스트), 포트 부재 시 `chrome.runtime.sendMessage` 폴백
- popup/options → background: `chrome.runtime.sendMessage`

**ContentMessage (content → background)**

| 타입 | 요청값 | 응답값 | 에러/폴백 |
|---|---|---|---|
| search-detected | `query: string` | `goal-normalized` (정제 목적) | 정제 실패 시 검색어 원문 그대로 사용 (`auto-search-raw`) |
| video-changed | `signal: VideoSignal`, `action?: VideoActionSignals` | `drift-assessment-result` (관련도 0~100·band) | 신호 수집 실패 시 URL/제목 폴백, 그래도 실패 시 판정 보류 (경고 없음) |
| watch-tick | `videoId`, `band`, `ms` | `state-changed` (집계 갱신) | — |
| drift-started | `assessment: DriftAssessment` | `show-warning` (L1/L2/L3) | — |
| drift-ended | `outcome: "returned" \| "goal-changed"` | `state-changed` | — |
| warning-response | `level`, `response`, `assessment` | `state-changed` (집계·30분 면제 반영) | — |
| goal-set | `text`, `source` | `state-changed` | 50자 초과 시 앞 50자 절단, 빈 값 무시 |
| session-end | `by: "tab-close" \| "user" \| "inactivity"` | `state-changed` (phase → idle) | — |
| pause-toggle | `paused: boolean` | `state-changed` | — |
| get-state | — | `RuntimeState` | — |
| get-settings | — | `Settings` | — |

**BackgroundMessage (background → content, 브로드캐스트)**

| 타입 | 요청값(트리거) | 응답값(전달 내용) | 에러/비고 |
|---|---|---|---|
| state-changed | 세션·집계·일시정지 변화 | `RuntimeState` | SW 재시작 후 포트 재연결 시 스냅샷 재전송 |
| settings-changed | S6 설정 변경 | `Settings` | 변경 즉시 반영 (재시작 불필요) |
| show-warning | 이탈 판정·단계 상승 | `WarningPayload` (level·assessment·goal·overrideDelaySec) | L1은 세션 첫 회 + 10분 냉각 |
| drift-assessment-result | video-changed 판정 완료 | `DriftAssessment` | — |
| goal-normalized | 검색어 LLM 정제 완료 | `Goal` | 원문 폴백 시에도 발행 (source로 구분) |

**PageMessage (popup/options → background)**

| 타입 | 요청값 | 응답값 | 에러/비고 |
|---|---|---|---|
| get-state | — | `RuntimeState` | — |
| session-end | — | — | 세션 종료 배너 트리거 |
| pause-10min | — | — | `paused-until` 갱신, 위젯 반투명 + 경고 정지 |
| settings-update | `SettingsPatch` | `settings-changed` 브로드캐스트 | 위젯·apiKeys 중첩 부분 병합 |
| reset-stats | — | — | 확인 다이얼로그 1회 후 호출 — 로그·이탈·일간 집계 전부 삭제(v0.1.2 픽스) |
| export-csv | — | CSV 파일 다운로드 | 세션 로그 기준 |
| llm-ping | `provider`·`apiKey`·`model?` | `LlmPingResult` | background 경위 연결 테스트(FR-008) — 콘텐츠 CORS 회피 |

### ② 외부 API — LLM 프로바이더 4종 (목적 정제 FR-002 · 경계 판정 FR-010 · 연결 테스트 FR-008)

`core/llm.ts`의 어댑터가 프로바이저별 형태를 통일한다(OpenAI·OpenRouter는 chat/completions 공용):

| 프로바이더 | 기본 모델 | 인증 | 무료 |
|---|---|---|---|
| Gemini | `gemini-3.5-flash-lite` | URL `?key=` | 무료 티어(하루 소수 회) |
| OpenRouter | `openrouter/free` (무료 자동 라우팅) | `Authorization: Bearer` + 어트리뷰션 헤더 | 무료 모델(약 50회/일) |
| OpenAI | `gpt-6-luna` | `Authorization: Bearer` | 유료 |
| Anthropic | `claude-haiku-5-5` | `x-api-key` + `anthropic-version` | 유료 |

- **목적 정제(FR-002)**: 타임아웃 3초. 초과·오프라인·키 미설정·오류 시 **검색어 원문을 목적으로 사용** (폴백, 재시도 없음 — 기능 정지 없음)
- **의미 판정(FR-010)**: 경계(35~54점) 또는 맥락 있는 이탈(검색 직후·재생목록)만 호출 — 타임아웃 4초, videoId+목적 캐시(300건), 일일 예산 40회, 실패 시 휴리스틱 유지(fail-open)
- **연결 테스트(FR-008)**: background 서비스 워커 경유로 실호출 1회(콘텐츠 CORS 회피) — 401/402/403=키, 404=모델 사유 구분
- 키는 `chrome.storage.local`에 프로바이저별로 로컬 저장·마스킹 표시. 이 외의 모든 기능은 네트워크 호출 없음

---

## 배포 결과물

- **서비스 URL:** GitHub Releases — zip 사이드로드 배포 (v0.1.5)

### v0.1.5 변경 이력 (feedback-4)

- **목적 없는 세션 오염 제거** — 목적 없는 시청 구간은 세션으로 기록하지 않음: 리포트·오늘 요약·위젯 타이머 미집계, 위젯은 "목적 없음" 카드(회색 게이지·"—"·[목적 설정하기]) (FR-005/FR-001)
- **[계속 보기] 면제 채널 = 경고 표시만 억제** — 면제 채널을 무조건 부합으로 단락해 사다리(L3)가 약해지고 딴 영상을 봤는데 부합률이 오르던 문제 수정: 판정·연속 이탈·시간 귀속은 엔진 그대로, 부합 시간 미가산 (FR-004)
- **L3 게이트 중 새로고침 후 판정·경고 정지 픽스** — 일시정지 플래그가 포트 끊김에도 남아 판정·경고가 멈추던 문제 수정(새로고침 한 번으로 엄격 모드 회피 방지) (FR-004)
- **허용 채널 "@" 미일치 픽스** — 채널명 정규화에 @ 제거 추가: "3blue1brown" 허용 등록이 "@3blue1brown"에 적용되지 않던 문제 (FR-003)
- **쇼츠 카드 타이머 지연 시작 픽스** — 시청 시간을 URL 영상 ID 기준으로 재생 즉시 집계(신호 수집 지연과 분리), 카드 타이머가 영상 시작 직후부터 카운트업 (FR-003)
- **리로드 후 같은 영상 재경고 픽스** — 캐시된 LLM 판정을 맥락 신호 없는 이탈에도 우선 적용(API 미호출·예산 미소비) (FR-003/FR-010)
- **[온보딩 다시 보기] 피드백 픽스** — 유튜브 탭을 앞으로 내세워 온보딩을 다시 열고(없으면 홈 신규 탭) 옵션 페이지에 결과 토스트 표시 (FR-006)
- **기능 추가** — 온보딩 5스텝(모델 선택: 무료 기본·키 없이 완료 기본값 / 유료 연결, FR-007/FR-009), 설정 무료/유료 세그먼트(FR-006), 홈 목적 물음 pill(FR-013 신규)
- 스펙: `specs/changes/005--feedback-4/`
- **시연 영상:** v0.1.5 — 메인 `demo/v0.1.5/s1/demo-raw.mp4`(2:59.8) + 쇼츠 `demo/v0.1.5/s2/demo-raw.mp4`(0:59.5) / 각 자막본 `demo-captioned.mp4`·자막 `captions.srt` 첨부, 포스터 `demo/scenarios/s{1,2}/assets/poster-v0.1.5.jpg`

### v0.1.4 변경 이력 (feedback-3)

- **광고 중 판정·집계 보류** — 프리롤 광고 구간의 신호로 이탈 오판이 확정되면 본영상 재생 후에도 재판정 없이 세션 전체가 오염되던 문제 방어 (FR-003)
- **판정 대기 시청시간 소급 귀속** — 새 영상 직후~판정 도착 전 구간을 비부합으로 세지 않아 부합률 게이지가 항상 100%부터 시작 (FR-001, "86% 시작" 픽스)
- **사용자 [세션 종료] 완전 초기화** — 목적 삭제(TTL 미부여) + 위젯 위치 초기화. 종료 후 낡은 목적 배너 부활·유령 세션 자동 재시작 방지. 탭 닫힘(새로고침)·무활동은 기존 TTL 복원 유지 (FR-002/005)
- **L2→L3 사다리 정상화** — [계속 보기] 후 다른 채널 이탈 시 반복 이탈로 L3 게이트 발화(기존엔 경고 응답마다 카운트 리셋되어 L3 불가) (FR-004)
- **채널 30분 면제 영속화** — 세션 경계(새로고침·탭 닫힘)·SW 재시작에도 면제 유지 (FR-004)
- **L1·L2·L3 사용 체크박스 실제 반영** — 꺼진 레벨의 경고 미표시(이탈 로그는 유지) (FR-004, Notion #4)
- **폴백 목적문 원문 보존** — 조사 제거로 "호랑이"→"호랑" 왜곡 방지 (FR-002, Notion #1)
- 스펙: `specs/changes/004--feedback-3/`
- **시연 영상:** v0.1.4 — 메인 `demo/v0.1.4/s1/demo-raw.mp4` + 쇼츠 `demo/v0.1.4/s2/demo-raw.mp4` / 각 자막본·자막(captions.srt) 첨부 (릴리스 v0.1.4)

### v0.1.3 변경 이력 (feedback-2)

- **목적 복원 TTL (1시간)** — 세션 종료 후 1시간 안에 새로고침·재방문하면 목적 그대로 복원 (FR-002)
- **쇼츠(/shorts/) 지원** — 시청 시간 집계·제목/채널 수집·스와이프 전환 판정·자동 축소·휠 전달 (FR-003)
- **SPA 전환 레이스 오판 픽스** — 전환 중 검색 탭 제목이 영상 제목으로 둔갑하던 오판 방어(실증 재현·해소)
- **부합률 게이지 추정 정확화** — 근거 없는 주황/빨강 제거 (FR-001)
- **Shadow DOM 그림자 렌더 픽스** — @property light-DOM 주입 + 토큰 강화
- **부엉이 로고 통일** — 옵션·팝업·위젯의 '똑' 배지 → v2 캐릭터, 확장 아이콘 추가
- **[리포트 보기] 차단 픽스** — background 탭 생성 위임
- **온보딩 프로바이더 그리드 정렬** — 타이틀·무료 배지 동일 줄·상단 좌측 (FR-009)
- 스펙: `specs/changes/003--feedback-2/`
- **시연 영상:** v0.1.3 — 메인 `demo/v0.1.3/s1/demo-raw.mp4`(123초, 엄격·L3) + 쇼츠 `demo/v0.1.3/s2/demo-raw.mp4`(54초) / 각 자막본·자막(captions.srt) 첨부 (릴리스 v0.1.3)

### 실행 방법

```bash
# 의존성 설치
pnpm install

# 프로덕션 빌드 (dist/ 생성)
pnpm build

# zip 패키지 생성 (GitHub Releases 배포용, 선택)
pnpm zip
```

1. Chrome에서 `chrome://extensions` 열기
2. 우측 상단 **개발자 모드** ON
3. **[압축해제된 확장 프로그램을 로드]** → 저장소의 `dist/` 폴더 선택
4. 툴바에 "똑바로" 아이콘 표시와 확장 오류 없음 확인

### 기술 스택

| 분류 | 사용 기술 |
|---|---|
| Frontend | TypeScript · React 18 · Tailwind CSS v4 |
| Backend | 없음 — Chrome MV3 Service Worker (로컬 로직 전담) |
| Database | chrome.storage.local (서버·계정 없음, 100% 로컬) |
| Deployment | GitHub Releases — zip 사이드로드 (v0.1.2) |
| 기타 | Vite · CRXJS, Vitest (테스트 83개), pandoc (문서 빌드) |

---

## 회고 문서

> 아래 KPT는 Day 7 (1/6) 회고에서 작성 예정 — 현재는 빈칸.

> [KPT 방법론 참고](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)

### Keep — 잘 된 점, 다음에도 유지할 것

-
-
-

### Problem — 아쉬웠던 점, 개선이 필요한 것

-
-
-

### Try — 다음번에 시도해볼 것

-
-
-

### 팀원별 소감

**팀원 1:**

> 

**팀원 2:**

> 

---

## 참고 자료

### 프로젝트 문서 (docs/)

- [01_기획안.md](docs/01_기획안.md) · [PDF](docs/01_기획안.pdf)
- [02_기능명세서.md](docs/02_기능명세서.md) · [PDF](docs/02_기능명세서.pdf)
- [03_IA_및_화면설계서.md](docs/03_IA_및_화면설계서.md) · [PDF](docs/03_IA_및_화면설계서.pdf)
- [04_수동테스트_체크리스트.md](docs/04_수동테스트_체크리스트.md)

### 일반 참고

- [SDD(스펙 주도 개발) 이해하기](https://news.hada.io/topic?id=21338)
- [Software Design Document Best Practices](https://www.atlassian.com/work-management/project-management/design-document)
- [IA 정보구조도 작성 방법](https://brunch.co.kr/@nyonyo/7)
- [기획자 화면설계서 작성법](https://brunch.co.kr/@soup/10)
- [Figma 와이어프레임 가이드](https://www.figma.com/ko-kr/resource-library/what-is-wireframing/)
- [무료 Figma 와이어프레임 키트](https://www.figma.com/ko-kr/templates/wireframe-kits/)
- [와이어프레임 실전](https://www.elancer.co.kr/blog/view?seq=164)
- [ERD/DB 설계 총정리](https://inpa.tistory.com/entry/DB-%F0%9F%93%9A-%EB%8D%B0%EC%9D%B4%ED%84%B0-%EB%AA%A8%EB%8D%B8%EB%A7%81-%EA%B0%9C%EB%85%90-ERD-%EB%8B%A4%EC%9D%B4%EC%96%B4%EA%B7%B8%EB%9E%A8)
- [API 명세서 작성 가이드라인](https://velog.io/@sebinChu/BackEnd-API-%EB%AA%85%EC%84%B8%EC%84%9C-%EC%9E%91%EC%84%B1-%EA%B0%80%EC%9D%B4%EB%93%9C-%EB%9D%BC%EC%9D%B8)
- [좋은 README 작성하는 방법](https://velog.io/@sabo/good-readme)
- [단기 프로젝트 회고 KPT 방법론](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)
