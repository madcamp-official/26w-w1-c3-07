# 변경 #005 — 설계

## 세션 = 목적 구간 (FR-005/FR-001 v0.1.5 — feedback-4 질문 1)

```
touch(t)                          // 활동(검색·영상 전환·tick 등)마다 기존처럼 호출
  세션 있음 + 30분 무활동 → closeSession(t, "inactivity")
  // v0.1.5 — 세션 없다고 해서 openSession 하지 않는다 (활동만으로 세션을 열지 않음)

setGoal(goal, fromSearch)         // 검색 자동·직접 입력 공통
  goal 저장 (storage + 메모리)
  if (세션 없음) openSession(t)    // 세션 시작 = 목적 설정 시점 — 이전 시청 시간은 소급하지 않음
  reassessCurrentVideo()           // 결정 3(d): 목적이 바뀌면 현재 영상 즉시 재판정

onWatchTick(tick)                 // 1초 시청 틱
  if (세션 없음)                   // 목적 없는 시청 구간
    watchingNoGoal = tick 재생 중  // phase "no-goal" 브로드캐스트용
    return                         // watchMs·onGoalMs·일간 3색·세션 로그 모두 미집계
  ...기존 누적 (pending 소급 귀속 v0.1.4 유지)

buildState()
  phase = 세션 있음  ? "active"
        : 시청 중    ? "no-goal"    // 세션 없이 브로드캐스트되는 시청 중 상태
        :             "idle"

[세션 종료]·세션 종료 배너는 세션(=목적 구간)에만 존재 — no-goal 위젯 버튼은 [목적 설정하기]뿐
```

- 근거: 목적 없는 시청이 "0%짜리 세션"으로 리포트·오늘 요약을 오염시킨 것이 본건. 게이지 빨강은 데이터 오염의 표증일 뿐이고, "합계 0 = 회색"(v0.1.3 규칙)으로는 친구 환경처럼 기록 시간 0일 때만 회색이 됐다 — 상태 자체가 없어서였다. 목적 없는 구간은 "세션 아님"으로 정의를 바꿔 세 로그·일간 3색·타이머 전부에서 동시에 해소된다
- "목적 없음 — 눌러서 설정" pill은 유지한다: 세션 미기록과 목적 설정 입구의 보존은 별개 관심사. 검색 안내 pill(U-17)과 함께 목적 설정 경로가 사라지지 않게 한다

## 위젯 목적 없음 상태 (FR-001 v0.1.5)

```
phase "no-goal":
  pill  = "목적 없음 — 눌러서 설정"          // 기존 안내 pill 유지
  card  = 타이틀 "목적 없음"
        + 힌트 "목적을 설정하면 세션이 시작돼요" (한 줄)
        + 부합률 게이지: 회색 바 + 값 "—"
        + 세션 경과 타이머: 미표시
        + 버튼 [목적 설정하기] (클릭 → 편집 상태 → [저장] 시 setGoal = 세션 시작)
```

- 근거: "회색이어야 한다"는 요구를 색만 고치면 타이머·버튼이 여전히 세션처럼 보인다. 목적 없음을 위젯의 제4 상태로 만들어 "세션이 아니다"를 시각·문구·버튼 3층으로 전달한다. 문구는 책망 없음·2줄 이내(헌장 P6, docs/03 §9)

## 면제 채널 = 경고 표시만 억제 (FR-004 v0.1.5 — 추가 접수 1)

```
onVideoChanged
  if (isChannelExempt(channel))            // [계속 보기] 30분 면제
    assessment = assessRelevance(...)      // 엔진 판정을 그대로 계산 — score 100/on-goal 단락 삭제
    exemptSuppressed = true                // 경고 표시만 억제하는 플래그
  else
    exemptSuppressed = false

onDriftStarted(assessment)
  if (exemptSuppressed)
    이탈 이벤트 기록(warningLevel: null) + driftCount 유지, 경고 미표시
  else
    level = decideWarningLevel(strictness, nonGoalStreak)  // 사다리 그대로

tickWatch                                  // 시청 시간 귀속
  band 그대로 (drift면 driftMs)            // 면제 채널이라도 onGoalMs에 가산하지 않음

onWarningResponse(keep-watching)           // v0.1.4 유지
  nonGoalStreak 유지 (리셋하지 않음)
```

