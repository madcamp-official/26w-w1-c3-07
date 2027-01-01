import { describe, expect, it } from "vitest";
import { InMemoryStorage, TtokbaroStore } from "./storage";
import { DEFAULT_SETTINGS, LOG_RETENTION_MS, STORAGE_KEYS } from "./types";
import type { DriftEvent, SessionLog } from "./types";

const NOW = Date.now();

const makeLog = (over: Partial<SessionLog> = {}): SessionLog => ({
  sessionId: "s1",
  goal: "리액트",
  goalSource: "auto-search-raw",
  startedAt: NOW,
  endedAt: null,
  watchMs: 0,
  onGoalMs: 0,
  driftCount: 0,
  returnedCount: 0,
  maxDriftMs: 0,
  ...over,
});

const makeEvent = (over: Partial<DriftEvent> = {}): DriftEvent => ({
  sessionId: "s1",
  at: NOW,
  videoId: "v1",
  videoTitle: "고양이 컴파일",
  channel: "냥TV",
  score: 12,
  warningLevel: 1,
  outcome: "open",
  ...over,
});

describe("InMemoryStorage", () => {
  it("set/get/remove 동작 + 누락 키 제외", async () => {
    const storage = new InMemoryStorage();
    await storage.set({ a: 1 });
    expect(await storage.get(["a", "b"])).toEqual({ a: 1 });
    await storage.remove(["a"]);
    expect(await storage.get(["a"])).toEqual({});
  });

  it("생성자 초기값 병합 + 값 복제(참조 공유 없음)", async () => {
    const shared = { nested: 1 };
    const storage = new InMemoryStorage({ k: shared });
    shared.nested = 999;
    const got = await storage.get(["k"]);
    expect((got.k as { nested: number }).nested).toBe(1);
  });
});

describe("TtokbaroStore — settings", () => {
  it("기본값 병합: 저장값 우선, 누락 필드는 기본값", async () => {
    const store = new TtokbaroStore(
      new InMemoryStorage({
        [STORAGE_KEYS.settings]: { strictness: "strict", widget: { size: "small" } },
      }),
    );
    const loaded = await store.loadSettings();
    expect(loaded.strictness).toBe("strict");
    expect(loaded.widget.size).toBe("small");
    expect(loaded.widget.corner).toBe(DEFAULT_SETTINGS.widget.corner);
    expect(loaded.warningCooldownMs).toBe(DEFAULT_SETTINGS.warningCooldownMs);
  });

  it("설정이 없으면 DEFAULT_SETTINGS를 저장한다", async () => {
    const storage = new InMemoryStorage();
    const store = new TtokbaroStore(storage);
    expect(await store.loadSettings()).toEqual(DEFAULT_SETTINGS);
    const persisted = (await storage.get([STORAGE_KEYS.settings]))[STORAGE_KEYS.settings];
    expect(persisted).toEqual(DEFAULT_SETTINGS);
  });

  it("부분 업데이트: 위젯 중첩 필드를 지우지 않는다", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.updateSettings({ strictness: "strict", widget: { size: "small" } });
    const updated = await store.updateSettings({ widget: { autoCollapse: false } });
    expect(updated.widget.autoCollapse).toBe(false);
    expect(updated.widget.size).toBe("small");
    expect(updated.strictness).toBe("strict");
    expect(updated.l1Enabled).toBe(DEFAULT_SETTINGS.l1Enabled);
  });

  it("v0.1.1 레거시 geminiApiKey → apiKeys.gemini 마이그레이션 (FR-008)", async () => {
    const store = new TtokbaroStore(
      new InMemoryStorage({
        [STORAGE_KEYS.settings]: {
          strictness: "normal",
          geminiApiKey: "AIza-legacy",
          llmNormalize: false,
        },
      }),
    );
    const loaded = await store.loadSettings();
    expect(loaded.apiKeys.gemini).toBe("AIza-legacy");
    expect(loaded.llmProvider).toBe("gemini");
    expect(loaded.llmNormalize).toBe(false);
    expect((loaded as unknown as Record<string, unknown>).geminiApiKey).toBeUndefined();
  });

  it("apiKeys 부분 업데이트: 다른 프로바이더 키를 지우지 않는다 (FR-008)", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.updateSettings({ apiKeys: { openai: "sk-test" } });
    const updated = await store.updateSettings({ llmProvider: "openai", apiKeys: { openrouter: "or" } });
    expect(updated.apiKeys.openai).toBe("sk-test");
    expect(updated.apiKeys.openrouter).toBe("or");
    expect(updated.llmProvider).toBe("openai");
  });

  it("저장된 apiKeys.gemini가 명시적으로 비면 레거시 키로 덮지 않는다", async () => {
    const store = new TtokbaroStore(
      new InMemoryStorage({
        [STORAGE_KEYS.settings]: { geminiApiKey: "AIza-legacy", apiKeys: { gemini: "" } },
      }),
    );
    expect((await store.loadSettings()).apiKeys.gemini).toBe("");
  });
});

