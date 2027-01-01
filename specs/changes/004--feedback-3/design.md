# 변경 #004 — 설계

## 판정 대기 틱 소급 귀속 (FR-001 v0.1.4)

```
watch-tick (band=null — 새 영상 재생 직후~판정 도착 전)
  watchMs += ms            (기존과 동일)
  onGoalMs 증가 없음        (기존과 동일)
  pendingWatchMs += ms      (신규 — videoId와 함께 대기 보관)

drift-assessment-result 확정 (onVideoChanged 응답 시점)
  settlePendingWatch(videoId, band)
    pending이 해당 videoId 것이면 → onGoalMs(band=부합) 소급 가산
                                   → 일간 3색 집계에도 소급 반영
    다른 videoId 것이면(해당 영상 판정 없이 넘어간 경우) → 폐기(fail-open, watchMs에는 남음)

세션 종료·resetStats·openSession → pending 폐기
```

- 근거: 대기 구간을 즉시 비부합으로 세면 부합 영상 시청 시작 직후 게이지가 반드시 100% 미만(예: 86%)이 된다. 대기 시간은 "아직 모름"이지 "이탈"이 아니다 — fail-open 원칙(헌장 P1)의 집계 버전
- videoId 키잉: 판정 응답은 video-changed를 유발한 영상의 것이므로 소급 귀속도 그 videoId에만 적용한다. 영상 전환 후 도착한 스테일 판정의 오분류를 막는다

## 광고 중 판정·집계 보류 (FR-003 v0.1.4 — feedback-3 재현 A 근원)

```
content: isAdPlaying() = #movie_player.classList에 ad-showing 또는 ad-interrupting

광고 중:
  detectVideoChange() → 즉시 return (신호 수집·video-changed 발화 보류, 재시도 카운트 미소모)
  tickWatch() → 즉시 return (광고 시청은 목적 시청도 이탈도 아니다)

광고 종료 후: 1초 폴링이 신호를 수집해 정상 판정 (프리롤 뒤 본영상 h1·재생목록 신호가 온전한 상태)
```

- 근거(실증): 프리롤 광고 중 수집된 신호로 score 0 이탈이 확정되면, 본영상 재생 후에는 같은 videoId라 video-changed가 재발화하지 않아 **세션 전체가 오염** — 부합률 0% 고정, 유령 이탈 카운트, L2 확인창 오판(repro: aircAruvnKk 본영상 이탈 기록). 광고 크리에이티브 제목("Choose Any Frontier Model")이 수집되거나 h1 미렌더 시 한국어 목적과 토큰 오버랩 0이 되는 구조
- 셀렉터 붕괴 시 false 반환 → 기존 동작(폴백). 광고 감지 실패는 현재 버그와 동일 상태로 되돌릴 뿐 새 문제를 만들지 않는다

## 채널 신호 오수집 방지 (FR-003 v0.1.4 — 검증 D1)

- `readChannelName()`을 `ytd-watch-metadata` 블록 스코프로 한정한다. 전역 첫 `#channel-name` 매치는 DOM 순서에 따라 추천 사이드바 첫 항목의 채널로 오매칭되곤 했다(검증: 크랩 KLAB 영상에서 “3Blue1Brown” 수집)
- 파급이 컸던 이유: keep-watching 채널 면제가 잘못된 키로 저장되면 그 채널이 아닌 다른 채널의 이탈 경고까지 면제로 봉쇄된다(재현 B의 L3 미발화 원인)
- 채널 수집 게이트: 제목(h1)만 렌더된 시점에 채널이 비어 있으면 재시도한다(재시도 소진 후 빈 채널 수용 → F-5 판정 보류). 채널이 비면 가중 점수가 깎려 오판 위험이 있기 때문
- 가시성 판별(쇼츠 회귀 방어 — 쇼츠 데모 녹화 중 발견): /shorts 페이지에는 높이 0·채널명이 빈 `ytd-watch-metadata` 프리렌더 노드가 상존한다. 메타데이터·h1·쇼츠 채널 바 모두 `getBoundingClientRect().height > 0`(보임)인 것만 채택한다 — 숨은 프리렌더 노드를 채택하면 채널이 빈 값으로 고정돼 쇼츠 경고가 전부 fail-open으로 무력화된다

## 콘텐츠 폴백 메시지 발신자 구분 (v0.1.4 — 검증 D2)