- 근거: 면제를 "판정 단락"으로 구현한 것이 원인 — 면제 채널이 score 100/on-goal로 처리되니 ① 같은 채널 B가 streak를 리셋해 다른 채널 C에서 L3 대신 L2가 뜨고(사다리 한 단계 약화) ② B의 시청 시간이 부합 시간으로 가산됐다(딴 영상을 봤는데 부합률 상승). 면제의 본래 의미는 "그 채널에서 조용히 있겠다"는 표시 약속이지 판정 면책이 아니다 — 사용자가 요구한 대로 "경고만 끄고 부합 시간·연속 이탈 계산에서는 뺀다"
- 이탈 이벤트에 warningLevel null로 남기는 이유: 리포트 이탈 로그의 사실 기록은 유지하되 "경고를 띄웠느냐"와 분리한다(v0.1.4 체크박스 게이팅과 동일 패턴)

## 포트 단위 콘텐츠 일시정지 (FR-004 v0.1.5 — 추가 접수 2)

```
// background (session.ts)
pausedByContent: Map<포트 식별자, true>     // boolean 단일 플래그에서 포트별 집합으로

pause-toggle(paused: true)  → pausedByContent.set(발신 포트, true)
pause-toggle(paused: false) → pausedByContent.delete(발신 포트)
port.onDisconnect           → pausedByContent.delete(끊긴 포트)   // 새로고침·탭 닫힘

isPaused() = pausedByContent.size > 0 || pausedUntil > now   // 팝업 10분 일시정지는 기존 유지
```

- 근거: L3 게이트의 재생 일시정지(pause-toggle)가 SW 메모리 boolean으로 남으면 포트 주인(콘텐츠 스크립트)이 새로고침으로 사라져도 해제되지 않는다 — SW가 죽을 때까지 isPaused()=true로 video-changed·drift-started가 전부 무시되고, 위젯에는 일시정지 표시도 없어 "한 번의 새로고침으로 엄격 모드 회피"가 됐다. 일시정지의 소유자는 포트이므로 수명도 포트에 묻는다(헌장 P4 — SW·콘텐츠 수명 불일치 방어)
- 팝업의 10분 일시정지(pausedUntil, storage)는 사용자가 명시한 기간이므로 그대로 유지 — 두 일시정지는 소유자·수명이 다르다

## 채널명 정규화 — 앞의 "@" 제거 (FR-003 v0.1.5 — 질문 3 원인 ①)

```
normalizeChannelName(c)
  = c.trim().replace(/^@+/, "").toLowerCase().replace(/\s+/g, " ")
  // 기존: trim + 소문자 + 공백 정리만 — "@3blue1brown"과 "3blue1brown"이 다른 키였다

적용 지점(공통): 채널 허용 목록 매칭 · [계속 보기] 채널 면제 키 · 면제 조회
"3blue1brown"(허용 등록) ≡ "@3blue1brown"(DOM 수집) → 동일 키
```

- 근거: 시청 페이지 DOM은 @핸들, 설정 허용 목록·oEmbed에는 @ 없는 이름이 흔하다. 불일치면 ① 허용 채널이 "항상 관련" 취급을 못 받고 ② 면제 키가 어긋나 같은 채널인데도 면제가 발동하지 않아(쇼츠 33초 L1 관련도 0% 재경고) 세션이 끊긴 것처럼 보인다. 한 곳의 정규화 함수만 고쳐 두 지점이 동시에 해소된다

## 캐시 판정 우선 (FR-003/FR-010 v0.1.5 — 질문 3 원인 ②)

```
refineWithLlm(signal, goal, heuristic, action)
  cached = lookupCache(signal.videoId, hash(goal))
  if (cached) return cached               // 신규 — needsLlm 판단보다 앞에서 조회
  if (!needsLlm(heuristic, action)) return heuristic   // 기존: 맥락 신호 없는 이탈은 캐시를 못 봤다
  ...예산·호출 (기존)
```

