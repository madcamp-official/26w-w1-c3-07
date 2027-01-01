# 변경 #002 — 작업 목록

- [x] 문서: FR-008~012 등록, FR-005/006/007 보강, 체크리스트 13~16 추가, specs/changes/002 작성
- [x] 1. 통계 초기화 픽스 — clearLogs(dailyBands) + SessionManager.resetStats() + ego-browser 검증
- [x] 2. 프로바이더 추상화 — core/llm.ts(어댑터 3종) + manifest host_permissions + normalizer 위임 + 마이그레이션
- [x] 3. 설정 UI 재설계 — 프로바이더·모델·키·연결 테스트(background 경유 llm-ping)
- [x] 4. 온보딩 스텝4 — LLM 연결(선택) + 키보드 내비게이션 4스텝화
- [x] 5. LLM 관련성 판정 — llmRelevance.ts(프롬프트/파서/캐시/예산) + session.ts 트리거 + 재생목록 신호 + content 수집
- [x] 6. 위젯 자유 드래그 — useFreeDrag 교체 + widget.position 저장 + 코너 변경 시 초기화
- [x] 7. 게이트 통과(tsc·vitest·build) 각 단계 + 전체
- [x] 8. ego-browser E2E 검증 — A·B·C·D PASS, E 부분FAIL → 트리거 확장 픽스 후 재검증(docs/testing/.e2e-report*.md)
- [x] 9. v0.1.2 bump + README/최상위 docs 동기화 + verification.md 작성 (zip은 릴리스 시)
