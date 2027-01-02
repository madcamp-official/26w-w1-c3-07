/**
 * 똑바로 콘텐츠 스크립트 — 유튜브 DOM 신호 수집 엔진 + Shadow DOM 오버레이 마운트.
 *
 * 동작 플로우:
 *   1. body 직계 host div + attachShadow(open) → mountOverlays(shadow, store)
 *      (스토어는 createRealDataSource 위에 createTtokbaroStore — popup과 같은 계약)
 *   2. chrome.runtime.connect({ name: "ttokbaro-content" }) 포트로
 *      ContentMessage(search-detected / video-changed / watch-tick / drift-started·ended /
 *      warning-response / goal-set / session-end / pause-toggle)를 보내고
 *      BackgroundMessage(state-changed / show-warning / drift-assessment-result)를 받아 store·엔진에 반영
 *   3. 검색 감지: URL /results?search_query= 파싱 — 'yt-navigate-finish' 이벤트 + 1초 URL 폴링 폴백
 *   4. 영상 신호 수집: 제목(h1.ytd-watch-metadata → document.title 폴백), 채널(#channel-name →
 *      ytd-channel-name), 태그(설명란 해시태그 + keywords 메타) → video-changed + 행동 신호(action)
 *      · recommendChain: 사이드바/엔드스크린 추천 클릭 연속 횟수
 *      · autoplay: 사용자 클릭 없이 다음 영상 전환
 *      · freshSearch: 마지막 검색 후 60초 이내
 *   5. 1초 watch-tick(현재 band 포함), pagehide 시 session-end(tab-close)
 *   6. show-warning → store 반영(오버레이 표시), L3 게이트 진입 시 video.pause() + pause-toggle
 *      [목적으로 돌아가기] 응답 시 목적 관련 검색 결과 페이지(/results?search_query=<목적>)로 이동
 */
import { createRealDataSource, type RealDataSourceExtras } from "../ui/realDataSource";
import { createTtokbaroStore, type PlayerRect, type TtokbaroStore } from "../ui/store";
import type { TtokbaroDataSource } from "../ui/store";
import { mountOverlays } from "./ui/mount";
import { parseVideoId, resolveWatchTickVideoId } from "./watchTick";
import { dedupeChannelName } from "../core/relevance";
import type {
  DriftAssessment,
  VideoActionSignals,
  VideoSignal,
  WarningLevel,
  WarningResponse,
} from "../core/types";

/** 마지막 검색 후 이 시간 안에 유입된 영상은 '검색 직후'(+10 보정)로 본다 */
const FRESH_SEARCH_WINDOW_MS = 60 * 1000;
/** 이 시간 안에 클릭이 있었으면 클릭 기반 내비게이션으로 본다(자동재생 아님) */
const AUTOPLAY_WINDOW_MS = 3 * 1000;
/** 영상 DOM 신호(제목) 수집 재시도 한도 — 1초 폴링 기준 10초 */
const SIGNAL_RETRY_MAX = 10;
/** [목적으로 돌아가기] 응답을 background에 보낸 뒤 이동하기까지의 여유 */
const RETURN_NAVIGATE_DELAY_MS = 200;
/** 같은 검색어 재검색 시 목적 재설정 대우 최소 간격 (U-1) */
const SAME_QUERY_REDETECT_MS = 60 * 1000;

/**
 * v0.1.4 (feedback-3) — 광고(프리롤·미드롤) 재생 중 여부.
 * 광고 구간에는 판정도 시청 집계도 보류한다: 프리롤 중 수집된 광고 크리에이티브 신호로
 * 이탈 오판이 확정되면 본영상 재생 후에도 같은 videoId라 재판정되지 않아 세션 전체가
 * 오염된다(부합률 0% 고정·유령 이탈 카운트 — fail-open 원칙 위반). 셀렉터가 바뀌면
 * false를 반환해 기존 동작으로 되돌아간다(폴백). */
function isAdPlaying(): boolean {
  const player = document.getElementById("movie_player");
  if (player === null) return false;
  const classes = player.classList;
  return classes.contains("ad-showing") || classes.contains("ad-interrupting");
}

/** 사이드바/엔드스크린 등 '추천으로 이어지는 클릭' 판정 셀렉터 (FR-003 행동 신호) */
const RECOMMEND_SELECTOR = [
  "ytd-compact-video-renderer",
  "ytd-compact-playlist-renderer",
  "ytd-compact-radio-renderer",
  "ytd-endscreen-element-renderer",
  ".ytp-endscreen-content",
].join(", ");

