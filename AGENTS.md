# AGENTS.md — 똑바로 (Ttokbaro) 레포 에이전트 가이드

AI 에이전트가 이 레포에서 작업할 때 따를 규칙. 프로젝트 원칙의 근거는 `specs/constitution/constitution.md`, 변경 이력은 `specs/changes/`를 참조.

## 프로젝트 개요

유튜브 목적 지킴이 Chrome 확장(MV3): 검색어→목적 자동 설정(Gemini 정제) + 이탈 감지 + 3단계 경고 + 세션 리포트. TypeScript/React 18/Tailwind v4/Vite+CRXJS. 데이터는 100% chrome.storage.local(서버 없음).

## 필수 명령어

```bash
pnpm install && pnpm build   # 빌드 (dist/ = 사이드로드 대상)
pnpm test                    # vitest (커밋 전 반드시 통과)
pnpm typecheck               # tsc --noEmit (strict)
pnpm zip                     # dist → ttokbaro-v<ver>.zip (릴리스 아티팩트)
cd docs && ./build.sh        # 문서 PDF 재빌드 (pandoc+mermaid+tectonic+rsvg)
```

- 패키지 매니저는 **pnpm**. 의존성 추가는 신중하게(스코프 규율) — 추가 시 `pnpm.onlyBuiltDependencies` 확인.
- 커밋 게이트(헌장 P5): **tsc + vitest + build 전부 통과 없이 푸시 금지**. 동작 변경엔 테스트 1개 이상.

## 웹 브라우징 — ego-browser 선호

