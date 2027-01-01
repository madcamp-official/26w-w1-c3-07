import { describe, expect, it } from "vitest";
import { InMemoryStorage, TtokbaroStore } from "../core/storage";
import { SESSION_INACTIVITY_MS, STORAGE_KEYS, RELEVANCE_THRESHOLDS } from "../core/types";
import type { BackgroundMessage, DriftAssessment } from "../core/types";
import { isSignalReliable, SessionManager } from "./session";

/** 실제 시계 기준(프루닝이 Date.now를 쓰므로) 근처의 가짜 시각 */
const T0 = Date.now();

interface Harness {
  manager: SessionManager;
  store: TtokbaroStore;
  sent: BackgroundMessage[];
  replies: BackgroundMessage[];
  reply: (msg: BackgroundMessage) => void;
  advance: (ms: number) => void;
}

function makeHarness(settings?: Record<string, unknown>): Harness {
  let t = T0;
  let seq = 0;
  const store = new TtokbaroStore(
    new InMemoryStorage(settings === undefined ? {} : { [STORAGE_KEYS.settings]: settings }),
  );
  const sent: BackgroundMessage[] = [];
  const manager = new SessionManager(
    store,
    (msg) => sent.push(msg),
    {
      now: () => t,
      normalizeQuery: async () => ({ text: "리액트 튜토리얼", source: "auto-search-llm" }),
      newId: () => `sid-${(seq += 1)}`,
    },
  );
  const replies: BackgroundMessage[] = [];
  return {
    manager,
    store,
    sent,
    replies,
    reply: (msg) => replies.push(msg),
    advance: (ms) => {
      t += ms;
    },
  };
}

const catVideo = { videoId: "cat1", title: "고양이 컴파일", channel: "냥TV", tags: [] };

const searchAndDetectDrift = async (h: Harness): Promise<DriftAssessment> => {
  await h.manager.init();
  await h.manager.handleMessage({ type: "search-detected", query: "react tutorial" }, h.reply);
  await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
  const reply = h.replies[0] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
  expect(reply.assessment.band).toBe("drift");
  return reply.assessment;
};

const showWarnings = (sent: BackgroundMessage[]) =>
  sent
    .filter((msg): msg is Extract<BackgroundMessage, { type: "show-warning" }> => msg.type === "show-warning")
    .map((msg) => msg.payload);

describe("SessionManager — search-detected (FR-002)", () => {
  it("목적 자동 설정 → goal-normalized·state-changed 브로드캐스트 + 스토리지 저장", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage(
      { type: "search-detected", query: "  react tutorial 어떻게 찾지? " },
      h.reply,
    );
    expect(h.sent.filter((msg) => msg.type === "goal-normalized")).toHaveLength(1);
    const state = h.manager.getState();
    expect(state.phase).toBe("active");
    expect(state.goal).toEqual({ text: "리액트 튜토리얼", source: "auto-search-llm", createdAt: T0 });
    expect(await h.store.getGoal()).toEqual(state.goal);
    expect(h.sent.some((msg) => msg.type === "state-changed")).toBe(true);
  });

  it("autoGoalFromSearch=false면 세션은 시작되지만 목적은 설정하지 않는다", async () => {
    const h = makeHarness({ autoGoalFromSearch: false });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    expect(h.sent.filter((msg) => msg.type === "goal-normalized")).toHaveLength(0);
    expect(h.manager.getState().phase).toBe("no-goal");
    expect(await h.store.getGoal()).toBeNull();
  });

  it("빈 검색어는 무시한다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "   " }, h.reply);
    expect(h.sent.filter((msg) => msg.type === "goal-normalized")).toHaveLength(0);
    expect(h.manager.getState().goal).toBeNull();
  });
});

describe("SessionManager — video-changed (FR-003)", () => {
  it("drift 판정을 drift-assessment-result로 응답한다", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    expect(assessment.videoId).toBe("cat1");
    expect(assessment.score).toBeLessThan(RELEVANCE_THRESHOLDS.borderline);
    expect(h.manager.getState().lastBand).toBe("drift");
  });

  it("목적이 없으면 판정하지 않는다(응답 없음)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0);
  });

  it("허용 채널 → 즉시 on-goal(100)", async () => {
    const h = makeHarness({ allowedChannels: ["노마드코더"] });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "v", title: "고양이", channel: "노마드코더", tags: [] } },
      h.reply,
    );
    const reply = h.replies[0] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(reply.assessment.score).toBe(100);
    expect(reply.assessment.band).toBe("on-goal");
  });
});

