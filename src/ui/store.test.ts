/**
 * createTtokbaroStore 단위 테스트 (node 환경 — chrome 스텁/부재 모두 검증).
 * F-6: 위젯 10분 숨김이 storage에 기록·복원되는지.
 * V-3: 프로덕션 store는 최근 목적 칩 없이 시작하는지.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTtokbaroStore,
  llmFormDefaults,
  llmPlanOf,
  type DataSourceSnapshot,
  type TtokbaroDataSource,
} from "./store";
import { DEFAULT_SETTINGS, STORAGE_KEYS } from "../core/types";

const idleSnapshot = (): DataSourceSnapshot => ({
  state: {
    phase: "idle",
    goal: null,
    sessionId: null,
    stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
    lastBand: null,
    pausedUntil: 0,
  },
  settings: DEFAULT_SETTINGS,
  pausedUntil: 0,
  sessions: [],
  driftEvents: [],
  daily: [],
});

/** 아무 일도 하지 않는 최소 DataSource */
function silentSource(): TtokbaroDataSource {
  return {
    getSnapshot: idleSnapshot,
    subscribe: () => () => {},
    onUiEvent: () => () => {},
    setGoal: () => {},
    endSession: () => {},
    pause10min: () => {},
    resume: () => {},
    updateSettings: () => {},
    resetStats: () => {},
    exportCsv: () => {},
    testLlmConnection: async () => ({ ok: true, message: "" }),
    showOnboardingAgain: async () => ({ ok: true, openedTab: false }),
    completeOnboarding: () => {},
    respondWarning: () => {},
  };
}

/** chrome API 스텁 — 저장소는 실제 Map으로 동작해 set/remove/get을 검증한다 */
function stubChrome(data: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(data));
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const wanted = typeof keys === "string" ? [keys] : keys;
          const out: Record<string, unknown> = {};
          for (const key of wanted) if (store.has(key)) out[key] = store.get(key);
          return out;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(items)) store.set(key, value);
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const wanted = typeof keys === "string" ? [keys] : keys;
          for (const key of wanted) store.delete(key);
        }),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createTtokbaroStore — 위젯 10분 숨김 저장 (F-6)", () => {
  it("hideWidget10min이 storage에 해제 시각을 기록하고 상태에 반영한다", () => {
    const storage = stubChrome();
    const store = createTtokbaroStore(silentSource());
    store.getState().hideWidget10min();
    const until = store.getState().widgetHiddenUntil;
    expect(until).toBeGreaterThan(Date.now());
    expect(storage.get(STORAGE_KEYS.widgetHiddenUntil)).toBe(until);
  });

  it("showWidget이 storage 기록을 지운다", () => {
    const storage = stubChrome({ [STORAGE_KEYS.widgetHiddenUntil]: Date.now() + 1000 });
    const store = createTtokbaroStore(silentSource());
    store.getState().showWidget();
    expect(store.getState().widgetHiddenUntil).toBe(0);
    expect(storage.has(STORAGE_KEYS.widgetHiddenUntil)).toBe(false);
  });

  it("생성 시 저장된 숨김 해제 시각을 복원해 새로고침 후에도 유지한다", async () => {
    stubChrome({ [STORAGE_KEYS.widgetHiddenUntil]: Date.now() + 10 * 60 * 1000 });
    const store = createTtokbaroStore(silentSource());
    await vi.waitFor(() => {
      expect(store.getState().widgetHiddenUntil).toBeGreaterThan(Date.now()); // 복원됨
    });
  });

  it("만료된 숨김 기록은 복원하지 않고 청소한다", async () => {
    const storage = stubChrome({ [STORAGE_KEYS.widgetHiddenUntil]: Date.now() - 1000 });
    const store = createTtokbaroStore(silentSource());
    await vi.waitFor(() => {
      expect(storage.has(STORAGE_KEYS.widgetHiddenUntil)).toBe(false);
    });
    expect(store.getState().widgetHiddenUntil).toBe(0);
  });

  it("chrome API가 없는 환경에서도 숨김 동작은 메모리 상태만 바꾸고 실패하지 않는다", () => {
    const store = createTtokbaroStore(silentSource());
    expect(() => store.getState().hideWidget10min()).not.toThrow();
    expect(store.getState().widgetHiddenUntil).toBeGreaterThan(Date.now());
    expect(() => store.getState().showWidget()).not.toThrow();
    expect(store.getState().widgetHiddenUntil).toBe(0);
  });
});