describe("TtokbaroStore — goal", () => {
  it("goal get/set + null", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    expect(await store.getGoal()).toBeNull();
    const goal = { text: "리액트", source: "manual", createdAt: NOW } as const;
    await store.setGoal(goal);
    expect(await store.getGoal()).toEqual(goal);
    await store.setGoal(null);
    expect(await store.getGoal()).toBeNull();
  });
});

describe("TtokbaroStore — sessions", () => {
  it("append + LOG_RETENTION_MS(90일) 프루닝", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    const stale = NOW - LOG_RETENTION_MS - 1000;
    await store.appendSessionLog(
      makeLog({ sessionId: "old", startedAt: stale, endedAt: stale }),
    );
    await store.appendSessionLog(makeLog({ sessionId: "new" }));
    const logs = await store.getSessionLogs();
    expect(logs.map((log) => log.sessionId)).toEqual(["new"]);
  });

  it("endedAt이 null인 오래된 세션도 startedAt 기준으로 프루닝", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.appendSessionLog(
      makeLog({ sessionId: "stale-open", startedAt: NOW - LOG_RETENTION_MS - 1 }),
    );
    expect(await store.getSessionLogs()).toEqual([]);
  });

  it("updateSessionLog: 같은 sessionId 교체, 없으면 추가", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.appendSessionLog(makeLog({ sessionId: "a" }));
    const endedAt = NOW - 1000; // 프루닝 대상이 되지 않는 최근 시각
    await store.updateSessionLog(makeLog({ sessionId: "a", endedAt, watchMs: 456 }));
    const afterUpdate = await store.getSessionLogs();
    expect(afterUpdate).toHaveLength(1);
    expect(afterUpdate[0].endedAt).toBe(endedAt);
    expect(afterUpdate[0].watchMs).toBe(456);
    await store.updateSessionLog(makeLog({ sessionId: "b" }));
    expect(await store.getSessionLogs()).toHaveLength(2);
  });
});

describe("TtokbaroStore — drift events", () => {
  it("append + 프루닝 + updateDriftEvent 부분 갱신", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.appendDriftEvent(makeEvent({ at: NOW - LOG_RETENTION_MS - 1 }));
    await store.appendDriftEvent(makeEvent({ at: NOW, outcome: "open" }));

    const updated = await store.updateDriftEvent("s1", NOW, {
      outcome: "returned",
      warningLevel: 2,
    });
    expect(updated).toBe(true);

    const events = await store.getDriftEvents();
    expect(events).toHaveLength(1);
    expect(events[0].outcome).toBe("returned");
    expect(events[0].warningLevel).toBe(2);

    expect(await store.updateDriftEvent("missing", NOW, { outcome: "returned" })).toBe(false);
  });
});

describe("TtokbaroStore — clearLogs / pausedUntil", () => {
  it("clearLogs는 로그만 지우고 설정·목적은 유지", async () => {
    const storage = new InMemoryStorage();
    const store = new TtokbaroStore(storage);
    await store.appendSessionLog(makeLog());
    await store.appendDriftEvent(makeEvent());
    await store.setGoal({ text: "리액트", source: "manual", createdAt: NOW });
    await store.clearLogs();
    expect(await store.getSessionLogs()).toEqual([]);
    expect(await store.getDriftEvents()).toEqual([]);
    expect((await store.getGoal())?.text).toBe("리액트");
    expect((await storage.get([STORAGE_KEYS.settings]))[STORAGE_KEYS.settings]).toBeUndefined();
  });

  it("pausedUntil get/set, 기본 0", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    expect(await store.getPausedUntil()).toBe(0);
    await store.setPausedUntil(1234);
    expect(await store.getPausedUntil()).toBe(1234);
  });
});