describe("SessionManager — 경고 (FR-004)", () => {
  it("basic + 첫 이탈 → L1 show-warning + DriftEvent 기록", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);

    const warnings = showWarnings(h.sent);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].level).toBe(1);
    expect(warnings[0].goal).toBe("리액트 튜토리얼");
    expect(warnings[0].assessment.band).toBe("drift");
    expect(warnings[0].overrideDelaySec).toBe(10);

    const events = await h.store.getDriftEvents();
    expect(events).toHaveLength(1);
    expect(events[0].warningLevel).toBe(1);
    expect(events[0].outcome).toBe("open");
    expect(events[0].videoTitle).toBe("고양이 컴파일");
    expect(events[0].channel).toBe("냥TV");
    expect(h.manager.getState().stats.driftCount).toBe(1);
  });

  it("L1 빈도 제한: 냉각 구간 내 재이탈은 무경고, 냉각 후 재경고", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);

    h.advance(1000);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    expect(showWarnings(h.sent)).toHaveLength(1); // 냉각 중 → 무경고

    const events = await h.store.getDriftEvents();
    expect(events).toHaveLength(2);
    expect(events[1].warningLevel).toBeNull();

    h.advance(10 * 60 * 1000 + 1000); // warningCooldownMs 경과
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat3" } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    expect(showWarnings(h.sent)).toHaveLength(2);
  });

  it("normal 모드: 첫 이탈 L1 → 반복 이탈 L2", async () => {
    const h = makeHarness({ strictness: "normal" });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    h.advance(1000);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    expect(showWarnings(h.sent).map((warning) => warning.level)).toEqual([1, 2]);
  });

  it("strict 모드: 첫 이탈 L2 → 반복 이탈 L3", async () => {
    const h = makeHarness({ strictness: "strict" });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    h.advance(1000);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    expect(showWarnings(h.sent).map((warning) => warning.level)).toEqual([2, 3]);
  });

  it("band가 drift가 아닌 drift-started는 무시한다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage(
      {
        type: "drift-started",
        assessment: { score: 70, band: "on-goal", reasons: [], videoId: "x" },
      },
      h.reply,
    );
    expect(showWarnings(h.sent)).toHaveLength(0);
    expect(h.manager.getState().stats.driftCount).toBe(0);
  });
});

describe("SessionManager — 경고 응답/이탈 종료 (FR-004)", () => {
  it("keep-watching → 해당 채널 30분 면제(만료 후 재판정)", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "keep-watching", assessment },
      h.reply,
    );

    const events = await h.store.getDriftEvents();
    expect(events[0].outcome).toBe("kept-watching");

    // 면제 중: 같은 채널은 즉시 on-goal(100)
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    const exemptReply = h.replies[1] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(exemptReply.assessment.band).toBe("on-goal");
    expect(exemptReply.assessment.score).toBe(100);
    expect(exemptReply.assessment.reasons[0]).toContain("면제");

    // 31분 경과(중간 활동 유지) → 면제 만료, 다시 drift 판정
    h.advance(15 * 60 * 1000);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "cat2", band: "on-goal", ms: 1000 },
      h.reply,
    );
    h.advance(16 * 60 * 1000); // 총 31분: 면제(30분) 만료, 무활동(30분) 미만
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat3" } },
      h.reply,
    );
    const again = h.replies[2] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(again.assessment.band).toBe("drift");
  });

  it("drift-ended(returned) → returnedCount 증가 + 이벤트 outcome 갱신 + 최장 이탈 기록", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    h.advance(5000);
    await h.manager.handleMessage({ type: "drift-ended", outcome: "returned" }, h.reply);

    expect(h.manager.getState().stats.returnedCount).toBe(1);
    const events = await h.store.getDriftEvents();
    expect(events[0].outcome).toBe("returned");
    const logs = await h.store.getSessionLogs();
    expect(logs[0].maxDriftMs).toBe(5000);
    expect(logs[0].driftCount).toBe(1);
  });

  it("warning-response(return-to-goal) 후 drift-ended 중복 수신 → 복귀 1회만 집계", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "return-to-goal", assessment },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-ended", outcome: "returned" }, h.reply);
    expect(h.manager.getState().stats.returnedCount).toBe(1);
    const events = await h.store.getDriftEvents();
    expect(events[0].outcome).toBe("returned");
    expect(events[0].warningLevel).toBe(1);
  });
});