describe("createTtokbaroStore — 온보딩 스텝4 LLM 연결 (FR-009)", () => {
  it("스텝은 5까지 진행할 수 있다", () => {
    stubChrome();
    const store = createTtokbaroStore(silentSource());
    store.getState().startOnboarding();
    expect(store.getState().onboardingStep).toBe(1);
    store.getState().setOnboardingStep(2);
    store.getState().setOnboardingStep(3);
    store.getState().setOnboardingStep(4);
    store.getState().setOnboardingStep(5);
    expect(store.getState().onboardingStep).toBe(5);
  });

  it("finishOnboarding(llm) — 엄격도와 함께 프로바이더·모델·키를 저장한다", () => {
    stubChrome();
    const calls: Array<{ strictness: string; llm: unknown }> = [];
    const source = {
      ...silentSource(),
      completeOnboarding: (strictness: "basic" | "normal" | "strict", llm?: unknown) => {
        calls.push({ strictness, llm });
      },
    };
    const store = createTtokbaroStore(source);
    store.getState().startOnboarding();
    store.getState().setOnboardingStrictness("normal");
    store.getState().setOnboardingStep(4);
    store.getState().finishOnboarding({
      provider: "openrouter",
      apiKey: " or ",
      model: "openrouter/free",
    });
    expect(store.getState().onboardingStep).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].strictness).toBe("normal");
    expect(calls[0].llm).toEqual({ provider: "openrouter", apiKey: " or ", model: "openrouter/free" });
  });

  it("finishOnboarding(키 없음) — llm 없이 엄격도만 저장한다", () => {
    stubChrome();
    const calls: Array<{ strictness: string; llm: unknown }> = [];
    const source = {
      ...silentSource(),
      completeOnboarding: (strictness: "basic" | "normal" | "strict", llm?: unknown) => {
        calls.push({ strictness, llm });
      },
    };
    const store = createTtokbaroStore(source);
    store.getState().startOnboarding();
    store.getState().setOnboardingStep(4);
    store.getState().finishOnboarding();
    expect(calls).toHaveLength(1);
    expect(calls[0].llm).toBeUndefined();
  });
});

describe("llmPlanOf·llmFormDefaults — 온보딩 스텝4 요금제 기본값", () => {
  it("무료 프로바이더 저장 시 free 플랜이고 저장값을 그대로 쓴다", () => {
    expect(llmPlanOf("gemini")).toBe("free");
    expect(llmPlanOf("openrouter")).toBe("free");
    expect(
      llmFormDefaults("free", { provider: "openrouter", model: "", key: "or-key" }),
    ).toEqual({ provider: "openrouter", model: "openrouter/free", key: "or-key" });
  });

  it("유료 프로바이더 저장 시 paid 플랜이고 저장값을 그대로 쓴다", () => {
    expect(llmPlanOf("openai")).toBe("paid");
    expect(llmPlanOf("anthropic")).toBe("paid");
    expect(
      llmFormDefaults("paid", { provider: "anthropic", model: "claude-sonnet-5-6", key: "sk-key" }),
    ).toEqual({ provider: "anthropic", model: "claude-sonnet-5-6", key: "sk-key" });
  });

  it("저장 프로바이더가 플랜과 다르면 그 플랜 첫 프로바이더 기본 모델로 시작한다", () => {
    // 유료(openai) 저장 → 무료 플랜 폼은 Gemini 기본값, 키는 비움
    expect(
      llmFormDefaults("free", { provider: "openai", model: "gpt-6-luna", key: "sk-key" }),
    ).toEqual({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "" });
    // 무료(gemini) 저장 → 유료 플랜 폼은 OpenAI 기본값, 키는 비움
    expect(
      llmFormDefaults("paid", { provider: "gemini", model: "gemini-3.5-flash-lite", key: "g-key" }),
    ).toEqual({ provider: "openai", model: "gpt-6-luna", key: "" });
  });
});

describe("createTtokbaroStore — 최근 목적 칩 (V-3)", () => {
  it("프로덕션(옵션 없음)은 샘플 없이 빈 배열로 시작한다", () => {
    stubChrome();
    const store = createTtokbaroStore(silentSource());
    expect(store.getState().recentGoals).toEqual([]);
  });

  it("options.recentGoals을 넘기면 데모용 샘플로 시작한다(DEV 전용 경로)", () => {
    stubChrome();
    const store = createTtokbaroStore(silentSource(), { recentGoals: ["리액트 hooks 정리"] });
    expect(store.getState().recentGoals).toEqual(["리액트 hooks 정리"]);
  });

  it("수동 목적 저장 시 칩이 실제 사용 이력으로 채워진다", () => {
    stubChrome();
    const store = createTtokbaroStore(silentSource());
    store.getState().setGoal("내가 쓴 목적", "manual");
    expect(store.getState().recentGoals).toEqual(["내가 쓴 목적"]);
  });
});
