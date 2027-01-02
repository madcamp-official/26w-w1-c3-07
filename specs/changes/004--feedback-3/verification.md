# 변경 #004 — 검증

## 단위 테스트 (186개 통과 — tsc · vitest · build 게이트)

- 판정 대기 틱 소급 귀속: on-goal 확정 시 대기분 부합 귀속(일간 집계 포함) + 종료 전 미확정분 비부합 미집계(fail-open)
- 세션 종료: 사용자 종료 → goal·위젯 위치 초기화 + no-goal 부활 없음 / tab-close 종료 → 종료+1시간 TTL 보존 / 무활동 종료 기존 규칙 유지
- L3 사다리: [계속 보기] 후 다른 채널 이탈 → streak 유지로 L3 발화 / L1·L3 체크박스 OFF 시 해당 레벨 무경고(로그·카운트 유지)
- 채널 면제: keep-watching 시 스토리지 기록 + SW 재시작(init) 후 복구·면제 판정 유지
- 라우팅(routeRuntimeMessage): 겹치는 타입(get-state·session-end) 발신자 구분, 콘텐츠 발신 PageMessage(settings-update·llm-ping) 드랍 없음
- 폴백 목적문: "호랑이" 원문 보존(조사 절단 없음)

## E2E — 재현(ego-browser, v0.1.3 기준) → `docs/testing/.f3-repro-report.md`

| 이슈 | 판정 | 핵심 |
|---|---|---|
| A. 게이지 86% 시작 | 재현(변형 0%) | 프리롤 광고 중 신호로 score 0 이탈 확정 → 같은 videoId 재판정 없어 세션 전체 오염 |
| B. 이탈 카운트 불일치 | 카운트 자체 정확 | 불일치 체감 = 광고 유령 카운트 + 페이지 로드마다 세션 경계(카운트 리셋). 추가 발견: L3 미발화(streak 리셋)·면제 소거 |
| C. 종료 후 목적 부활 | 재현 | 종료 0.6초 뒤 유령 세션 자동 재시작(목적 TTL 미분리) |
| D. 리포트 빈 수치 | 미재현 | 리포트는 스토리지와 일치 — 체감은 오판으로 0% 오염된 통계에서 추정 |
| Notion #1 호랑이 | 코드 확정 | fallbackGoal의 stripParticles가 명사 끝글자 절단 |
| Notion #2·#5·#6 | 각각 v0.1.2/3 해결·설계 의도·팝업 경로 확인 | 스크린샷 판독으로 구분 (`docs/testing/.f3-notion-buglist.md` + `docs/testing/.f3-notion-bugimg.md`) |

## E2E — 검증(v0.1.4) → `docs/testing/.f3-verify-round1.md` + `docs/testing/.f3-verify-final.md` (요약은 `docs/testing/.f3-verify-report.md`)

1차(V1~V8): 광고 게이트·게이지 100%·사용자 종료 초기화·체크박스·폴백 원문·리포트 수치 PASS — 검증 중 신규 버그 2건 발견·수정 후 재검증:

- **D1 채널 오수집**(readChannelName 전역 첫 매치가 사이드바 채널) → `ytd-watch-metadata` 스코프 한정 + 채널 빈값 재시도 게이트
- **D2 pagehide 오라우팅**(session-end by:"tab-close"가 user로 처리돼 TTL 복원 사망) → 발신자 기반 라우팅(routeRuntimeMessage) + realDataSource.endSession by 전달

재검증(최종 빌드): **R1~R4 전 PASS**

| 항목 | 결과 |
|---|---|
| R1 TTL 복원(새로고침 후 목적·위치) + 사용자 종료 초기화 | PASS — 게이지 100% 시작·expiresAt=종료+1h 스탬프·user 종료 후 goal null |
| R2 채널 수집 정확성 | PASS — drift 이벤트 channel = oEmbed 실제 채널 일치(카러플후아) |
| R3 L2→[계속 보기]→다른 채널→L3 | PASS — L3 게이트 발화·카운트다운·이탈 2회=진입 2영상 일치 |
| R4 면제 리로드 생존 | PASS — channel-exemptions에 실제 채널 키·재진입 무경고 |

- 유지 항목(설계 확인): 통계 초기화가 llm-verdicts(판정 캐시)·llm-usage(일일 예산 카운터)를 지우지 않는 것은 캐시는 통계가 아니므로 의도된 동작(FR-010)
- 광고 실측: 프리롤이 자연 발생하지 않아 `#movie_player.ad-showing` 클래스 시뮬레이션으로 게이트 검증(동일 코드 경로) — 실 광고에서도 `ad-showing`/`ad-interrupting` 클래스를 사용

## 시연 영상 (v0.1.4)

- 메인 `demo/demo-raw-v0.1.4.mp4` + 쇼츠 `demo/demo-shorts-raw-v0.1.4.mp4` — 녹화 상세는 `docs/testing/.demo-record-report.md`·`.demo-shorts-report.md` (v0.1.4판으로 갱신)
- 자막본: filmcraft-cli Subtitle 번아웃 (Apple SD Gothic Neo Bold 28px, 하단 안전 영역)