describe("SessionManager — 시청 누적/세션 종료 (FR-005)", () => {
  it("watch-tick 누적 + session-end → SessionLog 기록 + 목적 초기화", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "v", band: "on-goal", ms: 60000 },
      h.reply,
    );
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "v", band: "on-goal", ms: 60000 },
      h.reply,
    );
    h.advance(30000);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "v", band: null, ms: 30000 },
      h.reply,
    );
    expect(h.manager.getState().stats).toEqual({
      watchMs: 150000,
      onGoalMs: 120000,
      driftCount: 0,
      returnedCount: 0,
    });

    await h.manager.handleMessage({ type: "session-end", by: "user" }, h.reply);
    const logs = await h.store.getSessionLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].goal).toBe("리액트 튜토리얼");
    expect(logs[0].goalSource).toBe("auto-search-llm");
    expect(logs[0].startedAt).toBe(T0);
    expect(logs[0].endedAt).toBe(T0 + 30000);
    expect(logs[0].watchMs).toBe(150000);
    expect(logs[0].onGoalMs).toBe(120000);

    const state = h.manager.getState();
    expect(state.phase).toBe("idle");
    expect(state.sessionId).toBeNull();
    // v0.1.3 — 종료 시 목적을 삭제하지 않고 종료+1시간 TTL 스탬프로 보존한다 (FR-002).
    // phase는 idle(위젯 숨김)이고 state.goal은 스탬프 사본 — TTL 안 재방문 시 복원된다.
    expect(state.goal?.text).toBe("리액트 튜토리얼");
    expect(state.goal?.expiresAt).toBeDefined();
    const persisted = await h.store.getGoal();
    expect(persisted).toEqual(state.goal);
    expect(persisted?.expiresAt).toBeGreaterThan(Date.now());
  });

  it("30분 무활동 → 다음 활동 시점에 이전 세션 역산 종료 + 신규 세션 시작", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);

    h.advance(SESSION_INACTIVITY_MS + 60000);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, h.reply);

    const logs = await h.store.getSessionLogs();
    expect(logs).toHaveLength(2);
    expect(logs[0].sessionId).toBe("sid-1");
    expect(logs[0].startedAt).toBe(T0);
    expect(logs[0].endedAt).toBe(T0); // 마지막 활동 시점으로 역산
    expect(logs[1].sessionId).toBe("sid-2");
    expect(logs[1].startedAt).toBe(T0 + SESSION_INACTIVITY_MS + 60000);
    expect(logs[1].endedAt).toBeNull();
    expect(h.manager.getState().sessionId).toBe("sid-2");
  });

  it("init: 끊긴 최근 세션은 인수, 오래된 세션은 무활동 상한으로 종료", async () => {
    const store = new TtokbaroStore(new InMemoryStorage());
    await store.appendSessionLog({
      sessionId: "stale",
      goal: "",
      goalSource: "none",
      startedAt: T0 - SESSION_INACTIVITY_MS - 60000,
      endedAt: null,
      watchMs: 0,
      onGoalMs: 0,
      driftCount: 0,
      returnedCount: 0,
      maxDriftMs: 0,
    });
    await store.appendSessionLog({
      sessionId: "fresh",
      goal: "",
      goalSource: "none",
      startedAt: T0 - 1000,
      endedAt: null,
      watchMs: 5000,
      onGoalMs: 5000,
      driftCount: 0,
      returnedCount: 0,
      maxDriftMs: 0,
    });

    let t = T0;
    const manager = new SessionManager(store, () => {}, {
      now: () => t,
      newId: () => "new-session",
    });
    await manager.init();

    expect(manager.getState().sessionId).toBe("fresh");
    expect(manager.getState().stats.watchMs).toBe(5000);
    const logs = await store.getSessionLogs();
    const stale = logs.find((log) => log.sessionId === "stale");
    expect(stale?.endedAt).toBe(T0 - SESSION_INACTIVITY_MS - 60000 + SESSION_INACTIVITY_MS);
  });
});