- 웹 작업(테스트, 사이트 조사, 확장 E2E)은 **ego-browser로만** 수행. 다른 브라우저·Playwright·Computer Use로 웹을 만지지 않는다.
- 시작 전 `ego-browser skill`로 최신 가이드 확인(대화 요약/컴팩트 후에도 재실행).
- Task space 규칙: 목적별 1개 스페이스(`createTaskSpace` → 이후 `useTaskSpace`), 사용자에게 넘길 땐 `handOff`, 이어받을 땐 `takeOverTaskSpace`. 완료 시 `task.finish({keep:[...]})`.
- 관찰 우선: 행동 전 스냅샷, 한 라운드에 행동+대기+스냅샷 묶기, 스크린샷은 스냅샷으로 안 될 때만.
- 로그인/캡차 등 사용자 개입 필요 시 `handOff()` 후 명시적 확인을 받고 `takeOverTaskSpace`로 재개.
- 이 레포의 E2E 표준 환경: ego lite에 확장 언팩 로드됨. **확장 대상(chrome-extension://) CDP는 `ego://flags/#allow-ego-node-cdp-extension-targets` 활성화 + 재시작 필요**. 옵션 페이지 작업 전 notifications 권한 프롬프트는 `page.cdp("Browser.setPermission", {permission:{name:"notifications"}, setting:"denied", origin})`으로 사전 차단.

## 데스크톱 자동화 — open-computer-use

- 네이티브 다이얼로그(폴더 피커 등) 등 브라우저 밖 macOS UI 작업에만 사용. 웹 작업엔 쓰지 않는다(ego-browser 우선).
- 접근성 트리 기반으로 `query` → `click/set_value/press_key` 순서로 정밀 조작. macOS 폴더 피커는 Cmd+Shift+G가 안 열리면 사이드바→컬럼 뷰 클릭 탐색으로.

## 서브에이전트 규칙 — 기본값은 위임이다

- **ego-browser/open-computer-use를 쓰는 작업은 반드시 서브에이전트에게 시킨다** (브라우저 스냅샷·스크립트 출력이 메인 컨텍스트를 크게 잡아먹음).
- **병렬화**: 독립적인 작업(예: 엔진 vs UI, 조사 vs 구현)은 `subagent` 워크플로우로 동시 실행.
- 병렬 빌드 패턴(검증됨): ①공유 계약(`src/core/types.ts`)을 먼저 확정 ②파일 소유 범위가 겹치지 않게 작업 분배 ③의존성·빌드는 사전에 본체가 처리 ④에이전트에게 git·install 금지 지시 ⑤각자 검증(tsc/vitest) → 통합자가 마무리.
- 서브에이전트가 막히면 `subagent_status`로 확인 후 원인을 짚어 `subagent_steer` (예: L1 미발화 → 쿨다운 원인 지적). 30분 이상 실행은 정상일 수 있음(활동 타임스탬프 기준 판단).
- 결과는 서브에이전트의 최종 출력(print)으로 받고, 긴 내용은 artifact 경로를 지정해 파일로 남기게 한다.

## 확장 프로그램 개발 루프

1. 코드 수정 → `pnpm build`
2. ego lite에서 `chrome://extensions` → '똑바로'의 **새로고침** 버튼(설정·API 키는 유지됨)
3. ego-browser로 재검증(변경 지점 스크린샷 → `docs/testing/screenshots/`)
- DOM 셀렉터는 유튜브 리디자인에 깨질 수 있다: 신호 수집은 폴백 체계를 유지하고, **판정 불확실 시 경고 없음(fail-open)** 이 기본이다(헌장 P1).
- 알려진 함정: 검색 자동 목적은 세션당 쿨다운·세션 경계에 민감 — 재현이 안 되면 먼저 [세션 종료]로 새 세션을 시작할 것.

## 문서 파이프라인

- Markdown → PDF: `docs/build.sh` (pandoc + mermaid-filter + **tectonic** — MacTeX/xelatex은 이 기기에 없음 + rsvg-convert + Chrome).
- mermaid-filter는 `PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` 필요(build.sh에 이미 설정).
- 한글 폰트: Apple SD Gothic Neo. mermaid 문법 주의: 라벨에 `이(가)` 등 파이프·특수문자 취급, 빈 edge(`-. .->`) 금지.
- PDF 검증은 `pdftotext`/`pdfimages -list`/`pdftoppm`으로.
- 스펙 변경은 `specs/changes/NNN--이름/`에 기록하고 헌장(`specs/constitution/`)과 충돌 없게.

## 시연·녹화

- ego-browser에는 녹화 API가 없다(473행 help() 전수 확인). 검증된 방법: **CDP `Page.startScreencast`** (JPEG 프레임 → ffmpeg H.264 조립) — OS UI 노출이 없어 깔끔함.
- 폴백: macOS `screencapture -v`(TCC 권한 확인 필요) 또는 OpenScreen.
- 자막 버전은 **filmcraft-cli**. 산출물은 `repo/demo/`에 정리 — `scenarios/s[n]/README.md`(시나리오 정의·녹화 플레이북·버전별 기록, 선택 assets/) + `v[n].[n].[n]/s[n]/demo-raw.mp4·demo-captioned.mp4·captions.srt` (s1=메인 롱폼, s2=쇼츠. 원본은 편집 없이 보존, 100MB/파일 GitHub 한도 준수).

## Git·보안

- 기본 브랜치 main. 기능은 `feat/...` 브랜치 — **공통 문서(specs/, docs/, README, AGENTS.md)는 main에** 커밋(다른 브랜치에 얹히면 cherry-pick으로 옮기고 원 브랜치 복원).
- **시크릿 커밋 금지**: Slack webhook URL, API 키, `~/.pi/agent/auth.json` 내용은 절대 레포에 넣지 않는다. LLM 키가 필요한 테스트는 사용자에게 위치만 확인받고 로컬에서 직접 주입.
- 완료 보고는 사용자가 지정한 Slack webhook으로 전송(URL은 커밋 금지).

## 문서 규칙

- 모든 문서·커밋 메시지·UI 문구는 한국어. 커밋 메시지: `feat|fix|docs|chore: 요약`.
- 기능 요구사항은 `docs/02_기능명세서.md`의 **FR/OP ID**로 관리 — 새 기능은 문서에 ID를 등록한 뒤 구현. UI 문구 톤 규칙(2줄 이내, 책망 금지, 조사 오류는 문구 회피)은 docs/03 §9.
