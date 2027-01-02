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
import { asPageMessage, routeRuntimeMessage } from "./routing";
import { pickOnboardingTargetTab } from "./onboarding";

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

let contentPortSeq = 0;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== CONTENT_PORT_NAME) return;
  ports.add(port);
  // v0.1.5 — 포트별 고유 키: L3 게이트의 pause-toggle을 보낸 콘텐츠를 추적해, 게이트 중
  // 새로고침·탭 닫힘으로 포트가 끊기면 남은 일시정지를 자동 해제한다(판정·경고 무음 정지 방지).
  const pauseKey = `${port.sender?.tab?.id ?? "?"}:${port.sender?.documentId ?? "?"}:${(contentPortSeq += 1)}`;
  port.onMessage.addListener((raw: unknown) => {
    const msg = asContentMessage(raw);
    if (msg === null) return;
    void manager
      .handleMessage(
        msg,
        (m) => {
          try {
            port.postMessage(m);
          } catch {
            ports.delete(port);
          }
        },
        pauseKey,
      )
      .catch(() => {
        // 개별 메시지 처리 실패는 연결을 유지한다 (fail-open)
      });
  });
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    // 게이트 중 새로고침 등으로 해제 신호 없이 끊긴 콘텐츠의 일시정지를 회수한다(내부에서 상태 방송)
    manager.releaseContentPause(pauseKey);
  });
});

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
    case "reshow-onboarding": {
      // v0.1.5 (feedback-4) — 설정 [온보딩 다시 보기]: 유튜브 탭을 앞으로 내세운 뒤(없으면 홈을 열고)
      // 온보딩 플래그를 해제한다. 플래그 해제는 chrome.storage.onChanged로 열린 유튜브 탭의
      // 콘텐츠 스크립트에 전달돼 온보딩이 뜬다. 기존엔 옵션 페이지가 플래그만 지워
      // 옵션 페이지 쪽에 아무 피드백이 없었다(작동은 함).
      // 대상 탭은 살아 있는 콘텐츠 포트의 sender.tab에서 고른다 — tabs.query({url})은 사이트 접근
      // 권한이 런타임에 제한되면 빈 결과를 돌려줘 유튜브 탭이 있어도 매번 새 탭을 열었다(E2E V7).
      let openedTab = false;
      const target = pickOnboardingTargetTab([...ports].map((port) => port.sender?.tab));
      try {
        if (target !== null) {
          await chrome.tabs.update(target.id, { active: true });
          await chrome.windows.update(target.windowId, { focused: true });
        } else {
          await chrome.tabs.create({ url: "https://www.youtube.com/", active: true });
          openedTab = true;
        }
      } catch {
        // 대상 탭이 이미 닫혔 등 실패 — 홈 탭으로 폴백
        await chrome.tabs.create({ url: "https://www.youtube.com/", active: true });
        openedTab = true;
      }
      await chrome.storage.local.remove(STORAGE_KEYS.onboarded);
      return { ok: true, openedTab };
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

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  // v0.1.4 — 발신자·타입으로 라우팅 판정(세부 규칙은 routing.ts). 겹치는 타입의
  // session-end는 확장 페이지면 PageMessage(user), 유튜브 탭이면 ContentMessage(by 보존)로 간다.
  const route = routeRuntimeMessage(raw, typeof sender.url === "string" ? sender.url : undefined);
  const page = route === "page" ? asPageMessage(raw) : null;
  const content = page === null && route === "content" ? asContentMessage(raw) : null;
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
