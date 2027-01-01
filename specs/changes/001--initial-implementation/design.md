# 변경 #001 — 설계 결정 기록

핵심 결정과 근거를 기록한다. 상세 아키텍처는 docs/01_기획안.md §8, 화면 규칙은 docs/03 §9, 런타임 계약은 `src/core/types.ts`를 참조.

## D-1. 플랫폼: Chrome MV3 + CRXJS + React/Tailwind

- 학습 목적(웹 개발 전체 흐름)에 부합하는 TypeScript 풀스택형 구성. MV3의 SW 수명 제한을 감안해 상태는 storage가 원천, SW는 순수 처리기로 설계(재시작 복구 가능).
- 오버레이는 Shadow DOM으로 주입해 유튜브 CSS와 격리. 팝업/옵션은 동일 React 컴포넌트 계열을 라이트 테마로 재사용.

## D-2. 단일 계약(types.ts) 기반 병렬 개발

- content ↔ background ↔ popup/options의 모든 교신은 `types.ts`의 판별 유니언 메시지(ContentMessage/BackgroundMessage/PageMessage)로만 수행.
- 효과: 엔진/두 UI를 서로 다른 에이전트가 동시 구현해도 tsc가 계약 위반을 잡음. 실제로 통합 시 타입 충돌 0.
- 통합기가 additive 보강(VideoActionSignals, pausedUntil, lastActivityAt, DailyBands, widgetHiddenUntil) — 기존 필드 시그니처는 불변 유지.

## D-3. 신호 수집: 콘텐츠 + 행동 결합 (Deliberate의 교훈 흡수)

- 콘텐츠 신호(제목 .5 / 채널 .2 / 태그·해시태그 .3)로 "무엇을 보는지"를, 행동 신호(추천 체인 -20, 자동재생 -10, 검색 직후 +10)로 "어떻게 도달했는지"를 평가.
- 채널 허용 목록은 항상 부합(100점) — 오탐의 UX적 안전판이자 실사용 필수 기능임이 시연에서 재확인됨.
- **fail-open**: 폴백 제목("(N) YouTube")·빈 채널 등 불신뢰 신호는 판정 보류(로그·경고·카운트 없음). (헌장 P1)

## D-4. 목적 자동 설정: 원문 즉시 → LLM 정제 교체 → 원문 폴백

- 검색 감지 시 원문을 임시 목적으로 즉시 표시(지연 체감 제거) → Gemini(`gemini-3.5-flash-lite`) 결과(≤1.5s 목표) 도착 시 교체 + 하이라이트.
- 프롬프트 판단 기준: 원문이 간결한 목적문이면 그대로 채택 / 장황·문장형은 한 줄 정제 / 불확실하면 원문 유지(보수적) / 50자 한국어 1개.
- 3초 타임아웃·키 미설정·오류 시 원문 폴백(기능 정지 없음). [연결 테스트]는 모델명·실패 사유(404=모델/400·403=키/네트워크)를 구분 표기.
- Chrome 내장 AI(Gemini Nano)는 한국어 공식 미지원(2026-12-31 공식 문서 확인)이라 기본 경로에서 배제 — ko→en 번역 우회는 OP-006 실험으로 보류.

## D-5. 경고 정책: 점진적 넛지 (Intent의 즉시정지 vs Duolingo 톤)

- 엄격도 3모드: 기본(L1만) / 보통(+반복 시 L2) / 엄격(+반복 시 L3). L1은 시청을 끊지 않는 토스트(8초 자동 닫힘) + 세션 첫 이탈 1회 + 10분 냉각(경고 피로 방지).
- L2는 3선택지(복귀/계속/목적 교체) — "계속 보기"는 해당 채널 30분 면제(사용자 판단 존중). L2 딤은 클릭 통과(배경 내비게이션 허용)로 L3 도달 경로 확보.
- L3만 유일한 강제 수단: 일시정지 + [그래도 볼래요] 10초 카운트다운(충동 완충). 해제 시 재생 재개.

## D-6. 저장소: 서버 없음, chrome.storage.local

- 키 체계 `ttokbaro:*`(settings/goal/sessions/driftEvents/onboarded/pausedUntil/dailyBands/widgetHiddenUntil/schemaVersion), 90일 프루닝.
- StorageLike 어댑터로 chrome 의존을 주입형으로 분리 → vitest(node)에서 InMemory 테스트 가능.

## D-7. 세션 라이프사이클

- 시작 = 첫 활동(검색/시청), 종료 = 탭 pagehide / [세션 종료] / 30분 무활동(다음 활동 시점 역산, lastActivityAt). SW 재시작 시 미종료 세션 복구.
- 복수 유튜브 탭은 단일 세션 공유(마지막 pagehide가 종료) — 1주차 스코프의 단순화. 제약으로 문서화.

## 제약·알려진 한계 (후속 변경의 입력)

1. **한국어 온골 한계**: 로컬 휴리스틱은 토큰 오버랩 기반이라 한국어 제목↔한국어 목적 조합에서 온골(55+) 도달이 어렵고 경계(~44)에 머무르는 경우가 많음 → **OP-001 LLM 의미 매칭** 또는 임계치/신호(설명란 등) 튜닝이 후속 과제.
2. SPA 전환 직후 제목/채널 DOM 지연 렌더 race — isSignalReliable 가드로 무기록 처리하나, 시연 시나리오 안정화를 위해 콘텐츠 스크립트의 신호 확정 로직 개선 여지.
3. DOM 셀렉터 의존(h1.ytd-watch-metadata 등) — 유튜브 리디자인 시 fail-open 동작. 회귀 점검 필요.
4. ego lite 환경 제약: 확장 타깃 CDP는 플래그 활성화 필요, notifications 프롬프트 사전 차단 필요(QA 환경 노트).
