# 변경 #004 — 작업 목록

- [x] 판정 대기 틱 소급 귀속 — pendingWatchMs/pendingWatchVideoId + settlePendingWatch (session.ts)
- [x] 광고 중 판정·집계 보류 — isAdPlaying() 게이트 (content/index.ts, detectVideoChange·tickWatch)
- [x] 사용자 [세션 종료] 완전 초기화 — clearGoalAndWidgetPosition (goal=null + widget.position=null, by="user" 한정)
- [x] [계속 보기] nonGoalStreak 유지 — L2→L3 사다리가 응답 흐름에서도 작동
- [x] 채널 면제 스토리지 영속화 — ttokbaro:channel-exemptions + 세션 경계 clear 삭제
- [x] 채널 신호 오수집 픽스 — readChannelName을 ytd-watch-metadata 스코프로 한정 + 채널 빈값 재시도 게이트 (검증 D1)
- [x] 콘텐츠 폴백 session-end 발신자 구분 — page/user 오라우팅으로 TTL 복원이 죽던 회귀 수정 (검증 D2) + realDataSource.endSession by 전달
- [x] L1/L2/L3 사용 체크박스 경고 반영 — isWarningLevelEnabled 게이팅
- [x] fallbackGoal 조사 제거 왜곡 방지 (호랑이→호랑)
- [x] 버전 v0.1.4 (package.json + manifest)
- [x] 테스트: 소급 귀속 2 + tab-close TTL 보존 + 사용자 종료 2 + L3 사다리 1 + 면제 영속 1 + 체크박스 2 + 폴백 1 — 179개 통과
- [x] 문서: FR-001/002/004/005 보강, 체크리스트 19~22, specs/changes/004
- [x] 게이트 통과(tsc·vitest·build)
- [x] E2E 검증 (v0.1.4 — ego-browser): 재현 4건+Notion 6건 → 픽스 → 1차 V1~V8 + D1/D2 수정 → 재검증 R1~R4 전 PASS
- [x] 시연영상 v0.1.4 — 메인(113.47s)+쇼츠(51.77s), 각 자막본(filmcraft-cli Subtitle 번아웃) — docs/testing/.demo-record-report.md·.demo-shorts-report.md v0.1.4판
- [x] README v0.1.4 변경 이력·데모 링크
- [x] 문서 PDF 재빌드 (02 기능명세서 — v0.1.4 보강 반영)
- [x] 쇼츠 채널 가시성 회귀 픽스 + E2E PASS(쇼츠 경고 실채널 기록 — docs/testing/.f3-shorts-visibility-check.md, docs/testing/.f3-verify-report.md 부록)
