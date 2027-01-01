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
  (활성 목적은 스탬프 없음 — 다음 종료 때 새 TTL이 찍힌다)

SW 재시작 (doInit)
  저장된 goal 만료 → 폐기. 아니면 대기 상태로 로드 (openSession 판정과 동일 규칙)
```

- 저장 위치: 기존 `ttokbaro:goal` (chrome.storage.local) — 새 키 없이 `Goal.expiresAt` 선택 필드 추가. 레거시 저장값(필드 없음)은 활성 목적으로 호환 해석
- 세션스토리지 미사용 근거: 목적은 background 소유 상태. 탭 생명주기와 무관하게 SW 재시동·탭 재오픈·새 탭에서 같은 규칙으로 복원돼야 하고, 스토리지 계층에 두면 단일 원천을 유지할 수 있다
- 무활동 역산 종료(endedAt=lastActivityAt)에서도 동일 규칙 — 마지막 활동 후 1시간이 복원 창

## 게이지 추정 (FR-001 v0.1.3)

- `estimateSessionBands`: 오늘의 borderline+drift ≤ 0 → 미판정 구간을 표시하지 않는다(판정된 onGoal만; 합계 0은 회색 바 "아직 기록이 없어요")
- 오늘 비부합 데이터가 있을 때는 기존대로 그 비율로 추정 — "오늘 패턴" 근거가 있을 때만 색을 입힌다

## 온보딩 프로바이더 그리드

- 버튼 `flex flex-col items-start` — 버튼 UA의 수직 중앙 정렬 경향 제거, 내용 상단 좌측 고정
- 타이틀 행 `flex items-center gap-1.5 whitespace-nowrap` + 배지 `shrink-0` — "Gemini · 무료 모델" 항상 동일 줄
- freeNote 한 줄화("무료 티어 (하루 소수 회)" / "무료 모델 (하루 약 50회)") — 셀 높이 균일

## 시연 (엄격·L3)

엄격 모드 경고 경로: 첫 이탈 → L2(논블로킹 다이얼로그) — 응답 없이 다음 무관 영상 클릭 → 연속 이탈(streak 2) → **L3 게이트**(재생 일시정지 + 10초 카운트다운 → [그래도 볼래요] → 재생 재개)
