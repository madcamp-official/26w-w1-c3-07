# 변경 #003 — 검증 결과

## 게이트 (커밋 조건 — 헌장 P5)

- [x] `pnpm typecheck` (tsc --noEmit, strict) 통과
- [x] `pnpm test` — **170개 테스트 통과** (v0.1.2 160개 → +10)
  - 목적 TTL 5 시나리오(보존·복원·만료·무활동 복귀·SW 재시작) + 캐시 TTL — `session.integration.test.ts`
  - estimateSessionBands 4 케이스(근거 없는 색 제거) — `format.test.ts`
  - LlmRelevanceStore 캐시 TTL — `llmRelevance.test.ts`
- [x] `pnpm build` 통과 (dist/, manifest 아이콘 포함)

## 기능별 검증

| 항목 | 단위/통합 테스트 | E2E (ego-browser) |
|---|---|---|
| 목적 TTL (FR-002) | 종료 스탬프·복원·만료·역산 종료·SW 재시작 5 시나리오 | 메인 데모 씬3 — 새로고침 후 목적 "3b1b 딥러닝 강의 시청" 복원, 무경고 |
| 게이지 추정 (FR-001) | b+d=0 → 미판정 무색 4 케이스 | 메인 데모 — 목적 직후 게이지 무근거 색 없음 |
| 온보딩 그리드 (FR-009) | — | 메인 데모 — Gemini/OpenRouter 타이틀·배지 offsetTop 동일(Δ1.0px) PASS |
| Shadow DOM 그림자 | — | 메인 데모 — 위젯 pill/card box-shadow 렌더(2중), `ttokbaro-tailwind-properties` light-DOM 주입 확인 |
| 쇼츠 지원 (FR-003) | — | 쇼츠 QA(18항목) + 쇼츠 데모 — watch-tick 누적·신호 수집·스와이프 감지·자동 축소·휠 전달 PASS |
| SPA 레이스 오탐 | — | shorts-qa 보고서 §4 — 오판 라이브 재현(탭 제목 채택) 후 픽스 빌드에서 재현 불가 확인 |
| 부엉이 로고·아이콘 | — | 메인/쇼츠 데모 — 옵션 헤더·위젯 pill 부엉이, 확장 카드 아이콘 PNG 일치 |
| [리포트 보기] 차단 | — | 메인 데모 씬4 — 세션 종료 배너 → [리포트 보기] → 옵션 탭 새 탭 오픈 PASS |
| L2→L3 (엄격) | decideWarningLevel 기존 테스트 | 메인 데모 씬4 — L2 무응답 → 다음 이탈 L3 게이트(10초 카운트다운) → 재개 PASS |

## E2E 상세 보고서

- 쇼츠 QA + 라디오 오판 조사: `docs/testing/.shorts-qa-report.md`
- 메인 데모 녹화: `docs/testing/.demo-record-report.md`
- 쇼츠 데모 녹화: `docs/testing/.demo-shorts-report.md`

## 산출물

- 데모 영상 4종(메인 123초·쇼츠 54초 + 각 자막본) — Release v0.1.3 첨부
- Release: https://github.com/madcamp-official/26w-w1-c3-07/releases/tag/v0.1.3 (zip + 영상)
- Gemini 호출(전 라운드 합산): 검색 정제·판정(캐시 우선)·연결 테스트 — 각 데모당 예산 내

## 보안

- 커밋된 파일에 API 키·시크릿 없음
