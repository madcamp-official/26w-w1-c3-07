/**
 * background service worker — 세션/상태 관리 진입점.
 * 통합 단계에서 메시지 라우터와 세션 매니저를 연결한다.
 */
import { DEFAULT_SETTINGS, STORAGE_KEYS, type Settings, type RuntimeState } from "../core/types";

const state: RuntimeState = {
  phase: "idle",
  goal: null,
  sessionId: null,
  stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
  lastBand: null,
};

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.settings);
  if (!stored[STORAGE_KEYS.settings]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
  }
});

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  if (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: string }).type === "get-state"
  ) {
    sendResponse(state);
  }
  if (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: string }).type === "get-settings"
  ) {
    void chrome.storage.local.get(STORAGE_KEYS.settings).then((stored) => {
      sendResponse((stored[STORAGE_KEYS.settings] as Settings) ?? DEFAULT_SETTINGS);
    });
    return true; // async sendResponse
  }
  return undefined;
});
