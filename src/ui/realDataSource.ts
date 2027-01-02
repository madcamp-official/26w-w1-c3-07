/**
 * RealDataSource — chrome.runtime 포트 + chrome.storage 기반 TtokbaroDataSource 실구현.
 * popup / options / 콘텐츠 오버레이(content/index.ts)가 모두 이 구현 하나를 쓴다.
 *
 * 데이터 흐름:
 * - 스냅샷 push  ① long-lived port('ttokbaro-content', CONTENT_PORT_NAME) 브로드캐스트
 *   (state-changed / settings-changed / show-warning) ② chrome.storage.onChanged
 *   (sessions / drift-events / paused-until / daily-bands / onboarded)
 * - 액션        PageMessage 또는 ContentMessage(goal-set 등) → chrome.runtime.sendMessage
 * - UiEvent     show-warning(포트 브로드캐스트) / session-ended(스토리지 diff — 최근에
 *   endedAt가 설정된 세션) / request-onboarding(onboarded 플래그 미설정·해제)
 *
 * 초기 스냅샷은 비어 있다(idle) — chrome API가 비동기라 initialLoad() 완료 후 채워진다.
 */
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  type BackgroundMessage,
  type ContentMessage,
  type DriftAssessment,
  type LlmProvider,
  type RuntimeState,
  type SessionLog,
  type SettingsPatch,
  type Strictness,
  type WarningLevel,
  type WarningPayload,
  type WarningResponse,
} from "../core/types";
import { TtokbaroStore, createChromeStorage } from "../core/storage";
import { CONTENT_PORT_NAME } from "../background/session";
import { downloadCsv } from "./format";
import {
  strictnessToLevels,
  type ConnectionTestResult,
  type DataSourceSnapshot,
  type ReshowOnboardingResult,
  type TtokbaroDataSource,
  type UiEvent,
} from "./store";

/** 세션 종료 직후로 간주하는 창 — 이 안에 endedAt가 설정된 로그만 S5-A 배너를 띄운다 */
const SESSION_ENDED_EVENT_WINDOW_MS = 10 * 1000;

/** port 재연결 대기 (service worker 재기동 대응) */
const PORT_RECONNECT_MS = 1000;

const EMPTY_STATE: RuntimeState = {
  phase: "idle",
  goal: null,
  sessionId: null,
  stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
  lastBand: null,
  pausedUntil: 0,
};

const BACKGROUND_MESSAGE_TYPES = [
  "state-changed",
  "settings-changed",
  "show-warning",
  "drift-assessment-result",
  "goal-normalized",
] as const;

/** unknown → BackgroundMessage 가드 (type 필드만 검증 — 세부 필드는 계약 신뢰) */
function asBackgroundMessage(raw: unknown): BackgroundMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  if (typeof type !== "string") return null;
  if (!(BACKGROUND_MESSAGE_TYPES as readonly string[]).includes(type)) return null;
  return raw as BackgroundMessage;
}