- 근거: 배치 사이 리로드로 세션 경계가 생기면 freshSearch 같은 맥락 신호가 소실되고, 기존 코드는 needsLlm일 때만 캐시를 조회하므로 "같은 영상인데 리로드 뒤에는 캐시와 무관한 휴리스틱 L1(관련도 0%)"이 발화했다. 캐시는 videoId+목적 해시로 이미 확정된 판정이므로 맥락 신호 유무와 무관하게 재사용해도 안전하고, API 미호출·예산 미소비(FR-010 취지 그대로)다

## watch-tick URL 기준 즉시 집계 + 목적 변경 재판정 (FR-003 v0.1.5 — 질문 2)

```
content tickWatch()
  videoId = 현재 URL에서 추출한 영상 ID     // 신호 수집(제목·채널 렌더 대기) 성공과 분리
  send watch-tick { videoId, band: 판정 전이면 null, ms }
  // 기존: currentVideoId가 신호 수집 성공 시점에만 설정돼 tick이 발송되지 않았다 (~8초 지연)

background onWatchTick
  ...기존 누적 + pending 소급 귀속(v0.1.4) 유지 — 판정은 늦게 와도 시간은 처음부터 쌓인 뒤 귀속

reassessCurrentVideo()                      // setGoal 직후 호출
  현재 videoId의 판정 캐시 무시하고 video-changed 재요청 → 목적 변경이 즉시 반영된 band로 갱신
```

- 근거: "세션 경과는 영상 시작과 동시에"라는 기대는 시간 측정의 문제지 판정의 문제가 아니다. 시간은 URL(사실) 기준으로 즉시, 판정은 신호(해석) 기준으로 늦게 — v0.1.4의 소급 귀속이 이미 이 둘을 잇는 다리라서 집계 시작점만 앞당기면 된다. 녹화 플레이북의 "타이머 시작 ≤1초 확인"이 이 규칙의 검증 항목이다

## [온보딩 다시 보기] 메시지 흐름 (FR-006 v0.1.5 — 본문 5)

```
options [온보딩 다시 보기] → PageMessage reshow-onboarding → background
  ① 유튜브 탭 탐색 → tabs.update(active: true)로 앞으로 내세움
     (없으면 youtube.com 홈을 새 탭으로 열고)
  ② ttokbaro:onboarded 플래그 해제 → storage.onChanged로 열린 유튜브 탭 콘텐츠가 감지 → 온보딩 표시
  ③ 처리 결과를 옵션 페이지에 응답 → 토스트 "유튜브 탭에서 온보딩을 다시 열었어요"

기존: 옵션 페이지가 플래그만 해제 → 이미 열린 유튜브 탭에만 온보딩이 뜨고
      옵션 페이지(다른 탭)에는 아무 변화가 없어 "무반응"으로 보였다
```

- 근거: "작동은 하는데 보이지 않는" 버튼의 문제는 기능이 아니라 피드백 루프다. 유튜브 탭을 앞으로 내세워 온보딩 재표시를 사용자 눈앞으로 옮기고, 탭이 없거나 포커싱이 실패해도 토스트로 최소 피드백을 남긴다(작업 결과의 즉시 반영 — 헌장 P6 접근성)

## 홈 목적 물음 표시 조건 (FR-013 v0.1.5 — 본문 7)

```
content (홈 라우트 감지)
  if (url == youtube.com "/"               // 홈 도착
      && goal == null                      // 목적 없음
      && !온보딩 표시 중 && !경고(L1~L3) 표시 중 && !일시정지
      && 이번 홈 방문에서 미표시)            // 탭 내 메모리 플래그 — 저장소 키 없음
    → 우하단 pill "🦉 이번엔 무엇을 보러 왔나요?"

[검색으로 정하기] → 유튜브 검색창 포커스 (검색 실행 시 FR-002 자동 설정이 이어받음)
[직접 입력]       → 입력 카드 → [저장] → goal-set (setGoal = 세션 시작, FR-005)
[닫기]            → 다음 홈 방문까지 미표시 (같은 방문 내 재표시 없음)
```

