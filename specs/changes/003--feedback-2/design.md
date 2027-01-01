# 변경 #003 — 설계

## 목적 TTL (FR-002 v0.1.3)

```
세션 종료 (closeSession)
  goal ≠ null → goal.expiresAt = 종료시각 + GOAL_TTL_MS(1h)
                메모리·스토리지 동일 사본 유지 (phase=idle — 위젯 숨김)
  goal = null → 그대로 null

재방문 첫 활동 (touch → openSession)
  goal 스탬프 있음 + now < expiresAt → 복원: 스탬프 제거 후 활성 목적화
  goal 스탬프 있음 + 만료              → 폐기: setGoal(null)

SW 재시작 (doInit)
  저장된 goal 만료 → 폐기. 아니면 대기 상태로 로드 (openSession 판정과 동일 규칙)
```

- 저장 위치: 기존 `ttokbaro:goal` (chrome.storage.local) — 새 키 없이 `Goal.expiresAt` 선택 필드. 레거시 저장값(필드 없음)은 활성 목적으로 호환 해석
- 세션스토리지 미사용 근거: 목적은 background 소유 상태. 탭 생명주기와 무관하게 SW 재시동·탭 재오픈·새 탭에서 같은 규칙으로 복원돼야 하고, 스토리지 계층에 두면 단일 원천을 유지할 수 있다
- 무활동 역산 종료(endedAt=lastActivityAt)에서도 동일 규칙 — 마지막 활동 후 1시간이 복원 창

## 게이지 추정 (FR-001 v0.1.3)

- `estimateSessionBands`: 오늘의 borderline+drift ≤ 0 → 미판정 구간을 표시하지 않는다(판정된 onGoal만; 합계 0은 회색 바 "아직 기록이 없어요")
- 오늘 비부합 데이터가 있을 때는 기존대로 그 비율로 추정 — "오늘 패턴" 근거가 있을 때만 색을 입힌다

## 온보딩 프로바이더 그리드 (FR-009)

- 버튼 `flex flex-col items-start` — 버튼 UA의 수직 중앙 정렬 경향 제거, 내용 상단 좌측 고정
- 타이틀 행 `flex items-center gap-1.5 whitespace-nowrap` + 배지 `shrink-0` — "Gemini · 무료 모델" 항상 동일 줄
- freeNote 한 줄화("무료 티어 (하루 소수 회)" / "무료 모델 (하루 약 50회)") — 셀 높이 균일

## Shadow DOM 그림자 (P0)

- Tailwind v4의 shadow/ring 유틸은 `@property` 등록(초기값)에 의존하는데 Shadow DOM `<style>` 안의 @property는 Chrome이 무시한다 → box-shadow가 none으로 전멸(옵션 페이지는 정상)
- 해결: 컴파일 CSS에서 `@property` 블록만 추출해 `document.head`에 주입(`ttokbaro-tailwind-properties`, 멱등) — 문서 레벨 등록은 섀도우 트리에도 적용된다
- 토큰도 강화: `--shadow-card: 0 1px 3px 16%, 0 6px 20px 18%` / `--shadow-float: 0 2px 8px 20%, 0 18px 48px 30%` (2중)

## 쇼츠 지원 (P0/P1 — QA 보고서 §5)

- **watch-tick**: `activeVideoElement()`가 후보(#shorts-player → #movie_player → video 폴백) 중 '재생 중 + 보이는(rect>1)' 것을 고른다 — 쇼츠에서 스테일 0×0 #movie_player를 잡아 시청 시간이 0이던 버그 수정(dailyBands·세션 flush·SW 생존 연쇄 해소)
- **신호 수집**: 제목 `yt-shorts-video-title-view-model h1`(보이는 인스턴스), 채널 `yt-reel-channel-bar-view-model .ytReelChannelBarViewModelChannelName`
- **playerRect**: #shorts-player(보이는 것) 우선 — 위젯 겹침 자동 축소가 쇼츠에서 동작
- **휠 전달**: 위젯 위 wheel을 순간 host 숨김 → 하단 요소 탐색 → WheelEvent 재디스패치로 유튜브에 넘긴다(쇼츠 스와이프 차단 방지)
- **드래그 직후 겹침 재판정**: 겹침 효과 의존성에 position 추가 — rect 불변이라 재판정이 안 되던 문제

## SPA 전환 레이스 오판 방어 (P1 — 라디오 재생목록 오판)

- 원인(실증 재현): SPA 전환 중 h1이 비어 있을 때 document.title 폴백이 **검색 페이지 탭 제목 "(619) 딥러닝"**을 영상 제목으로 채택 → 제목 5/5 일치(+50) + 검색 직후(+10) = 60점 오판 → 부합률 상승
- 방어(다층):
  1. h1/쇼츠 제목이 렌더될 때까지 재시도(10초, SIGNAL_RETRY_MAX) — document.title 폴백은 재시도 소진 후만 허용
  2. 폴백 시 "(N) " 알림 카운트 접두 제거
  3. background `TAB_TITLE_FALLBACK`을 "(N)" 접두 전반으로 확장(판정 보류)
  4. 직전 영상과 동일 제목은 스테일 의심 → 재시도 후 수용(동일 제목 영상 존재)
  5. LLM 판정 캐시 TTL 7일 — 오판이 캐시로 굳는 것 방지

## 로고 (피드백)

- `LogoMark`('똑' 텍스트 배지) → v2 부엉이 Owl 렌더 — 옵션·팝업 상단·위젯 pill/카드 전역
- 확장 아이콘: `docs/assets/character/ttokttok-proud.svg` → rsvg-convert 16/32/48/128 PNG → manifest `icons` + `action.default_icon` (아이콘 없으면 Chrome이 이름 첫 글자 '똑' 배지를 자동 생성했었음)

## [리포트 보기] 차단 픽스

- 콘텐츠 스크립트에는 chrome.tabs가 없고, 웹페이지의 `window.open(chrome-extension://…)`은 Chrome이 차단("차단됨" 에러)
- `openOptionsPage` → background `open-options` 메시지(PageMessage) → SW가 `chrome.tabs.create` — 모든 컨텍스트에서 동작

## 시연 (엄격·L3)

엄격 모드 경고 경로: 첫 이탈 → L2(논블로킹 다이얼로그) — 응답 없이 다음 무관 영상 클릭 → 연속 이탈(streak 2) → **L3 게이트**(재생 일시정지 + 10초 카운트다운 → [그래도 볼래요] → 재생 재개). 메인 데모(123초)와 쇼츠 데모(54초) 2종 — 녹화 패턴은 CDP `Page.startScreencast` 실시간 페이싱(ffconcat) 재사용.
