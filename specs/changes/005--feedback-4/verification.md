# 변경 #005 — 검증

## 단위 테스트 (227개 통과 — 신규 41개 · tsc · vitest · build 게이트)

- 세션 정의(FR-005): 목적 없는 watch-tick은 세션을 열지 않고 watchMs·onGoalMs·일간 3색에 미반영 / setGoal(검색 자동·직접) 시점에 세션 시작 — 이전 시청 시간 미소급 / phase 전환 idle→no-goal→active 브로드캐스트
- 면제 채널(FR-004): 면제 중 이탈도 엔진 band 그대로 — nonGoalStreak 증가·onGoalMs 미가산·이탈 이벤트 warningLevel null 기록 / 면제 채널 무경고 + 다른 채널 이탈 시 L2→L3 사다리 유지 / 면제 만료 후 경고 재개
- 포트 일시정지(FR-004): pause-toggle(true) → 판정·경고 억제 / pause-toggle(false)·포트 disconnect → 해제 후 동일 SW에서 판정·경고 재개(L3 새로고침 봉쇄 재현) / 팝업 10분 일시정지(pausedUntil)는 기존 규칙 유지
- 채널 정규화(FR-003): "3blue1brown" ≡ "@3blue1brown" — 허용 채널·면제 매칭 공통 적용
- 캐시 우선(FR-003/FR-010): 맥락 신호 없는 이탈도 캐시 히트 시 캐시 band 사용 — API 호출 0회·예산 미소비 / 캐시 미스 시 기존 규칙(needsLlm만 호출) 유지
- 즉시 집계·재판정(FR-003): 신호 수집 전 watch-tick도 URL 영상 ID로 수용 → 판정 도착 시 대기분 소급 귀속(v0.1.4 유지) / 목적 변경 시 현재 영상 즉시 재판정

## E2E — 재현(v0.1.4 기준) → `docs/testing/.f4-repro-report.md` (스크린샷 22장 `screenshots/f4-repro/`)

| 재현 | 판정 | 핵심 |
|---|---|---|
| R1 목적 없는 세션·게이지 | 재현 | [세션 종료] 0.9초 뒤 goal ""/goalSource "none" 세션 자동 시작, 리포트 "—" 행, 카드 카운트업. 게이지 3색 전부 관측: stale band → 녹색 100% / 기록 0초 → 회색 / 오늘 이탈 있음 → 빨강 0%. 회색 조건 = "오늘 경계+이탈 0 && 세션 부합 0" — 목적 없음 상태 자체가 없었다 |
| R2 L3 게이트 중 새로고침 | 재현 | 이후 무관 영상 12초 시청에 경고 0회·drift-events 불변·'일시정지 중' 미표시. 컨트롤: SW 자연 사망(45초) 후 L2 즉시 복구 — 메모리 플래그가 원인 |
| R3 [계속 보기] 면제 오염 | 재현 | 면제 채널 무관 영상: 무경고 + 부합 시간 16→22초 증가 + drift 기록 0건 → 다른 채널 C에서 L3 대신 L2 발화 |
| R4 [온보딩 다시 보기] 무반응 | 재현 | 옵션 페이지 피드백 0(기능은 동작 — 유튜브 탭에 즉시 표시, "다음 방문 시" 문구와 불일치) |

⑤ 쇼츠 카드 타이머 지연 시작(~8초)·⑥ 배치 리로드 후 같은 영상에 L1 관련도 0%·⑦ 허용 채널 "@" 미매칭은 v0.1.4 데모 영상 프레임 판독(00:19→00:21 타이머 00:02→00:28 점프, 00:33 세션 초기화 + L1 토스트)과 코드 대조로 확정(보고서 §문제·특이사항 및 `docs/testing/.demo-shorts-report.md` v0.1.4판 참조)

## E2E — 검증(v0.1.5) → `docs/testing/.f4-verify-report.md` (스크린샷 29장 `screenshots/f4-verify/`)

확장 리로드 → `developerPrivate.getExtensionsInfo` 0.1.5·ENABLED·runtimeErrors 0 확인 후 V1~V10 **전부 PASS**:

