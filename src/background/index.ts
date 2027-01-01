/**
 * 똑바로 — background service worker 진입점.
 *
 * - 콘텐츠 스크립트와의 long-lived Port('ttokbaro-content') 연결 관리(Map)와 브로드캐스트
 * - 포트 메시지(ContentMessage)를 SessionManager로 라우팅
 * - PageMessage(popup/options): get-state / session-end / pause-10min / settings-update /
 *   reset-stats(로그 초기화) / export-csv(CSV 문자열 응답)
 */
import { sessionsToCsv } from "../core/csv";
import { createChromeStorage, TtokbaroStore } from "../core/storage";
import { pingLlm, resolveModel } from "../core/llm";
import type { BackgroundMessage, PageMessage } from "../core/types";
import { STORAGE_KEYS } from "../core/types";
import { asContentMessage, CONTENT_PORT_NAME, SessionManager } from "./session";

/** popup '10분 일시정지' 지속 시간 */
const PAUSE_10MIN_MS = 10 * 60 * 1000;

const store = new TtokbaroStore(createChromeStorage());

/** 연결된 콘텐츠 포트 집합 (단일 세션 모델 — 여러 탭이 같은 상태를 공유) */
const ports = new Set<chrome.runtime.Port>();

function broadcast(msg: BackgroundMessage): void {
  for (const port of [...ports]) {
    try {
      port.postMessage(msg);
    } catch {
      ports.delete(port);
    }
  }
}

const manager = new SessionManager(store, broadcast);

// 서비스 워커가 깨어날 때마다 설정 로드 + 미종료 세션 복구
void manager.init();

// popup [재개] 등 페이지가 pausedUntil을 직접 고치면 캐시·상태에 반영한다
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE_KEYS.pausedUntil]) {
    void manager.refreshPausedUntil();
  }
});

chrome.runtime.onInstalled.addListener(() => {
  // 설정 초기화: 저장값이 없으면 DEFAULT_SETTINGS 기록
  void store.loadSettings();
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== CONTENT_PORT_NAME) return;
  ports.add(port);
  port.onMessage.addListener((raw: unknown) => {
    const msg = asContentMessage(raw);
    if (msg === null) return;
    void manager
      .handleMessage(msg, (m) => {
        try {
          port.postMessage(m);
        } catch {
          ports.delete(port);
        }
      })
      .catch(() => {
        // 개별 메시지 처리 실패는 연결을 유지한다 (fail-open)
      });
  });
  port.onDisconnect.addListener(() => {
    ports.delete(port);
  });
});

/** PageMessage 가드 (content 폴백 메시지와 겹치는 get-state/session-end는 page 우선) */
function asPageMessage(raw: unknown): PageMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  if (
    type !== "get-state" &&
    type !== "session-end" &&
    type !== "pause-10min" &&
    type !== "settings-update" &&
    type !== "reset-stats" &&
    type !== "export-csv" &&
    type !== "llm-ping" &&
    type !== "open-options"
  ) {
    return null;
  }
  return raw as PageMessage;
}

async function handlePageMessage(msg: PageMessage): Promise<unknown> {
  switch (msg.type) {
    case "get-state":
      return { type: "state-changed", state: manager.getState() };
    case "session-end":
      await manager.endSession("user");
      return { type: "state-changed", state: manager.getState() };
    case "pause-10min":
      await manager.pauseUntil(Date.now() + PAUSE_10MIN_MS);
      return { type: "state-changed", state: manager.getState() };
    case "settings-update": {
      const settings = await manager.applySettings(msg.settings);
      return { type: "settings-changed", settings };
    }
    case "reset-stats": {
      await store.clearLogs();
      await manager.resetStats();
      return { type: "state-changed", state: manager.getState() };
    }
    case "open-options": {
      // v0.1.3 — 콘텐츠 스크립트는 chrome.tabs가 없고 웹페이지의 window.open(chrome-extension://)
      // 은 Chrome에 차단된다. background가 탭을 만들어 연다 (세션 종료 배너 [리포트 보기] 등).
      const url = chrome.runtime.getURL(`src/options/index.html#${msg.hash}`);
      await chrome.tabs.create({ url, active: true });
      return { ok: true };
    }
    case "llm-ping": {
      // FR-008 — 콘텐츠 스크립트(온보딩)의 CORS 제약 때문에 background에서 대신 호출한다.
      // 서비스 워커는 host_permissions로 네 프로바이더에 직접 fetch할 수 있다.
      const model =
        typeof msg.model === "string" && msg.model.trim() !== ""
          ? msg.model.trim()
          : resolveModel(msg.provider, "");
      return pingLlm({ provider: msg.provider, model, apiKey: msg.apiKey.trim() });
    }
    case "export-csv": {
      const [sessions, driftEvents] = await Promise.all([
        store.getSessionLogs(),
        store.getDriftEvents(),
      ]);
      return { type: "export-csv", csv: sessionsToCsv(sessions, driftEvents) };
    }
  }
}

chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  const page = asPageMessage(raw);
  const content = page === null ? asContentMessage(raw) : null;
  if (page === null && content === null) return undefined;

  const respond = (payload: unknown): void => {
    try {
      sendResponse(payload);
    } catch {
      // 수신 측 종료 — 무시
    }
  };

  if (page !== null) {
    handlePageMessage(page)
      .then(respond)
      .catch(() => respond({ ok: false }));
  } else if (content !== null) {
    // 콘텐츠 폴백 경로 — 예: pagehide 시 포트 없이 sendMessage({ type: "session-end", by: "tab-close" })
    void manager.handleMessage(content, respond).catch(() => {});
  }
  return true; // 비동기 sendResponse
});
