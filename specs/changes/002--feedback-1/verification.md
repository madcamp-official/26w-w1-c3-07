# 변경 #002 — 검증 결과

## 게이트 (커밋 조건 — 헌장 P5)

- [x] `pnpm typecheck` (tsc --noEmit, strict) 통과
- [x] `pnpm test` — **159개 테스트 통과** (v0.1.1 111개 → +48)
  - `core/llm.test.ts` (21) — 4프로바이더 어댑터·파서·ping 사유·설정 해석
  - `core/llmRelevance.test.ts` (18) — 프롬프트·파서·캐시 FIFO·일일 예산·fail-open·점수 매핑
  - `core/normalizer.test.ts` (20) — 리팩터 후에도 동일 계약 유지
  - `core/storage.test.ts` (15) — 레거시 geminiApiKey 마이그레이션·apiKeys 부분 병합
  - `core/relevance.test.ts` (15) — 재생목록 토큰 병합 (3b1b 케이스)
  - `src/background/session.integration.test.ts` (16) — 통계 초기화(일간·세션) + LLM 경계 보강 6시나리오
  - `src/ui/format.test.ts` (5) — clampWidgetPosition
  - `src/ui/store.test.ts` (11) — 온보딩 스텝4·finishOnboarding(llm)
- [x] `pnpm build` 통과 (dist/)

## 기능별 검증

| 항목 | 단위/통합 테스트 | E2E (ego-browser) |
|---|---|---|
| FR-005 통계 초기화 픽스 | 일간 집계·진행 세션 통계 초기화, 이후 0부터 재누적, 같은 sessionId 재기록 | 체크리스트 13 — 팝업 "오늘" 카드 초기화 확인 |
| FR-008 프로바이더·모델 | 어댑터 요청 형태 4종·ping 사유·마이그레이션 | 체크리스트 14 — 드롭다운 전환·연결 테스트 |
| FR-009 온보딩 스텝4 | 스텝 4 진행·llm 저장/미저장 | 체크리스트 2 — 4스텝 순서·키 없이 완료 |
| FR-010 LLM 경계 판정 | 캐시·예산·fail-open·경계 전용 트리거 6시나리오 | 체크리스트 15 — (저장 키 있을 때) 3b1b 재생목록 오판 해소 |
| FR-011 재생목록 신호 | 토큰 병합으로 drift→경계 이상 | E와 함께 확인 |
| FR-012 위젯 자유 드래그 | clampWidgetPosition 5 케이스 | 체크리스트 4 — 자유 이동·새로고침 유지·클릭 보호 |

- E2E 상세 결과: `docs/testing/.e2e-report.md` + 스크린샷 `docs/testing/screenshots/feedback1-*.png`

## 보안

- 커밋된 파일에 API 키·시크릿 없음 (grep 확인)
- 키는 chrome.storage.local에만 저장, UI 마스킹, background 경유 호출