// ---------- URL 파싱 (영상 id 파서는 watchTick.ts — A6에서 watch-tick과 공유) ----------

/** /results?search_query= — null이면 검색 결과 페이지가 아니다 */
function parseSearchQuery(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.pathname !== "/results") return null;
    const query = u.searchParams.get("search_query");
    return query !== null && query !== "" ? query : null;
  } catch {
    return null;
  }
}

// ---------- 영상 신호 수집 (FR-003, 실패 시 폴백 — fail-open) ----------

function readVideoTitle(): string {
  // 일반 watch: h1 → 쇼츠: 쇼츠 전용 제목 뷰 → 폴백: 탭 제목
  // v0.1.4 — h1은 '보이는' 것만 취급한다: /shorts 페이지에는 높이 0의 프리렌더
  // ytd-watch-metadata(h1 포함)가 상존해 숨은 노드의 빈·스테일 텍스트를 채택하는 일을 막는다.
  const watchH1 = document.querySelector<HTMLElement>("h1.ytd-watch-metadata");
  const fromWatch = watchH1?.textContent?.trim() ?? "";
  const watchH1Visible = (watchH1?.getBoundingClientRect().height ?? 0) > 0;
  if (fromWatch !== "" && watchH1Visible) return fromWatch.replace(/\s+/g, " ");
  // 쇼츠(v0.1.3) — 피드에 여러 인스턴스가 있을 수 있어 '보이는' 것을 취한다
  const shortsTitles = document.querySelectorAll<HTMLElement>(
    "yt-shorts-video-title-view-model h1",
  );
  for (const el of shortsTitles) {
    const text = el.textContent?.trim() ?? "";
    if (text !== "" && el.getBoundingClientRect().height > 0) return text.replace(/\s+/g, " ");
  }
  // 폴백: 탭 제목 — " - YouTube" 접미사와 "(N) " 알림 카운트 접두를 제거한다.
  // (v0.1.3 오탐 픽스 — 접두가 남으면 검색 페이지 제목이 영상 제목으로 둔갑했다)
  return document.title
    .replace(/\s*-\s*YouTube\s*$/, "")
    .replace(/^\(\d+\)\s*/, "")
    .trim();
}

function readChannelName(): string {
  // v0.1.4 — 시청 메타데이터 블록 안의 채널만 우선 본다: 전역 첫 #channel-name 매치는
  // DOM 순서에 따라 추천 사이드바 첫 항목의 채널로 오매칭되곤 했다(feedback-3 검증 D1).
  // 오매칭되면 keep-watching 채널 면제가 잘못된 키로 저장돌어 다른 채널의 이탈 경고까지 봉쇄된다.
  // 단 /shorts 페이지에는 높이 0·채널명이 빈 ytd-watch-metadata 프리렌더 노드가 상존한다 —
  // '보이는' 메타데이터만 취급하고 숨은 노드는 건너뛴다(쇼츠 경고 fail-open 회귀 방어).
  const metadataBlocks = document.querySelectorAll<HTMLElement>("ytd-watch-metadata");
  for (const metadata of metadataBlocks) {
    if (metadata.getBoundingClientRect().height <= 0) continue; // 숨은 프리렌더 노드 — 무시
    // 메타데이터가 보이는데 채널이 아직 비어 있으면 빈 값(fail-open — 판정 보류)로 둔다.
    const el =
      metadata.querySelector<HTMLElement>("#channel-name") ??
      metadata.querySelector<HTMLElement>("ytd-channel-name");
    return dedupeChannelName(el?.textContent ?? "");
  }
  // 쇼츠(v0.1.3) — 채널 바의 핸들 표시. 피드에 여러 인스턴스가 있을 수 있어 '보이는' 것을 취한다.
  const shortsBars = document.querySelectorAll<HTMLElement>(
    "yt-reel-channel-bar-view-model .ytReelChannelBarViewModelChannelName",
  );
  for (const bar of shortsBars) {
    if (bar.getBoundingClientRect().height > 0) return dedupeChannelName(bar.textContent ?? "");
  }
  // 폴백: 메타데이터 블록 자체가 없는 레거시 레이아웃에서만 전역 검색
  if (metadataBlocks.length > 0) return "";
  const el =
    document.querySelector<HTMLElement>("#channel-name") ??
    document.querySelector<HTMLElement>("ytd-channel-name");
  // F-7 — DOM 수집 단계에서 채널명 반복("코딩애플 코딩애플")을 정리한다
  return dedupeChannelName(el?.textContent ?? "");
}

