/**
 * RealDataSource 단위 테스트 (node 환경 — chrome·window 스텁 사용).
 * F-3: background state-changed 브로드캐스트가 최상위 snapshot.pausedUntil을
 * 함께 갱신해 selectPaused(팝업·위젯 일시정지 표시)가 즉시 반영되는지 검증한다.
 * F-8: testGeminiKey가 pingGemini의 사유 구분 메시지를 그대로 노출하는지 검증한다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRealDataSource } from "./realDataSource";
import { DEFAULT_SETTINGS, STORAGE_KEYS } from "../core/types";
import type { RuntimeState } from "../core/types";

const idleState = (pausedUntil = 0): RuntimeState => ({
  phase: "idle",
  goal: null,
  sessionId: null,
  stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
  lastBand: null,
  pausedUntil,
});

/** window 의존(setTimeout/clearTimeout)과 chrome API를 스텁한다 */
function stubEnv(localData: Record<string, unknown> = {}) {
  vi.stubGlobal("window", { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
  const portMessageListeners: Array<(msg: unknown) => void> = [];
  const port = {
    onMessage: { addListener: (cb: (msg: unknown) => void) => portMessageListeners.push(cb) },
    postMessage: vi.fn(),
    onDisconnect: { addListener: vi.fn() },
  };
  const storageData = new Map<string, unknown>(Object.entries(localData));
  const chromeStub = {
    runtime: {
      connect: vi.fn(() => port),
      sendMessage: vi.fn((_msg: unknown, cb?: (r: unknown) => void) => cb?.(null)),
    },
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const wanted = typeof keys === "string" ? [keys] : keys;
          const out: Record<string, unknown> = {};
          for (const key of wanted) {
            if (storageData.has(key)) out[key] = storageData.get(key);
          }
          return out;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(items)) storageData.set(key, value);
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const wanted = typeof keys === "string" ? [keys] : keys;
          for (const key of wanted) storageData.delete(key);
        }),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  };
  vi.stubGlobal("chrome", chromeStub);
  return {
    pushPortMessage: (msg: unknown) => portMessageListeners.forEach((l) => l(msg)),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RealDataSource — state-changed pausedUntil 커밋 (F-3)", () => {
  it("background state-changed가 snapshot.pausedUntil을 함께 갱신해 일시정지가 즉시 보인다", async () => {
    const env = stubEnv({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
    const ds = createRealDataSource();
    await vi.waitFor(() => {
      expect(ds.getSnapshot().settings).toEqual(DEFAULT_SETTINGS); // initialLoad 완료
    });
    expect(ds.getSnapshot().pausedUntil).toBe(0); // 초기엔 일시정지 아님

    // 팝업 [10분 일시정지] → background pauseUntil() → state-changed 브로드캐스트
    const pausedUntil = Date.now() + 10 * 60 * 1000;
    env.pushPortMessage({ type: "state-changed", state: idleState(pausedUntil) });
    expect(ds.getSnapshot().pausedUntil).toBe(pausedUntil); // 최상위 필드 즉시 갱신 (F-3)
    expect(ds.getSnapshot().state.pausedUntil).toBe(pausedUntil);

    // [재개] → pausedUntil 0 브로드캐스트도 동일하게 반영
    env.pushPortMessage({ type: "state-changed", state: idleState(0) });
    expect(ds.getSnapshot().pausedUntil).toBe(0);
  });

  it("state.pausedUntil이 스냅샷과 같으면 pausedUntil은 재커밋하지 않는다", async () => {
    const env = stubEnv({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
    const ds = createRealDataSource();
    await vi.waitFor(() => {
      expect(ds.getSnapshot().settings).toEqual(DEFAULT_SETTINGS);
    });
    env.pushPortMessage({ type: "state-changed", state: idleState(0) });
    expect(ds.getSnapshot().pausedUntil).toBe(0);
  });
});

describe("RealDataSource — testLlmConnection (F-8·FR-008 background 경유 ping)", () => {
  /** llm-ping을 처리하는 chrome.runtime.sendMessage 스텁 — 배경 경유 검증 */
  function stubEnvWithPing(
    handler: (msg: { type: "llm-ping"; provider: string; apiKey: string; model?: string }) => unknown,
  ) {
    const env = stubEnv();
    const chromeStub = (globalThis as unknown as { chrome: unknown }).chrome as {
      runtime: { sendMessage: (msg: unknown, cb?: (r: unknown) => void) => void };
    };
    const original = chromeStub.runtime.sendMessage;
    chromeStub.runtime.sendMessage = (msg: unknown, cb?: (r: unknown) => void) => {
      const typed = msg as { type?: unknown };
      if (typed !== null && typeof typed === "object" && typed.type === "llm-ping") {
        const response = handler(msg as never);
        cb?.(response);
        return;
      }
      return original(msg, cb);
    };
    return env;
  }

  it("빈 키 → 발급 안내 문구 유지", async () => {
    stubEnv();
    const ds = createRealDataSource();
    const result = await ds.testLlmConnection("gemini", "   ");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("비어 있어요");
  });

  it("모델 404 → 키가 아닌 모델 문제 안내가 background 응답 그대로 노출된다", async () => {
    stubEnvWithPing(() => ({
      ok: false,
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      reason: "model",
      message: "연결 실패 (HTTP 404) — 모델(gemini-3.5-flash-lite)을 Gemini에서 사용할 수 없어요.",
    }));
    const ds = createRealDataSource();
    const result = await ds.testLlmConnection("gemini", "test-key");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("모델");
  });

  it("연결 성공 → 사용 모델명이 메시지에 표기된다", async () => {
    stubEnvWithPing(() => ({
      ok: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      reason: "none",
      message: "연결 성공 — Gemini gemini-3.5-flash-lite",
    }));
    const ds = createRealDataSource();
    const result = await ds.testLlmConnection("gemini", "test-key");
    expect(result.ok).toBe(true);
    expect(result.message).toContain("gemini-3.5-flash-lite");
  });
});

describe("RealDataSource — showOnboardingAgain (reshow-onboarding, v0.1.5)", () => {
  /** 스텁된 chrome.storage.local에서 값 읽기 */
  async function readStored(key: string): Promise<unknown> {
    const chromeStub = (globalThis as unknown as {
      chrome: { storage: { local: { get: (k: string) => Promise<Record<string, unknown>> } } };
    }).chrome;
    const out = await chromeStub.storage.local.get(key);
    return out[key];
  }

  /** reshow-onboarding을 처리하는 sendMessage 스텁 — 보낸 메시지와 응답을 검증한다 */
  function stubReshow(response: unknown, sendMessageImpl?: () => never) {
    stubEnv({ [STORAGE_KEYS.onboarded]: true });
    const sent: unknown[] = [];
    const chromeStub = (globalThis as unknown as { chrome: unknown }).chrome as {
      runtime: { sendMessage: (msg: unknown, cb?: (r: unknown) => void) => void };
    };
    chromeStub.runtime.sendMessage = (msg: unknown, cb?: (r: unknown) => void) => {
      if (sendMessageImpl !== undefined) {
        sendMessageImpl();
        return;
      }
      sent.push(msg);
      cb?.(response);
    };
    return { sent };
  }

  it("background에 reshow-onboarding을 보내고 응답 { ok, openedTab }을 그대로 돌려준다", async () => {
    const { sent } = stubReshow({ ok: true, openedTab: true });
    const ds = createRealDataSource();
    const result = await ds.showOnboardingAgain();
    expect(sent).toContainEqual({ type: "reshow-onboarding" });
    expect(result).toEqual({ ok: true, openedTab: true });
    // 성공 경로에서는 폴백(플래그 제거)이 일어나지 않는다
    await vi.waitFor(async () => {
      expect(await readStored(STORAGE_KEYS.onboarded)).toBe(true);
    });
  });

  it("기존 탭 경유 응답(openedTab: false)도 그대로 매핑한다", async () => {
    stubReshow({ ok: true, openedTab: false });
    const ds = createRealDataSource();
    const result = await ds.showOnboardingAgain();
    expect(result).toEqual({ ok: true, openedTab: false });
  });

  it("sendMessage이 예외를 던지면 폴백으로 onboarded 플래그를 지우고 { ok: true, openedTab: false }를 돌려준다", async () => {
    stubReshow(null, () => {
      throw new Error("확장 컨텍스트 무효");
    });
    const ds = createRealDataSource();
    const result = await ds.showOnboardingAgain();
    expect(result).toEqual({ ok: true, openedTab: false });
    await vi.waitFor(async () => {
      expect(await readStored(STORAGE_KEYS.onboarded)).toBeUndefined();
    });
  });

  it("응답 모양이 계약과 다르면(null) 폴백으로 플래그를 지운다", async () => {
    stubReshow(null);
    const ds = createRealDataSource();
    const result = await ds.showOnboardingAgain();
    expect(result).toEqual({ ok: true, openedTab: false });
    await vi.waitFor(async () => {
      expect(await readStored(STORAGE_KEYS.onboarded)).toBeUndefined();
    });
  });
});