/** chrome.runtime.sendMessage 콜백 래퍼 — lastError까지 확인해 예외를 정리한다 */
function sendRuntimeMessage(msg: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(msg, (response) => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else resolve(response);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** 실구현이 추가로 노출하는 API — content script 엔진(video-changed 등)이 쓴다 */
export interface RealDataSourceExtras {
  /** ContentMessage 전송 (연결된 포트 우선, 없으면 sendMessage 폴백) */
  sendContentMessage(msg: ContentMessage): void;
  /** BackgroundMessage(drift-assessment-result 등) 구독 → unsubscribe */
  onBackgroundMessage(handler: (msg: BackgroundMessage) => void): () => void;
  /** 현재 영상 문맥 — show-warning UiEvent의 video 필드·change-goal 목적 텍스트로 쓰인다 */
  setVideoContext(video: { title: string; channel: string } | null): void;
  /** 구독·타이머·포트 정리 (테스트/HMR용) */
  destroy(): void;
}

export function createRealDataSource(): TtokbaroDataSource & RealDataSourceExtras {
  const storage = new TtokbaroStore(createChromeStorage());

  let snapshot: DataSourceSnapshot = {
    state: EMPTY_STATE,
    settings: DEFAULT_SETTINGS,
    pausedUntil: 0,
    sessions: [],
    driftEvents: [],
    daily: [],
  };
  const snapshotListeners = new Set<(s: DataSourceSnapshot) => void>();
  const uiListeners = new Set<(e: UiEvent) => void>();
  const bgListeners = new Set<(m: BackgroundMessage) => void>();

  /** 마지막 표시 경고 — respondWarning이 assessment를 되돌려 보낼 때 쓴다 */
  let lastWarning: { payload: WarningPayload; video: { title: string; channel: string } | null } | null =
    null;
  /** content script가 알려준 현재 영상 문맥 (popup/options에서는 항상 null) */
  let currentVideo: { title: string; channel: string } | null = null;

  function commit(partial: Partial<DataSourceSnapshot>): void {
    snapshot = { ...snapshot, ...partial };
    const current = snapshot;
    snapshotListeners.forEach((l) => l(current));
  }

  function emitUi(event: UiEvent): void {
    uiListeners.forEach((h) => h(event));
  }

  // ---------- 포트 (background 브로드캐스트 구독) ----------

  let port: chrome.runtime.Port | null = null;
  let portClosed = false;
  let reconnectTimer = 0;

  function scheduleReconnect(): void {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connectPort, PORT_RECONNECT_MS);
  }

  function connectPort(): void {
    if (portClosed) return;
    try {
      port = chrome.runtime.connect({ name: CONTENT_PORT_NAME });
    } catch {
      scheduleReconnect();
      return;
    }
    port.onMessage.addListener((raw: unknown) => {
      const msg = asBackgroundMessage(raw);
      if (msg !== null) handleBackgroundMessage(msg);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      if (!portClosed) scheduleReconnect(); // service worker 재기동 대응
    });
    // 초기 동기화: 브로드캐스트 외에 현재 상태·설정을 요청/응답으로 당겨온다
    try {
      port.postMessage({ type: "get-state" });
      port.postMessage({ type: "get-settings" });
    } catch {
      // 연결 직후 실패 — onDisconnect에서 재연결된다
    }
  }

  function handleBackgroundMessage(msg: BackgroundMessage): void {
    switch (msg.type) {
      case "state-changed": {
        // F-3 — RuntimeState.pausedUntil을 최상위 스냅샷 필드에도 반영한다.
        // selectPaused(store.ts)는 snapshot.pausedUntil을 보므로, 팝업의 [10분 일시정지]
        // 브로드캐스트가 열린 유튜브 탭에 즉시 반영된다.
        const changedPausedUntil = msg.state.pausedUntil !== snapshot.pausedUntil;
        commit({
          state: msg.state,
          ...(changedPausedUntil ? { pausedUntil: msg.state.pausedUntil } : {}),
        });
        if (changedPausedUntil) schedulePauseExpiry(msg.state.pausedUntil);
        return;
      }
      case "settings-changed":
        commit({ settings: msg.settings });
        return;
      case "show-warning": {
        lastWarning = { payload: msg.payload, video: currentVideo };
        emitUi({
          type: "show-warning",
          payload: msg.payload,
          ...(currentVideo !== null ? { video: currentVideo } : {}),
        });
        return;
      }
      case "drift-assessment-result":
      case "goal-normalized":
        // overlay 표시와 무관한 엔진 메시지 — content script 엔진으로 전달
        bgListeners.forEach((h) => h(msg));
        return;
    }
  }

  // ---------- chrome.storage 구독 ----------

  const REFRESH_KEYS = [
    STORAGE_KEYS.settings,
    STORAGE_KEYS.sessions,
    STORAGE_KEYS.driftEvents,
    STORAGE_KEYS.pausedUntil,
    STORAGE_KEYS.dailyBands,
    STORAGE_KEYS.onboarded,
  ] as const;

  function onStorageChanged(
    changes: { [key: string]: chrome.storage.StorageChange },
    area: string,
  ): void {
    if (area !== "local") return;
    const touched = REFRESH_KEYS.filter((key) => key in changes);
    if (touched.length === 0) return;
    // 온보딩 플래그 해제(true→false/삭제) = 설정 "온보딩 다시 보기"
    const onboarded = changes[STORAGE_KEYS.onboarded];
    if (onboarded && Boolean(onboarded.oldValue) === true && !onboarded.newValue) {
      emitUi({ type: "request-onboarding" });
    }
    void refreshFromStorage(touched);
  }

  async function refreshFromStorage(keys: readonly string[]): Promise<void> {
    const patch: Partial<DataSourceSnapshot> = {};
    for (const key of keys) {
      switch (key) {
        case STORAGE_KEYS.settings:
          patch.settings = await storage.loadSettings();
          break;
        case STORAGE_KEYS.sessions:
          handleSessionsUpdate(await storage.getSessionLogs());
          break;
        case STORAGE_KEYS.driftEvents:
          patch.driftEvents = await storage.getDriftEvents();
          break;
        case STORAGE_KEYS.pausedUntil: {
          const pausedUntil = await storage.getPausedUntil();
          patch.pausedUntil = pausedUntil;
          schedulePauseExpiry(pausedUntil);
          break;
        }
        case STORAGE_KEYS.dailyBands:
          patch.daily = await storage.getDailyBands();
          break;
        case STORAGE_KEYS.onboarded:
          break; // request-onboarding 처리은 위에서 끝
      }
    }
    if (Object.keys(patch).length > 0) commit(patch);
  }

  let prevSessions: SessionLog[] | null = null;

  /** 세션 로그 갱신 — 열려 있던 세션의 endedAt가 최근에 설정됐다면 S5-A 배너 이벤트 발화 */
  function handleSessionsUpdate(sessions: SessionLog[]): void {
    const prev = prevSessions;
    prevSessions = sessions;
    if (prev === null) {
      commit({ sessions }); // 초기 로드 — 배너 없음
      return;
    }
    const nowMs = Date.now();
    let lastEnded: SessionLog | null = null;
    for (const log of sessions) {
      const before = prev.find((s) => s.sessionId === log.sessionId);
      if (
        before !== undefined &&
        before.endedAt === null &&
        log.endedAt !== null &&
        nowMs - log.endedAt < SESSION_ENDED_EVENT_WINDOW_MS
      ) {
        lastEnded = log; // 단일 세션 모델 — 마지막 종료 세션만 발화
      }
    }
    commit({ sessions });
    if (lastEnded !== null) emitUi({ type: "session-ended", log: lastEnded });
  }

  let pauseExpiryTimer = 0;

  /** 일시정지 만료 시점에 스냅샷을 다시 push — selectPaused(Date.now 비교) 재평가용 */
  function schedulePauseExpiry(pausedUntil: number): void {
    window.clearTimeout(pauseExpiryTimer);
    if (pausedUntil <= Date.now()) return;
    pauseExpiryTimer = window.setTimeout(() => {
      commit({ pausedUntil: snapshot.pausedUntil });
    }, pausedUntil - Date.now() + 250);
  }

  async function isOnboarded(): Promise<boolean> {
    const raw = (await chrome.storage.local.get(STORAGE_KEYS.onboarded))[STORAGE_KEYS.onboarded];
    return raw === true;
  }

  async function initialLoad(): Promise<void> {
    const [settings, sessions, driftEvents, daily, pausedUntil] = await Promise.all([
      storage.loadSettings(),
      storage.getSessionLogs(),
      storage.getDriftEvents(),
      storage.getDailyBands(),
      storage.getPausedUntil(),
    ]);
    prevSessions = sessions;
    commit({ settings, sessions, driftEvents, daily, pausedUntil });
    schedulePauseExpiry(pausedUntil);
    // FR-007 — 온보딩 미완료면 첫 화면에서 온보딩을 요청한다
    if (!(await isOnboarded())) emitUi({ type: "request-onboarding" });
  }

  chrome.storage.onChanged.addListener(onStorageChanged);
  connectPort();
  void initialLoad();

  // ---------- 콘텐츠 엔진용 브리지 ----------

  function sendContentMessage(msg: ContentMessage): void {
    if (port !== null) {
      try {
        port.postMessage(msg);
        return;
      } catch {
        // 포트 사망 — sendMessage 폴백으로 재시도
      }
    }
    try {
      chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError);
    } catch {
      // 수신 측 종료 — 무시 (pagehide 등)
    }
  }

  return {
    // ---------- RealDataSourceExtras ----------

    sendContentMessage,

    onBackgroundMessage(handler) {
      bgListeners.add(handler);
      return () => bgListeners.delete(handler);
    },

    setVideoContext(video) {
      currentVideo = video;
    },

    destroy() {
      portClosed = true;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(pauseExpiryTimer);
      try {
        port?.disconnect();
      } catch {
        // 이미 끊김 — 무시
      }
      port = null;
      chrome.storage.onChanged.removeListener(onStorageChanged);
      snapshotListeners.clear();
      uiListeners.clear();
      bgListeners.clear();
    },

    // ---------- TtokbaroDataSource ----------

    getSnapshot: () => snapshot,

    subscribe(listener) {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    },

    onUiEvent(handler) {
      uiListeners.add(handler);
      return () => uiListeners.delete(handler);
    },

    setGoal(text, source) {
      void sendRuntimeMessage({ type: "goal-set", text, source }).catch(() => {});
    },

    endSession(by) {
      // v0.1.4 — by를 실어 보낸다: background가 발신자를 구분해 라우팅한다.
      // 콘텐츠 탭(유튜브) 발신이면 ContentMessage(by 유지 — 위젯 [세션 종료]는 user),
      // 확장 페이지(popup/options) 발신이면 PageMessage(항목 user)로 처리된다.
      void sendRuntimeMessage({ type: "session-end", by }).catch(() => {});
    },

    pause10min() {
      void sendRuntimeMessage({ type: "pause-10min" }).catch(() => {});
    },

    resume() {
      // PageMessage에 resume가 없어 스토리지를 직접 되돌린다 — onChanged가
      // background 캐시(refreshPausedUntil)와 모든 페이지 스냅샷에 반영된다.
      void chrome.storage.local.set({ [STORAGE_KEYS.pausedUntil]: 0 }).catch(() => {});
    },

    updateSettings(patch: SettingsPatch) {
      void sendRuntimeMessage({ type: "settings-update", settings: patch }).catch(() => {});
    },

    resetStats() {
      void sendRuntimeMessage({ type: "reset-stats" }).catch(() => {});
    },

    exportCsv() {
      void sendRuntimeMessage({ type: "export-csv" })
        .then((response) => {
          const csv = (response as { csv?: unknown } | null)?.csv;
          if (typeof csv === "string") {
            const stamp = new Date().toISOString().slice(0, 10);
            downloadCsv(`ttokbaro-logs-${stamp}.csv`, csv);
          }
        })
        .catch(() => {});
    },

    async testLlmConnection(provider, key, model): Promise<ConnectionTestResult> {
      const trimmed = key.trim();
      if (trimmed === "") {
        return { ok: false, message: "키가 비어 있어요. 발급 링크에서 만들어 주세요." };
      }
      // FR-008 — background 경유 ping(콘텐츠 스크립트 CORS 회피).
      // background가 사유(모델/키/네트워크)를 구분한 메시지를 돌려준다(F-8 패턴 계승)
      try {
        const response = await sendRuntimeMessage({
          type: "llm-ping",
          provider,
          apiKey: trimmed,
          ...(model !== undefined && model !== "" ? { model } : {}),
        });
        const result = response as { ok?: unknown; message?: unknown } | null;
        if (result !== null && typeof result.ok === "boolean" && typeof result.message === "string") {
          return { ok: result.ok, message: result.message };
        }
        return { ok: false, message: "연결 테스트에 실패했어요 — 잠시 후 다시 시도해 주세요." };
      } catch {
        return { ok: false, message: "연결 테스트에 실패했어요 — 네트워크 상태를 확인해 주세요." };
      }
    },

    async showOnboardingAgain(): Promise<ReshowOnboardingResult> {
      // background가 유튜브 탭을 앞으로 내세우거나(없으면 홈을 새 탭으로 열고) 플래그를 해제한다 (v0.1.5)
      try {
        const response = await sendRuntimeMessage({ type: "reshow-onboarding" });
        const result = response as { ok?: unknown; openedTab?: unknown } | null;
        if (
          result !== null &&
          typeof result.ok === "boolean" &&
          typeof result.openedTab === "boolean"
        ) {
          return { ok: result.ok, openedTab: result.openedTab };
        }
      } catch {
        // background 응답 실패 — 폴백으로 진행
      }
      // 폴백: 플래그 해제 → chrome.storage.onChanged가 request-onboarding UiEvent를 발화한다 (기존 동작)
      try {
        await chrome.storage.local.remove(STORAGE_KEYS.onboarded);
      } catch {
        // chrome API 부재 — 무시
      }
      return { ok: true, openedTab: false };
    },

    completeOnboarding(strictness: Strictness, llm?: { provider: LlmProvider; apiKey: string; model?: string }) {
      void chrome.storage.local.set({ [STORAGE_KEYS.onboarded]: true }).catch(() => {});
      void sendRuntimeMessage({
        type: "settings-update",
        settings: {
          strictness,
          ...strictnessToLevels(strictness),
          ...(llm !== undefined
            ? {
                llmProvider: llm.provider,
                llmModel: llm.model ?? "",
                apiKeys: { [llm.provider]: llm.apiKey.trim() },
              }
            : {}),
        },
      }).catch(() => {});
    },

    respondWarning(level: WarningLevel, response: WarningResponse) {
      // background의 onWarningResponse는 level·response로 로그를 확정한다 —
      // assessment는 계약상 필수라 마지막 경고(또는 fail-open 치환값)를 실어 보낸다.
      const assessment: DriftAssessment =
        lastWarning?.payload.assessment ?? {
          score: 0,
          band: "drift",
          reasons: [],
          videoId: "",
        };
      sendContentMessage({ type: "warning-response", level, response, assessment });
      if (response === "change-goal") {
        // L2 [목적을 '…'로 바꾸기] — 경고의 새 목적 텍스트(이탈 영상 제목)로 goal-set
        const text = lastWarning?.video?.title ?? currentVideo?.title ?? "";
        if (text !== "") sendContentMessage({ type: "goal-set", text, source: "manual" });
      }
      lastWarning = null;
    },
  };
}
