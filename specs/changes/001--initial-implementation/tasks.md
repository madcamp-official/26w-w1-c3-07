# 변경 #001 — 작업 목록 (전부 완료)

## 1. 기획·설계 (D1 오전)

- [x] Notion 공통과제 I 요구사항 확인 (ego-browser, Gmail 인증 코드 경유)
- [x] 경쟁 서비스 실사: Chrome 웹스토어 8종 (Unhook 100만/숨김형 vs Intent·Curb·Deliberate·YT Mindful 5~20명/목적형)
- [x] 기획안 작성 — 차별점 6가지(D1~D6) + 경쟁사 보강점 5가지 반영
- [x] 기능명세서 작성 — FR-001~007 / OP-001~006 / NFR-01~06 (ID 체계)
- [x] IA·화면설계서 작성 — 3계층 IA, 화면 7종 SVG 와이어프레임, mermaid 7종
- [x] Chrome 내장 AI 조사(서브에이전트) → Gemini Nano 한국어 미지원 확인 → LLM 기본 경로를 사용자 Gemini 키로 확정
- [x] PDF 3종 빌드 파이프라인 (pandoc + mermaid-filter + tectonic + rsvg-convert), `docs/build.sh`

## 2. 스캐폴드

- [x] 팀 레포 클론 (madcamp-official/26w-w1-c3-07) + 문서 반입
- [x] Vite + CRXJS + React 18 + Tailwind v4 + TS strict + Vitest
- [x] 공유 계약 `src/core/types.ts` (메시지 프로토콜·스토리지 키·임계값) — 이후 통합 단계에서 additive 보강
- [x] 빌드·타입체크 통과 확인 후 푸시 (`76ca0a3`)

## 3. 핵심 엔진 (병렬 서브에이전트 A)

- [x] `core/tokenize.ts` — 한글 유니그램+바이그램(조사·불용어 처리), 영문 소문자화
- [x] `core/relevance.ts` — 가중 토큰 오버랩(제목 .5/채널 .2/태그 .3) + 행동 보정(추천체인 -20·자동재생 -10·검색직후 +10) + 3밴드 판정 + 허용 채널 즉시 부합 + fail-open
- [x] `core/normalizer.ts` — Gemini 목적 정제(FR-002 판단 기준 내장 프롬프트, 3초 타임아웃) + 키워드 폴백
- [x] `core/storage.ts` — StorageLike 어댑터(chrome/InMemory), 90일 프루닝
- [x] `core/csv.ts` — BOM+CRLF Excel 호환 CSV
- [x] `background/session.ts` — 세션 라이프사이클, 엄격도별 경고 레벨, L1 쿨다운, keep-watching 30분 면제, SW 재시작 복구

## 4. UI (병렬 서브에이전트 B)

- [x] S1 온보딩 3스텝 / S2 위젯 3상태(드래그 스냅·자동 축소) / S3 경고 L1·L2·L3 / S5 배너+리포트 / S6 설정 3탭 (Shadow DOM 격리)
- [x] S4 팝업 대시보드 360px (실시간 갱신, 3색 스택바)
- [x] mock 데이터소스로 독립 컴파일 (계약 인터페이스 준수)

## 5. 통합

- [x] `content/index.ts` 전면 구현 — 검색 감지(yt-navigate-finish+폴링), 영상 신호 수집, 행동 신호(체인·자동재생), 1초 watch-tick, pagehide 세션 종료, 포트 메시징, Shadow DOM 마운트, L3 일시정지/재개
- [x] `ui/realDataSource.ts` — popup/options/content 공유 실데이터 소스 (포트+storage.onChanged 이중 구독, SW 사망 재연결)
- [x] mock → DEV 전용 격리, 계약 보강(VideoActionSignals, pausedUntil, lastActivityAt, DailyBands)

## 6. 배포 v0.1.0

- [x] README 템플릿 채움 (팀원/기획/일정/명세/IA/DB스키마/API문서/기술스택/배포/회고-예정)
- [x] `docs/04_수동테스트_체크리스트.md` (12항목)
- [x] zip + 태그 + GitHub Release

## 7. QA → 수정 → 재검증

- [x] ego-browser E2E 12항목 + UX/비주얼 검증 (스크린샷 32장, `docs/testing/테스트_결과.md`)
- [x] 발견 18건: High 3(LLM 모델 404·오버레이 공백·일시정지 미반영) / Medium 5 / Low 10
- [x] 18건 전부 수정 (`db356b9`) — 모델 교체(gemini-3.5-flash-lite)+사유 구분, React #185 루프 가드+에러 바운더리, pausedUntil 커밋 통일, fail-open 가드, 채널 중복 제거, 숨김 영속화, WCAG AA 버튼 색 등
- [x] 재검증 통과 — 테스트 110/110, tsc strict, 브라우저 실측(LLM 연결 성공·정제 배지·0.6초 일시정지 전파), 스크린샷 40장
- [x] UX 개선: 검색 유도 pill(SearchHint, idle 세션 1회)

## 8. 시연·릴리스 v0.1.1

- [x] CDP Page.startScreencast 녹화(111초 1080p) → `demo/v0.1.0/s1/demo-raw.mp4` (원본 보존)
- [x] filmcraft-cli 자막본 `demo/v0.1.0/s1/demo-captioned.mp4` + `demo/v0.1.0/s1/captions.srt`
- [x] v0.1.1 bump → zip → 태그 → Release (zip + 영상 2종 첨부)

## 보류 (의도적)

- [ ] OP-001 LLM 의미 매칭 (D4 예정 — 로컬 엔진의 한국어 온골 한계 참조: design.md §제약)
- [ ] OP-002 숏츠 / OP-005 자유 탐색 / OP-006 내장 AI — 보류 사유는 proposal.md §2
- [ ] 회고 문서 (D7) / README 팀원 실명 (확정 대기)