function readVideoTags(): string[] {
  const tags = new Set<string>();
  // keywords 메타 (FR-003: 일반 영상 상단 태그)
  const keywords = document.querySelector<HTMLMetaElement>('meta[name="keywords"]')?.content ?? "";
  for (const keyword of keywords.split(",")) {
    const tag = keyword.trim();
    if (tag !== "") tags.add(tag);
  }
  // 설명란 해시태그
  const description =
    document.querySelector<HTMLElement>("#description-inline-expander")?.textContent ?? "";
  for (const match of description.matchAll(/#[^\s#,·]+/g)) {
    tags.add(match[0].slice(1));
  }
  return [...tags].slice(0, 20);
}

/**
 * 재생목록(큐 패널) 제목 (FR-011) — 재생목록 시청 컨텍스트.
 * 셀렉터는 유튜브 리디자인에 깨질 수 있다 — 실패 시 빈 문자열(fail-open, 미첨부).
 */
function readPlaylistTitle(): string {
  const el =
    document.querySelector<HTMLElement>("ytd-playlist-panel-renderer #playlist-title") ??
    document.querySelector<HTMLElement>("h1#playlist-title") ??
    document.querySelector<HTMLElement>("ytd-playlist-header-renderer h1") ??
    // 유튜브 신표기 큐 패널 후보 (매칭 실패는 fail-open — 판정에 영향 없음)
    document.querySelector<HTMLElement>("yt-playlist-panel-view-model #playlist-title") ??
    document.querySelector<HTMLElement>("ytd-playlist-panel-renderer h1");
  if (el === null) return "";
  // title 속성이 풀 네임을 갖는 경우가 많다 — 없으면 텍스트 내용으로
  const text = (el.getAttribute("title") ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
  return text;
}

/**
 * 영상 신호 수집 (v0.1.3 — 스테일 제목 방어 강화).
 * - h1/쇼츠 제목이 비어 있으면 null(재시도) — SPA 전환 중 이전 페이지 탭 제목이
 *   document.title 폴백으로 채택되던 오탐 레이스("검색 직후 (N) 딥러닝" → 제목 5/5 일치)를 끊는다.
 * - 제목이 직전 영상과 동일하면 스테일 가능성으로 재시도 — 재시도 소진 후 수용(동일 제목 영상 존재).
 * - allowTitleFallback: 재시도 소진 후에만 document.title 폴백을 허용(셀렉터 붕괴 대비 F-5 경로).
 */
function collectVideoSignal(videoId: string, allowTitleFallback: boolean): VideoSignal | null {
  const watchH1 = document.querySelector<HTMLElement>("h1.ytd-watch-metadata");
  const shortsTitle = [...document.querySelectorAll<HTMLElement>("yt-shorts-video-title-view-model h1")]
    .find((el) => el.textContent?.trim() !== "" && el.getBoundingClientRect().height > 0);
  const hasPrimaryTitle =
    ((watchH1?.textContent?.trim() ?? "") !== "" &&
      (watchH1?.getBoundingClientRect().height ?? 0) > 0) ||
    shortsTitle !== undefined;
  // v0.1.4 — 채널도 함께 기다린다: 제목만 먼저 렌더된 시점에 수집하면 채널이 비어 있어
  // 가중 점수가 깎이거나(오탐) F-5 보류로 흘린다. 재시도 소진 후에는 빈 채널도 수용한다.
  const hasChannel = readChannelName() !== "";
  if ((!hasPrimaryTitle || !hasChannel) && !allowTitleFallback) return null; // 전환 중 — 다음 폴링에서 재시도

  const title = readVideoTitle();
  if (title === "") return null;
  if (title === lastEmittedTitle && !allowTitleFallback) return null; // 스테일 의심 — 재시도

  const playlist = readPlaylistTitle();
  return {
    videoId,
    title,
    channel: readChannelName(),
    tags: readVideoTags(),
    // 빈 값은 미첨부 — 계약상 선택 필드(fail-open)
    ...(playlist !== "" ? { playlist } : {}),
  };
}

/** 마지막으로 발송한 영상 신호의 제목 — 스테일 제목 판별용 */
let lastEmittedTitle = "";

/**
 * 재생 중인 video 요소 (v0.1.3 — 쇼츠 지원).
 * 쇼츠 페이지에서 #movie_player video는 스테일(0×0 일시정지)이고 실제 재생은
 * #shorts-player 안에 있으므로, 후보 중 '재생 중 + 보이는' 것을 고른다.
 */
function activeVideoElement(): HTMLVideoElement | null {
  const candidates = [
    document.querySelector<HTMLVideoElement>("#shorts-player video"),
    document.querySelector<HTMLVideoElement>("#movie_player video"),
    document.querySelector<HTMLVideoElement>("video.html5-main-video"),
    document.querySelector<HTMLVideoElement>("video"),
  ].filter((v): v is HTMLVideoElement => v !== null);
  for (const video of candidates) {
    const rect = video.getBoundingClientRect();
    if (!video.paused && !video.ended && rect.width > 1 && rect.height > 1) return video;
  }
  return candidates[0] ?? null;
}

// ---------- 부트 ----------

const base = createRealDataSource();

/** [목적으로 돌아가기] 등 응답 시 콘텐츠 측 부수 효과(내비게이션)를 얹는다 */
const dataSource: TtokbaroDataSource & RealDataSourceExtras = {
  ...base,
  respondWarning(level: WarningLevel, response: WarningResponse) {
    base.respondWarning(level, response); // warning-response(+change-goal이면 goal-set) 전송
    if (response === "return-to-goal") scheduleReturnToGoal();
  },
};

const store: TtokbaroStore = createTtokbaroStore(dataSource);

function scheduleReturnToGoal(): void {
  // warning-response 전송이 먼저 flush 되도록 잠깐 뒤에 이동한다
  window.setTimeout(() => {
    const goalText = store.getState().snapshot.state.goal?.text ?? "";
    if (goalText !== "") {
      window.location.assign(`/results?search_query=${encodeURIComponent(goalText)}`);
      return;
    }
    if (lastSearchUrl !== null) {
      window.location.assign(lastSearchUrl); // 이전 검색 결과 페이지 복귀
      return;
    }
    window.history.back();
  }, RETURN_NAVIGATE_DELAY_MS);
}

// ---------- 엔진 상태 ----------

let currentVideoId: string | null = null;
let signalRetryCount = 0;
/** 현재 영상 판정 결과 — watch-tick의 band로 쓰인다 */
let currentAssessment: DriftAssessment | null = null;
/** 이탈 에피소드 중 여부 — on-goal 판정 시 drift-ended(returned)를 보내기 위한 미러 */
let inDrift = false;
let recommendChain = 0;
let lastUserClickAt = 0;
let lastSearchAt: number | null = null;
let lastSearchQuery: string | null = null;
let lastSearchUrl: string | null = null;
/** search-detected를 마지막으로 보낸 시각 — 같은 검색어 재설정 간격 판정용 (U-1) */
let lastSearchSentAt = 0;

// ---------- 검색/영상 변화 감지 ----------

/**
 * 검색 감지 — /results?search_query= 파싱.
 * @param viaNavigation 유튜브 SPA 내비게이션(yt-navigate-finish) 경유 여부.
 * 같은 검색어 재검색(U-1)은 내비게이션일 때만 다시 보낸다 — 1초 폴링이
 * 같은 페이지에 앉아 있는 동안 LLM 정제를 반복 호출하는 것을 막는다.
 */
function detectSearch(viaNavigation = false): void {
  const query = parseSearchQuery(window.location.href);
  if (query === null) return;
  const nowMs = Date.now();
  if (query === lastSearchQuery) {
    // U-1 — 같은 검색어 재검색: 세션에 목적이 없거나(세션 종료·수동 종료 직후)
    // 마지막 검색에서 SAME_QUERY_REDETECT_MS가 지났으면 목적을 다시 설정한다
    if (!viaNavigation) return;
    const goal = store.getState().snapshot.state.goal;
    const elapsedOk = lastSearchSentAt !== 0 && nowMs - lastSearchSentAt >= SAME_QUERY_REDETECT_MS;
    if (goal !== null && !elapsedOk) return;
  }
  lastSearchQuery = query;
  lastSearchUrl = window.location.href;
  lastSearchAt = nowMs;
  lastSearchSentAt = nowMs;
  recommendChain = 0; // 새 검색 → 추천 체인 리셋
  dataSource.sendContentMessage({ type: "search-detected", query });
}

function detectVideoChange(): void {
  const videoId = parseVideoId(window.location.href);
  if (videoId === null) {
    currentVideoId = null;
    return;
  }
  if (videoId === currentVideoId) return;
  // v0.1.4 — 광고 중에는 신호를 수집하지 않는다(광고 종료 후 다음 폴링에서 재수집).
  // 재시도 카운트도 태우지 않는다 — 광고 길이만큼 대기한다.
  if (isAdPlaying()) return;
  // v0.1.3 — 타이틀 폴백은 재시도 소진 후에만 허용한다(스테일 제목 오판 방어).
  // SIGNAL_RETRY_MAX(10초) 안에 h1이 렌더되지 않으면 document.title로 판정을 이어간다.
  const signal = collectVideoSignal(videoId, signalRetryCount >= SIGNAL_RETRY_MAX);
  if (signal === null) {
    // DOM 렌더링 지연 — 다음 폴링에서 재시도 (한도 초과 시 이 내비게이션은 포기)
    signalRetryCount += 1;
    if (signalRetryCount > SIGNAL_RETRY_MAX) {
      currentVideoId = videoId;
      signalRetryCount = 0;
    }
    return;
  }
  signalRetryCount = 0;
  const wasOnWatch = currentVideoId !== null; // 이전 영상이 있었다 = 연속 시청 중 전환
  currentVideoId = videoId;
  lastEmittedTitle = signal.title;
  emitVideoChanged(signal, wasOnWatch);
}

function emitVideoChanged(signal: VideoSignal, wasOnWatch: boolean): void {
  const nowMs = Date.now();
  const action: VideoActionSignals = {
    recommendChain,
    autoplay: wasOnWatch && nowMs - lastUserClickAt > AUTOPLAY_WINDOW_MS,
    freshSearch: lastSearchAt !== null && nowMs - lastSearchAt < FRESH_SEARCH_WINDOW_MS,
  };
  dataSource.setVideoContext({ title: signal.title, channel: signal.channel });
  currentAssessment = null; // 새 영상 — 다음 판정 결과(drift-assessment-result)까지 band 미적용
  dataSource.sendContentMessage({ type: "video-changed", signal, action });
}

// ---------- 1초 루프: watch-tick + 플레이어 rect ----------

function tickWatch(): void {
  updatePlayerRect();
  // v0.1.5(A6) — 시청 집계는 신호 수집 성공과 무관하다: URL에서 영상 id를 직접 읽고,
  // 파싱 실패 시에만 수집값으로 폴백한다. 쇼츠처럼 제목 수집이 늦어도 재생 시작과 함께
  // 시청 시간이 쌓인다(band는 판정 도착 전까지 null — background pending/settle로 소급 귀속).
  const videoId = resolveWatchTickVideoId(window.location.href, currentVideoId);
  if (videoId === null) return;
  if (document.visibilityState !== "visible") return; // 백그라운드 탭은 시청으로 세지 않는다
  if (isAdPlaying()) return; // v0.1.4 — 광고 시청은 목적 시청도 이탈도 아니다 — 집계 보류
  const video = activeVideoElement();
  if (video === null || video.paused || video.ended) return;
  // URL 기준 id가 아직 신호 수집 전이면 기존 판정은 이전 영상 것 — band를 대기(null)로 둔다
  const band = videoId === currentVideoId ? (currentAssessment?.band ?? null) : null;
  dataSource.sendContentMessage({ type: "watch-tick", videoId, band, ms: 1000 });
}

function updatePlayerRect(): void {
  // v0.1.3 — 쇼츠에서는 #movie_player가 스테일(0×0)이므로 보이는 플레이어를 고른다
  const candidates = [document.getElementById("shorts-player"), document.getElementById("movie_player")];
  const player = candidates.find((el) => {
    if (el === null) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }) ?? null;
  const state = store.getState();
  if (player === null) {
    if (state.playerRect !== null) state.setPlayerRect(null);
    return;
  }
  const r = player.getBoundingClientRect();
  const rect: PlayerRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  const prev = state.playerRect;
  if (
    prev === null ||
    prev.left !== rect.left ||
    prev.top !== rect.top ||
    prev.right !== rect.right ||
    prev.bottom !== rect.bottom
  ) {
    state.setPlayerRect(rect);
  }
}

// ---------- 판정 결과 미러: drift-started / drift-ended (FR-004 경고 트리거) ----------

base.onBackgroundMessage((msg) => {
  if (msg.type !== "drift-assessment-result") return;
  currentAssessment = msg.assessment;
  if (msg.assessment.band === "drift") {
    inDrift = true;
    // background의 onDriftStarted가 DriftEvent 기록 + show-warning 브로드캐스트를 담당한다
    dataSource.sendContentMessage({ type: "drift-started", assessment: msg.assessment });
  } else if (msg.assessment.band === "on-goal" && inDrift) {
    inDrift = false;
    dataSource.sendContentMessage({ type: "drift-ended", outcome: "returned" });
  }
});

// ---------- L3 게이트: 영상 일시정지 + pause-toggle ----------

let gateActive = false;

store.subscribe((state) => {
  const level = state.warning?.payload.level ?? 0;
  if (level === 3 && !gateActive) {
    gateActive = true;
    try {
      activeVideoElement()?.pause();
    } catch {
      // 일시정지 실패(FR-004 예외) — 게이트는 유지
    }
    // 게이트가 떠 있는 동안 새 경고 발화를 멈춘다
    dataSource.sendContentMessage({ type: "pause-toggle", paused: true });
  } else if (level !== 3 && gateActive) {
    gateActive = false;
    dataSource.sendContentMessage({ type: "pause-toggle", paused: false });
    // U-5 — [그래도 볼래요] 통과(사용자 클릭 경로) 직후 재생을 재개한다.
    // play() 실패(자동재생 정책 등)는 사용자가 직접 재생하면 되므로 조용히 무시한다.
    try {
      void activeVideoElement()?.play().catch(() => {});
    } catch {
      // 재개 실패 — 게이트 해제 자체는 유지
    }
  }
});

// ---------- 목적 변경 → 현재 영상 재판정 (v0.1.5, feedback-4 후속) ----------

/**
 * 화면의 현재 영상을 지금 목적으로 다시 판정한다 — video-changed를 재발송해 background가
 * 새 목적 기준 판정을 내리게 하고, 대기 중이던 시청 틱은 새 band로 소급 귀속된다.
 * 목적 설정은 사용자 명시 경로이므로 스테일 제목 방어(재시도)를 우회해 즉시 수집한다.
 */
function reassessCurrentVideo(): void {
  if (currentVideoId === null) return; // 화면에 영상이 없으면 재판정 대상도 없다
  try {
    const signal = collectVideoSignal(currentVideoId, true);
    if (signal === null) return; // fail-open — 수집 실패 시 재판정 보류
    emitVideoChanged(signal, false); // 내비게이션이 아니므로 autoplay 신호는 없다
  } catch {
    // 재판정은 부가 기능 — 실패해도 시청 흐름을 해치지 않는다(fail-open)
  }
}

/** 마지막으로 본 목적 문구 — snapshot.state.goal.text 변경 감지용 (null = 목적 없음) */
let lastSeenGoalText = store.getState().snapshot.state.goal?.text ?? null;

store.subscribe((state) => {
  const goalText = state.snapshot.state.goal?.text ?? null;
  if (goalText === lastSeenGoalText) return;
  lastSeenGoalText = goalText;
  if (goalText !== null) reassessCurrentVideo();
});

// ---------- 행동 신호: 클릭 체인 ----------

document.addEventListener(
  "click",
  (event) => {
    lastUserClickAt = Date.now();
    const target = event.target;
    const fromRecommend =
      target instanceof Element && target.closest(RECOMMEND_SELECTOR) !== null;
    recommendChain = fromRecommend ? recommendChain + 1 : 0;
  },
  true, // YouTube 내부 핸들러가 먼저 막아도 잡히도록 capture
);

// ---------- 부트: Shadow DOM 오버레이 마운트 ----------

function boot(): void {
  const host = document.createElement("div");
  host.id = "ttokbaro-host"; // body 직계 — 조상에 transform/filter가 있으면 fixed가 깨진다
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  mountOverlays(shadow, store);

  // YouTube SPA 내비게이션 이벤트 + 1초 URL 폴링 폴백
  document.addEventListener("yt-navigate-finish", () => {
    detectSearch(true); // 재내비게이션 = 재검색·복귀 가능성 — 같은 검색어 재설정 검사 (U-1)
    detectVideoChange();
  });
  window.setInterval(() => {
    detectSearch();
    detectVideoChange();
    tickWatch();
  }, 1000);

  // FR-005: 탭 닫힘/문서 unload — 포트 없이 sendMessage 폴백 경로로 세션 종료
  window.addEventListener("pagehide", () => {
    try {
      chrome.runtime.sendMessage(
        { type: "session-end", by: "tab-close" },
        () => void chrome.runtime.lastError,
      );
    } catch {
      // 확장 컨텍스트가 이미 해제됨 — 무시
    }
  });
}

if (document.body !== null) {
  boot();
} else {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
}
