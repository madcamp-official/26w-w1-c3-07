# 변경 #002 — 설계

## 아키텍처 개요

```
core/llm.ts (신규)          LLM 프로바이더 어댑터 통일 인터페이스
  ├─ Gemini      generateContent (기존 normalizer 로직 흡수)
  ├─ OpenAI호환  chat/completions — OpenAI·OpenRouter 공용 (베이스 URL만 분기)
  └─ Anthropic   messages (x-api-key 헤더)

core/llmRelevance.ts (신규)  경계 케이스 의미 판정 (프롬프트/파서/캐시/예산)
core/normalizer.ts (수정)    requestGemini → core/llm.ts 위임
core/relevance.ts (수정)     재생목록 토큰 → 제목 파트 병합
core/types.ts (수정)         LlmProvider·llmModel·apiKeys·VideoSignal.playlist·widget.position
core/storage.ts (수정)       clearLogs 확장(일간 집계)·키 마이그레이션·판정 캐시 저장소
background/session.ts (수정) onVideoChanged에 LLM 경계 보강·resetStats()
background/index.ts (수정)   llm-ping 라우팅(콘텐츠 CORS 회피)·reset-stats 확장
content/index.ts (수정)      재생목록 제목 수집
ui/injection/Onboarding.tsx  스텝4 LLM 연결
ui/pages/SettingsPage.tsx    LLM 연동 섹션 재설계(프로바이더·모델·키)
ui/injection/GoalWidget.tsx  자유 드래그로 교체
```

## 핵심 설계 결정

### 1. 프로바이더 추상화 — 어댑터 3종
- OpenAI와 OpenRouter는 요청/응답 형태가 동일(`chat/completions`) → 하나의 어댑터에 베이스 URL·헤더만 분기
- Anthropic은 `x-api-key` + `anthropic-version` 헤더의 별도 형태, Gemini는 기존 구현 재사용
- `llmComplete(cfg, {system, user, maxTokens, temperature}, fetchImpl, timeoutMs)` → 순수 텍스트 반환
- ping은 실제 1회 호출로 검증(기존 F-8 패턴 유지): 401/403→키, 404→모델, 그 외→네트워크

### 2. ping은 반드시 background 경유
- 콘텐츠 스크립트(온보딩)는 origin CORS 제약을 받는다(api.openai.com는 브라우저 직접 호출 차단)
- 확장 서비스 워커는 host_permissions로 자유롭다 → `PageMessage {type:"llm-ping"}`을 background에 보내 검증
- 옵션 페이지도 같은 경로 사용(일관성)

### 3. 경계 + 맥락 있는 이탈만 LLM 판정
- 트리거: 휴리스틱 점수 35~54(경계) 또는 drift + 맥락 신호(재생목록 시청·검색 직후 유입)
- v0.1.2 E2E 실측: 실제 점수는 양극화(10/25/55+)돼 경계 밴드에 거의 안 들고, 한국어 목적×영어 영상
  토큰 교집합 부재로 관련 영상이 drift 오판 → 오탐 경고가 미탐보다 위험(헌장 P1)이므로
  "사용자 의도 맥락이 있는 drift"도 의미 재판정 대상에 포함했다. 무료 한도는 캐시+예산으로 보존
- `videoId + 목적문 해시` 캐시(300건 FIFO) + 일일 예산 40회 → 예산 소진·실패·타임아웃(4초) 시 휴리스틱 유지
- 응답은 엄격 JSON `{band, reason}`; 파싱 실패는 fail-open
- LLM band → 점수는 고정 매핑(75/45/15) — 점수는 표시·로그용이고 band가 행동을 결정하므로
  가짜 정밀도를 만들지 않는다

### 4. 재생목록 신호는 "제목 파트 병합"
- 가중치 구조(0.5/0.2/0.3)를 유지하면서 재생목록 토큰을 제목 토큰 집합에 합친다
- 셀렉터: 큐 패널(`ytd-playlist-panel-renderer #playlist-title` 등) → 실패 시 미첨부(fail-open)

### 5. 통계 초기화 범위
- `clearLogs()`: sessions + driftEvents + **dailyBands** 스토리지 제거
- `SessionManager.resetStats()`: 메모리 dailyBands·진행 세션 통계 0 초기화(세션은 유지 — 위젯/목적 연속성),
  진행 세션의 저장 로그 삭제
- 설정·목적·온보딩 플래그는 유지 (기존 계약)

### 6. 위젯 자유 드래그
- 기존 `useCornerDrag`(코너 스냅)를 `useFreeDrag`로 교체: 임계값 4px·포인터 캡처·뷰포트 clamp는 기존 패턴 재사용
- 위치는 `settings.widget.position`(px)에 저장 — 설정 라운드트립 없이 드래그 중 로컬 state로 구동
- 코너 설정 변경 시 position 초기화(코너 기본 배치로 복귀하는 유일한 출구)

## 저장 스키마 변경

```ts
Settings {
  llmProvider: "gemini" | "openrouter" | "openai" | "anthropic"   // 기본 "gemini"
  llmModel: string                                                // "" = 프로바이더 기본
  llmRelevance: boolean                                           // 기본 true
  apiKeys: { gemini, openrouter, openai, anthropic }              // 기본 전부 ""
  widget.position: { x, y } | null                                // null = 코너 기본
  // legacy: geminiApiKey → loadSettings에서 apiKeys.gemini로 마이그레이션
}
STORAGE_KEYS {
  llmVerdicts: "ttokbaro:llm-verdicts"   // 캐시: { [key]: {band, reason, at, model} } 최대 300
  llmUsage: "ttokbaro:llm-usage"         // { dayStart, count } 일일 예산
}
VideoSignal { ..., playlist?: string }
DriftAssessment { ..., engine?: "heuristic" | "llm" }
```

- `SCHEMA_VERSION` 1 유지 — 마이그레이션은 loadSettings 병합 시점에 암묵 수행(손상값 방어 패턴과 동일)

## 리스크와 완화

| 리스크 | 완화 |
|---|---|
| 무료 한도 초과 | 경계 전용 트리거 + 캐시 + 예산 40회 — 초과 시 자동 휴리스틱 |
| LLM 지연으로 판정 늦어짐 | 최대 4초 대기(경계 케이스만), 타임아웃 시 즉시 휴리스틱 |
| 모델 ID 노후화(수시 변동) | 드롭다운은 큐레이션 최소집합, ping으로 사전 검증 가능 |
| OpenAI/Anthropic 유료 오남용 | 예산 상한·경계 전용 트리거로 호출 수 자체를 제한 |
| 유튜브 DOM 변경으로 재생목록 수집 실패 | 미첨부 시 기존 판정과 동일(fail-open) |