| 항목 | 결과 |
|---|---|
| V1 목적 없는 구간은 세션 아님 | PASS — [세션 종료] 후 10초 무목적 시청: 유령 세션 0건·daily-bands 동결·카드 "목적 없음"+힌트+게이지 "—"(회색, aria "아직 기록이 없어요")+세션 경과 없음+[목적 설정하기]만·리포트 무목적 행 0 |
| V2 목적 설정 시 세션 시작 | PASS — startedAt == goal.createdAt, 오픈 세션 1건, 타이머 저장 시점부터, 현재 영상 즉시 재판정 |
| V3 면제 = 경고만 억제 | PASS — drift-events: A(매경 라이브) lvl 2 → keep-watching → 같은 채널 B lvl null·무경고·부합 0초 동결 → 다른 채널 C L3 게이트 lvl 3 |
| V4 L3 게이트 중 새로고침 | PASS — 게이트 중 reload → '일시정지 중' 없음·paused-until 0 → 무관 영상에서 L2 재발화 + 신규 이벤트(warningLevel 2) |
| V5 채널 @ 정규화 | PASS — allowedChannels=["3blue1brown"]로 @3blue1brown 영상 무경고·on-goal·100% |
| V6 쇼츠 즉시 집계 | PASS — 재생 감지 71ms 뒤 세션 경과 00:01(v0.1.4 8초 지연 해소), 스와이프 후 리셋 없음 |
| V7 온보딩 5스텝 + 다시 보기 토스트 | PASS — 토스트 role=status + STEP 1/5, STEP4 무료 프리셀렉트·Gemini/OpenRouter 한정, 유료→STEP5 OpenAI/Anthropic 한정, ←이전, 빈 키 설정 완료(strict·gemini 유지), STEP4 Enter 즉시 완료 |
| V8 홈 목적 물음 | PASS — pill·버튼 3종·예전 홈 힌트 부재, 직접 입력 → goal(manual)+세션, 재방문 재표시, 영상→홈 재표시, 예전 힌트는 idle 시청 페이지에서 관측 |
| V9 무료/유료 세그먼트 | PASS — 그룹=llmProvider, 유료→OpenAI/Anthropic 한정+openai 저장, 무료→gemini 복귀 |
| V10 회귀 스모크 | PASS — reload 복원(tab-close→동일 목적 신규 세션), 세션 종료→goal·position null, popup 목적 없음 안내 |

검증 중 발견·같은 라운드 수정(단위 테스트 추가, 데모 녹화에서 재확인): ① [검색으로 정하기]·예전 힌트의 검색창 포커스 실패 — 셀렉터가 신형 `yt-searchbox` 마크업과 불일치 → `searchInput.ts` 세대별 다중 폴백(+버튼 클릭 폴백) ② [온보딩 다시 보기]가 유튜브 탭이 있어도 매번 새 홈 탭 개방 — `tabs.query({url})`이 사이트 접근 권한에 따라 빈 결과 → 살아 있는 콘텐츠 포트의 `sender.tab` 기준 대상 선택(`onboarding.ts`). 미수정 관찰: 카드 하단 클리핑 시 [세션 종료] 화면 밖(f3 발견 5, 기존), SW 유휴 사망 시 nonGoalStreak·lastSearchAt 리셋(메모리 상태 — 후속 과제)

검증 대상: 세션=목적 구간(회색 게이지·"—"·타이머 미표시·리포트 미포함·목적 설정 시점 시작) / [계속 보기] 면제 = 경고만 억제(사다리 L3 유지·부합 시간 미가산·이탈 로그 warningLevel null) / L3 새로고침 후 판정·경고 지속 / 쇼츠 카드 타이머 영상 시작 직후 카운트업(≤1초) / 채널 정규화(허용·면제) / 캐시 우선(리로드 후 같은 영상 재판정 없음) / 온보딩 5스텝(무료 기본 선택·키 없이 완료·유료 시 STEP5) / 설정 무료/유료 세그먼트·[온보딩 다시 보기] 토스트 / 홈 목적 물음(표시 조건·3버튼·홈 방문마다 1회) / 수동 체크리스트(docs/04) 2·11·23~27

## 시연 영상 (v0.1.5)

- 메인 `demo/v0.1.5/s1/demo-raw.mp4` + 쇼츠 `demo/v0.1.5/s2/demo-raw.mp4` — `_(녹화 후 기입: 길이·하이라이트·자막본 캡션)_` (녹화 플레이북: `demo/scenarios/s1·s2/README.md`의 "v0.1.5 녹화 플레이북")