- `chrome.runtime.onMessage`에서 발신자를 구분한다: `chrome-extension://` origin(확장 페이지)은 PageMessage, 유튜브 탭(콘텐츠 스크립트)은 ContentMessage로 라우팅
- 근거: pagehide 폴백의 `session-end(by:"tab-close")`가 페이지 우선 판정에 걸려 `endSession("user")`로 처리되면 모든 새로고침·탭 니힘에서 목적·위치가 삭제되어 TTL 복원(FR-002, feedback-2 요청)이 죽는다
- `realDataSource.endSession`이 by를 실어 보내도록 수정 — 콘텐츠 위젯의 [세션 종료]는 ContentMessage 경로로 by:"user"가 전달된다

## 사용자 종료 완전 초기화 (FR-002/FR-005 v0.1.4 — 재현 C)

```
endSession(by)
  by = "user"                    → closeSession(endedAt, "user")
                                     goal = null, setGoal(null)
                                     widget.position → null (applySettings — settings-changed 브로드캐스트)
  by = "tab-close" | "inactivity" → closeSession(endedAt, by)
                                     goal.expiresAt = 종료 + GOAL_TTL_MS(1h) — 기존 v0.1.3 동작 유지

session이 없는 상태에서 [세션 종료]:
  by = "user" → 잔여 TTL 목적·위치 정리   (재방문 부활 봉쇄)
  그 외       → 무동작
```

- 근거: v0.1.3의 TTL 보존은 모든 종료 경로에 적용돼 [세션 종료] 직후 재생 지속만으로 0.6초 만에 낡은 목적·드래그 위치로 유령 세션이 자동 재시작됐다(재현 C). 사용자의 종료 의사("이번 세션 끝")와 무관한 부활
- TTL 복원은 "뜻하지 않게 끊긴" 경로(새로고침·탭 닫힘·무활동)에만 — feedback-2의 요청 취지(새로고침 후 부합률 이어보기)는 그대로 보존

## 반복 이탈 사다리 — [계속 보기] streak 유지 (FR-004 v0.1.4 — 재현 B)

```
onWarningResponse
  keep-watching → nonGoalStreak 유지 (이탈 상태를 선택적으로 유지한 것)
  return-to-goal / change-goal → nonGoalStreak = 0 (목적 궤도 복귀)
```

- 근거: 기존엔 모든 경고 응답이 streak를 리셋해 "이탈 → [계속 보기] → 다른 채널 이탈" 흐름에서 `repeat(=streak≥2)`이 절대 성립하지 않았다 — strict의 L3 게이트는 경고를 무시하는 사용자에게만 나타나는 상태였다(재현 B: 4건 전부 L2). 명세("엄격: L2 · 반복 시 L3")와 실제가 다르다

## 채널 면제 영속화 (FR-004 v0.1.4 — 재현 B)

- `ttokbaro:channel-exemptions`: `Record<채널키, 만료 epoch ms>`
- [계속 보기] 시 메모리 Map + 스토리지 동시 기록. `doInit`에서 만료분을 프린해 복구
- `openSession`/`closeSession`의 `channelExemptUntil.clear()` 삭제 — 전체 페이지 로드(새로고침·page.goto)마다 세션이 경계 지어지더라도 30분 면제 약속이 유지된다

## 경고 레벨 체크박스 게이팅 (FR-004 v0.1.4 — Notion #4)

```
onDriftStarted
  level = decideWarningLevel(strictness, repeat)
  if (level !== null && !isWarningLevelEnabled(settings, level)) level = null   ← 신규
  이탈 이벤트 기록·driftCount는 그대로 (경고 표시만 억제)
```

- 프리셋 선택 시 `strictnessToLevels`가 체크박스를 함께 쓰므로 일반 경로는 항상 일관 상태. 체크박스 개별 편집(예: 엄격 + L3 끔)은 "그 레벨의 경고만 끔"으로 해석한다 — 다운그레이드(L3→L2 대체)를 하지 않는 이유: 각 레벨은 서로 다른 개입 형태(토스트/확인창/게이트)이므로 대체 표시는 사용자가 끈 개입을 우회해 표시하는 꼴이 된다

## 폴백 목적문 왜곡 방지 (FR-002 v0.1.4 — Notion #1)

- `fallbackGoal`: `stripParticles` 단계 제거 — 불용어(전체 단어)만 제거하고 원문 단어를 보존한다
- "호랑이"의 끝글자 "이"가 조사로 오인돼 "호랑"이 되던 문제. 어간 추정은 판정 엔진(`tokenize`)이 목적·영상 신호 **양쪽에 동일 규칙**으로 적용하므로 목적문 원문 보존이 일치율에 영향을 주지 않는다(기존 설계 노트 "양쪽 같은 규칙" 그대로)
