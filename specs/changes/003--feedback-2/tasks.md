# 변경 #003 — 작업 목록

- [x] Goal.expiresAt + GOAL_TTL_MS(1h) 계약 (types)
- [x] session: 종료 시 TTL 스탬프 보존 / 재방문 복원·만료 폐기 / doInit 만료 체크
- [x] estimateSessionBands — 근거 없는 주황/빨강 제거
- [x] 온보딩 프로바이더 그리드 상단 좌측 정렬 + 타이틀·배지 동일 줄 + freeNote 한 줄화
- [x] 테스트: TTL 5 시나리오 + 추정 4 케이스 (169개 통과)
- [x] 문서: FR-001/002/005 보강, 체크리스트 17, specs/changes/003
- [x] 게이트 통과(tsc·vitest·build) + v0.1.3 bump
- [x] 시연영상 v3 (엄격·L3·목적 복원 포함)
- [x] 쇼츠 지원 (shorts QA P0/P1): watch-tick·제목/채널 셀렉터·playerRect·휠 전달 — docs/testing/.shorts-qa-report.md
- [x] SPA 전환 레이스 오탐 픽스 (라디오 재생목록 오탐 실증 재현 → 제목 폴백 지연·"(N)" 제거·판정 캐시 TTL)
- [x] Shadow DOM @property 무시 → box-shadow 전멸 픽스 (light DOM 주입)
- [x] LogoMark 부엉이 교체 + 확장 아이콘·action.default_icon
- [x] [리포트 보기] Chrome 차단 픽스 (background open-options 위임)
- [x] 위젯 그림자 토큰 강화