describe("SessionManager — 기타 메시지", () => {
  it("get-state / get-settings 응답", async () => {
    const h = makeHarness({ strictness: "strict" });
    await h.manager.init();
    await h.manager.handleMessage({ type: "get-state" }, h.reply);
    await h.manager.handleMessage({ type: "get-settings" }, h.reply);
    expect(h.replies[0].type).toBe("state-changed");
    const settingsReply = h.replies[1] as Extract<BackgroundMessage, { type: "settings-changed" }>;
    expect(settingsReply.settings.strictness).toBe("strict");
  });

  it("goal-set → 목적 저장(수동, state-changed만 브로드캐스트)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage(
      { type: "goal-set", text: "  재테크 공부  ", source: "manual" },
      h.reply,
    );
    expect(h.sent.filter((msg) => msg.type === "goal-normalized")).toHaveLength(0);
    const state = h.manager.getState();
    expect(state.goal).toEqual({ text: "재테크 공부", source: "manual", createdAt: T0 });
    expect(await h.store.getGoal()).toEqual(state.goal);
  });

  it("pause-toggle 이후 video-changed는 판정하지 않는다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "pause-toggle", paused: true }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0);
  });

  it("pause-10min으로 저장된 pausedUntil이 지나면 다시 판정한다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.store.setPausedUntil(T0 + 1000);
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0);

    h.advance(2000);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    expect(h.replies).toHaveLength(1);
  });
});

// ---------- F-5 — 신호 수집 실패 세션의 이탈 로그 오염 방지 ----------

describe("SessionManager — isSignalReliable (F-5)", () => {
  it("폴백 제목(\"(616) YouTube\")·빈 채널·신호 없음은 신뢰할 수 없다", () => {
    expect(isSignalReliable(null)).toBe(false);
    expect(isSignalReliable({ videoId: "v", title: "(616) YouTube", channel: "냥TV", tags: [] })).toBe(false);
    expect(isSignalReliable({ videoId: "v", title: "고양이", channel: "", tags: [] })).toBe(false);
    expect(isSignalReliable({ videoId: "v", title: "", channel: "냥TV", tags: [] })).toBe(false);
    expect(isSignalReliable(catVideo)).toBe(true);
  });

  it("신호 수집 실패 상태의 drift-started는 로그·경고 없이 보류한다(fail-open)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    // SPA 전환 직후 신호 수집 실패 — 탭 제목 폴백만 남은 상태
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "v", title: "(616) YouTube", channel: "", tags: [] } },
      h.reply,
    );
    const before = (await h.store.getDriftEvents()).length;
    await h.manager.handleMessage(
      {
        type: "drift-started",
        assessment: { score: 5, band: "drift", reasons: [], videoId: "v" },
      },
      h.reply,
    );
    expect(await h.store.getDriftEvents()).toHaveLength(before); // 로그 미기록
    expect(showWarnings(h.sent)).toHaveLength(0); // 경고 없음
    const state = h.manager.getState();
    expect(state.stats.driftCount).toBe(0); // 이탈 확정하지 않음
  });
});

// ---------- F-4 — 설정 변경 직후 첫 판정에 이전 엄격도가 적용되는 경주 ----------

describe("SessionManager — 초기화 전 메시지 처리 (F-4)", () => {
  it("init이 완료되기 전 초기 메시지도 저장된 최신 설정으로 응답한다", async () => {
    const store = new TtokbaroStore(
      new InMemoryStorage({
        [STORAGE_KEYS.settings]: { strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: true },
      }),
    );
    const manager = new SessionManager(store, () => {}, { now: () => T0, newId: () => "sid-f4" });
    const initPromise = manager.init(); // SW 기동 직후 — 완료를 기다리지 않는다
    const replies: BackgroundMessage[] = [];
    await manager.handleMessage({ type: "get-settings" }, (m) => replies.push(m));
    const reply = replies[0] as Extract<BackgroundMessage, { type: "settings-changed" }>;
    expect(reply.settings.strictness).toBe("strict"); // 기본값(basic)이 아닌 저장값
    await initPromise;
  });

  it("init 완료를 기다린 첫 drift-started는 저장된 엄격도로 경고 단계를 정한다", async () => {
    const store = new TtokbaroStore(
      new InMemoryStorage({
        [STORAGE_KEYS.settings]: { strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: true },
      }),
    );
    const sent: BackgroundMessage[] = [];
    const manager = new SessionManager(store, (m) => sent.push(m), {
      now: () => T0,
      normalizeQuery: async () => ({ text: "리액트 튜토리얼", source: "auto-search-llm" }),
      newId: () => "sid-f4b",
    });
    void manager.init(); // 미완료 상태에서 메시지 유입
    const reply = (): void => {};
    await manager.handleMessage({ type: "search-detected", query: "react" }, reply);
    await manager.handleMessage({ type: "video-changed", signal: catVideo }, reply);
    await manager.handleMessage(
      { type: "drift-started", assessment: { score: 5, band: "drift", reasons: [], videoId: "cat1" } },
      reply,
    );
    const warnings = showWarnings(sent);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].level).toBe(2); // strict 첫 이탈 = L2 (basic이면 L1)
  });
});