- 근거: 목적 없는 방문의 유일한 입구가 검색이었다 — 홈 피드에서 바로 시작하면 물음 없이 "목적 없음" 상태로만 지나간다. 유튜브 위 오버레이(L-Injection) 최소 개입 원칙을 따라 pill 한 장으로 묻고, 빈도 제한(홈 방문마다 1회)으로 피로를 막는다. 저장소 키를 두지 않는 이유: "다음 홈 방문" 경계는 탭 수명과 자연 결합하고, 영속 설정으로 만들면 다시 물어야 할 때도 영영 묻지 못하게 된다(fail-open — 다시 묻는 쪽이 안전)

## 온보딩 스텝 전이도 (FR-007/FR-009 v0.1.5 — 본문 6)

```
STEP1 환영 → STEP2 작동 방식 → STEP3 엄격도 → STEP4 모델 선택
STEP4: 선택지 2개 — "무료 모델"(먼저 배치, 기본 선택) | "유료 모델"
  무료(기본): 같은 화면에 무료 프로바이더(Gemini·OpenRouter)·모델·API 키·[연결 테스트]·발급 링크
              [설정 완료] — 키 없이도 완료 가능(기본값) → 종료
  유료 + [다음] → STEP5 유료 모델 연결(OpenAI·Anthropic·모델·키·[연결 테스트]) → [설정 완료] → 종료
키보드: ESC 전체 건너뛰기 / ← 뒤로 / → 앞으로(STEP4에서는 유료 선택 시에만 STEP5로)
        무료 선택 상태에서 Enter는 [설정 완료]
```

- 근거: 4개 프로바이더 라디오는 "무료인지 유료인지"라는 첫 질문을 사용자 대신 코드로 물어본 꼴이었다 — 무료 티어만 쓸 사용자에게 4지선지+키 입력은 장벽이고, 온보딩 이탈은 곧 키 미설정·기능 저하로 이어진다. "무료/유료" 1비트 선택 → 무료는 당장 완료(키 없이 기본 동작 유지, 헌장 P2), 유료만 5번 화면으로 깊게 — 키보드 경로는 전 단계 열어둔다(헌장 P6)
- 설정(FR-006)도 같은 "무료 | 유료" 세그먼트로 정렬해 온보딩과 설정이 동일 모델을 공유한다(그룹 전환 시 첫 프로바이더+기본 모델 선택 — 선택지 일관성)

## 검증 중 발견한 경미 버그 2건 — 같은 라운드 수정 (E2E V7·V8)

```
① [검색으로 정하기]·검색 안내 pill 클릭 → activeElement가 BODY로 남음
   원인: 셀렉터 `ytd-searchbox input[name='search_query'], form#search-form …, input#search`가
         홈의 신형 <yt-searchbox> 마크업과 불일치(기존 U-17 pill도 같은 결함을 가지고 있었다)
   수정: ui/injection/searchInput.ts — 세대별 다중 폴백(보이는 첫 후보) + 검색 버튼 클릭 폴백
         (실패해도 호출 흐름은 유지 — fail-open)

② [온보딩 다시 보기] → 유튜브 탭이 있어도 매번 새 홈 탭 개방
   원인: chrome.tabs.query({ url })은 사이트 접근 권한이 런타임에 제한되면 빈 결과를 돌려준다
   수정: background/onboarding.ts — 살아 있는 콘텐츠 포트의 sender.tab(id·windowId는 권한 무관)에서
         가장 최근 탭을 골라 tabs.update·windows.update, 없으면 홈 탭 생성(실패 시에도 홈 탭으로 폴백)
```

- 근거: 둘 다 "기능은 있지만 사용자 의도가 묻힌다"는 피드백 본문 5와 같은 종류의 UX 결함이다. 셀렉터·tabs API 다중 폴백은 헌장 P4(유튜브는 우리의 코드가 아니다 · 서비스 워커·권한 상태는 언제든 바뀐다)의 적용이다
