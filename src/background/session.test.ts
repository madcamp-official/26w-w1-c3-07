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
    // v0.1.4 — 경고 레벨은 설정의 L1/L2/L3 사용 체크박스도 반영한다(프리셋 선택 시 동기화됨)
    const h = makeHarness({ strictness: "normal", l1Enabled: true, l2Enabled: true });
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
    const h = makeHarness({ strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: true });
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

  it("v0.1.4 — L1 사용 체크박스 OFF → 경고 없음(이탈 로그·카운트는 유지)", async () => {
    const h = makeHarness({ strictness: "basic", l1Enabled: false });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    expect(showWarnings(h.sent)).toHaveLength(0);
    expect(h.manager.getState().stats.driftCount).toBe(1);
    const events = await h.store.getDriftEvents();
    expect(events[0].warningLevel).toBeNull();
  });

  it("v0.1.4 — strict에서 L3 OFF → 반복 이탈(L3 계산) 시 무경고", async () => {
    const h = makeHarness({ strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: false });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply); // 첫 이탈 L2
    h.advance(1000);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply); // 반복 → L3 꺼짐
    expect(showWarnings(h.sent).map((warning) => warning.level)).toEqual([2]);
  });

  it("v0.1.4 — [계속 보기] 후 다른 채널 이탈 → 반복 이탈로 L3 게이트 (streak 리셋 않함)", async () => {
    const h = makeHarness({ strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: true });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply); // 첫 이탈 L2
    await h.manager.handleMessage(
      { type: "warning-response", level: 2, response: "keep-watching", assessment },
      h.reply,
    );
    // 같은 채널은 면제, 다른 채널 무관 영상은 streak 유지 → 반복 이탈(L3)
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "dog1", title: "개 컴파일", channel: "멍TV", tags: [] } },
      h.reply,
    );
    await h.manager.handleMessage(
      { type: "drift-started", assessment: { ...assessment, videoId: "dog1" } },
      h.reply,
    );
    expect(showWarnings(h.sent).map((warning) => warning.level)).toEqual([2, 3]);
  });
});

describe("SessionManager — 경고 응답/이탈 종료 (FR-004)", () => {
  it("v0.1.5 — keep-watching → 면제 채널은 경고만 억제하고 판정·집계는 유지(만료 후 재판정)", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "keep-watching", assessment },
      h.reply,
    );

    const events = await h.store.getDriftEvents();
    expect(events[0].outcome).toBe("kept-watching");

    // 면제 중: 같은 채널도 판정은 엔진 결과(무관 영상 → drift)를 유지하고, 사유에 면제 표시를 단다
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    const exemptReply = h.replies[1] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(exemptReply.assessment.band).toBe("drift");
    expect(exemptReply.assessment.reasons.some((reason) => reason.includes("면제 중(30분)"))).toBe(true);

    // 31분 경과(중간 활동 유지) → 면제 만료 → 다시 drift 판정(면제 문구 소멸)
    h.advance(15 * 60 * 1000);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "cat2", band: "drift", ms: 1000 },
      h.reply,
    );
    h.advance(16 * 60 * 1000); // 총 31분: 면제(30분) 만료, 무활동(30분) 미만
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat3" } },
      h.reply,
    );
    const again = h.replies[2] as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(again.assessment.band).toBe("drift");
    expect(again.assessment.reasons.some((reason) => reason.includes("면제"))).toBe(false);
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
    // v0.1.4(feedback-3) — 사용자가 [세션 종료]로 닫으면 목적을 완전히 비운다.
    // TTL 보존은 탭 닫힘(pagehide)·무활동 종료에만 적용된다(아래 tab-close 테스트).
    expect(state.goal).toBeNull();
    expect(await h.store.getGoal()).toBeNull();
    // 위젯 위치도 초기화 — 드래그 위치가 남아 있으면 다음 세션에서 그 위치에 부활한다
    const settings = await h.store.loadSettings();
    expect(settings.widget.position).toBeNull();
  });

  it("v0.1.4 — 탭 닫힘(tab-close) 종료는 목적을 종료+1시간 TTL로 보존한다(재방문 복원)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 },
      h.reply,
    );
    await h.manager.handleMessage({ type: "session-end", by: "tab-close" }, h.reply);
    const state = h.manager.getState();
    expect(state.phase).toBe("idle");
    expect(state.goal?.text).toBe("리액트 튜토리얼");
    expect(state.goal?.expiresAt).toBeGreaterThan(Date.now());
    expect(await h.store.getGoal()).toEqual(state.goal);
  });

  it("v0.1.4 — 판정 대기 틱(band=null)은 판정 확정 시 소급 귀속 — 부합률 100% 시작", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    // 새 영상 재생 직후 — 판정(drift-assessment-result) 도착 전 3초는 band=null
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "og1", band: null, ms: 3000 },
      h.reply,
    );
    const mid = h.manager.getState().stats;
    expect(mid.watchMs).toBe(3000);
    expect(mid.onGoalMs).toBe(0); // 아직 판정 전 — 비부합으로 세지 않도록 대기 중
    // 판정 확정(on-goal) → 대기분이 부합으로 소급 귀속된다
    await h.manager.handleMessage(
      {
        type: "video-changed",
        signal: { videoId: "og1", title: "리액트 튜토리얼 강의", channel: "code factory", tags: [] },
      },
      h.reply,
    );
    const stats = h.manager.getState().stats;
    expect(stats.onGoalMs).toBe(3000);
    expect(stats.watchMs).toBe(3000);
    // 일간 3색 집계에도 소급 반영된다
    const daily = await h.store.getDailyBands();
    expect(daily.at(-1)?.onGoalMs).toBe(3000);
  });

  it("v0.1.4 — 판정 확정 전 세션 종료 → 대기분은 비부합으로 세지 않는다(fail-open)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage(
      { type: "watch-tick", videoId: "og1", band: null, ms: 3000 },
      h.reply,
    );
    await h.manager.handleMessage({ type: "session-end", by: "user" }, h.reply);
    const logs = await h.store.getSessionLogs();
    expect(logs[0].watchMs).toBe(3000);
    expect(logs[0].onGoalMs).toBe(0);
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

// ---------- A1 (v0.1.5 feedback-4) — 세션은 목적이 설정된 순간만 존재한다 ----------

describe("SessionManager — 세션은 목적이 설정된 순간만 존재한다 (v0.1.5 feedback-4)", () => {
  it("목적 없는 watch-tick·video-changed는 세션 로그·일간 집계를 만들지 않고 phase=no-goal", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 5000 }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    const state = h.manager.getState();
    expect(state.phase).toBe("no-goal");
    expect(state.sessionId).toBeNull();
    expect(state.stats.watchMs).toBe(0);
    expect(await h.store.getSessionLogs()).toHaveLength(0); // 유령 세션 없음
    expect(await h.store.getDailyBands()).toHaveLength(0); // daily 오염 없음
    expect(h.replies).toHaveLength(0); // 목적 미설정 — 판정 응답도 없다 (FR-003)
  });

  it("목적 설정 시점에 세션이 시작된다(startedAt=설정 시각, 이전 무목적 시청 미집계)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 5000 }, h.reply);
    h.advance(30 * 1000);
    await h.manager.handleMessage({ type: "goal-set", text: "리액트 공부", source: "manual" }, h.reply);
    const state = h.manager.getState();
    expect(state.phase).toBe("active");
    expect(state.sessionId).toBe("sid-1");
    expect(state.stats.watchMs).toBe(0); // 목적 이전 시청은 안 온다
    const logs = await h.store.getSessionLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].startedAt).toBe(T0 + 30 * 1000);
    // 이후 시청은 정상 집계
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 4000 }, h.reply);
    expect(h.manager.getState().stats.watchMs).toBe(4000);
  });

  it("[세션 종료] 후 재생이 지속해도 유령 세션·daily 오염이 생기지 않는다(phase no-goal)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 5000 }, h.reply);
    await h.manager.handleMessage({ type: "session-end", by: "user" }, h.reply);
    const closed = await h.store.getSessionLogs();
    expect(closed).toHaveLength(1);
    expect(closed[0].endedAt).not.toBeNull();

    h.advance(2000);
    // 재생 지속 — 콘텐츠는 목적 없이도 watch-tick·video-changed를 계속 보낸다
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    const logs = await h.store.getSessionLogs();
    expect(logs).toHaveLength(1); // 새(유령) 세션 없음
    const state = h.manager.getState();
    expect(state.phase).toBe("no-goal");
    expect(state.sessionId).toBeNull();
    expect(state.stats.watchMs).toBe(0);
    expect(await h.store.getDailyBands()).toHaveLength(0); // 이탈 시간으로 daily 오염 없음
  });

  it("목적 없는 구간을 탭 닫힘으로 끝내면 phase=idle(표시 해제), 사용자 종료도 동일", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, h.reply);
    expect(h.manager.getState().phase).toBe("no-goal");
    await h.manager.handleMessage({ type: "session-end", by: "tab-close" }, h.reply);
    expect(h.manager.getState().phase).toBe("idle");

    const h2 = makeHarness();
    await h2.manager.init();
    await h2.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, h2.reply);
    await h2.manager.handleMessage({ type: "session-end", by: "user" }, h2.reply);
    expect(h2.manager.getState().phase).toBe("idle");
    expect(h2.manager.getState().goal).toBeNull(); // v0.1.4 규칙 유지 — 사용자 종료는 목적도 초기화
  });
});

// ---------- A3 (v0.1.5) — [계속 보기] 면제는 경고 표시만 억제한다 ----------

describe("SessionManager — 채널 면제는 경고 표시만 억제 (v0.1.5)", () => {
  it("strict: 면제 채널 재이탈은 무경고·driftCount·streak 유지, 다른 채널 이탈은 L3 에스컬레이션", async () => {
    const h = makeHarness({ strictness: "strict", l1Enabled: true, l2Enabled: true, l3Enabled: true });
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply); // A: 첫 이탈 L2
    expect(showWarnings(h.sent).map((w) => w.level)).toEqual([2]);
    await h.manager.handleMessage(
      { type: "warning-response", level: 2, response: "keep-watching", assessment },
      h.reply,
    );

    // B: 같은 채널(냥TV) 재이탈 — 판정은 엔진 결과(drift)를 유지하고 경고만 억제된다
    await h.manager.handleMessage({ type: "video-changed", signal: { ...catVideo, videoId: "cat2" } }, h.reply);
    const bReply = h.replies[h.replies.length - 1] as Extract<
      BackgroundMessage,
      { type: "drift-assessment-result" }
    >;
    expect(bReply.assessment.band).toBe("drift");
    expect(bReply.assessment.reasons.some((r) => r.includes("면제 중(30분)"))).toBe(true);
    await h.manager.handleMessage({ type: "drift-started", assessment: { ...assessment, videoId: "cat2" } }, h.reply);
    expect(showWarnings(h.sent)).toHaveLength(1); // L3 대신 무경고
    expect(h.manager.getState().stats.driftCount).toBe(2); // 이탈 기록은 유지
    const events = await h.store.getDriftEvents();
    expect(events[1].warningLevel).toBeNull();
    expect(events[1].outcome).toBe("open");

    // C: 다른 채널(멍TV) 이탈 — streak이 유지됐으므로 반복 이탈로 L3
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "dog1", title: "개 컴파일", channel: "멍TV", tags: [] } },
      h.reply,
    );
    await h.manager.handleMessage({ type: "drift-started", assessment: { ...assessment, videoId: "dog1" } }, h.reply);
    expect(showWarnings(h.sent).map((w) => w.level)).toEqual([2, 3]);
  });

  it("면제 채널의 이탈 시청도 drift 시간으로 집계한다(on-goal로 세지 않는다)", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "keep-watching", assessment },
      h.reply,
    );
    await h.manager.handleMessage({ type: "video-changed", signal: { ...catVideo, videoId: "cat2" } }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "cat2", band: "drift", ms: 6000 }, h.reply);
    const daily = await h.store.getDailyBands();
    expect(daily[0].driftMs).toBe(6000);
    expect(daily[0].onGoalMs).toBe(0);
  });

  it("면제 채널 영상도 엔진이 부합이라 판정하면 부합을 유지한다", async () => {
    const h = makeHarness();
    const assessment = await searchAndDetectDrift(h);
    await h.manager.handleMessage({ type: "drift-started", assessment }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "keep-watching", assessment },
      h.reply,
    );
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "og2", title: "리액트 튜토리얼 강의", channel: "냥TV", tags: [] } },
      h.reply,
    );
    const reply = h.replies[h.replies.length - 1] as Extract<
      BackgroundMessage,
      { type: "drift-assessment-result" }
    >;
    expect(reply.assessment.band).toBe("on-goal");
    expect(reply.assessment.reasons.some((r) => r.includes("면제 중(30분)"))).toBe(true);
  });
});

// ---------- A4 (v0.1.5 feedback-4 후속) — 콘텐츠 일시정지는 포트 키 단위다 ----------

describe("SessionManager — 콘텐츠 일시정지 포트 키 관리 (v0.1.5)", () => {
  it("pause-toggle(true, 키) 후 releaseContentPause로 해제하면 판정이 재개된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "pause-toggle", paused: true }, h.reply, "1:docA:0");
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0); // 일시정지 중 — 판정 안 함

    h.manager.releaseContentPause("1:docA:0");
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    expect(h.replies).toHaveLength(1); // 해제 — 판정 재개(새로고침 복구)
  });

  it("senderKey 없는 pause-toggle도 기존처럼 동작한다(익명 키 회귀 방지)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "pause-toggle", paused: true }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0);
    await h.manager.handleMessage({ type: "pause-toggle", paused: false }, h.reply);
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    expect(h.replies).toHaveLength(1);
  });

  it("두 포트가 일시정지 중이면 하나만 해제해도 판정은 멈춘다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "pause-toggle", paused: true }, h.reply, "1:docA:0");
    await h.manager.handleMessage({ type: "pause-toggle", paused: true }, h.reply, "2:docB:1");
    h.manager.releaseContentPause("1:docA:0");
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    expect(h.replies).toHaveLength(0); // 다른 포트가 아직 일시정지
    h.manager.releaseContentPause("2:docB:1");
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    expect(h.replies).toHaveLength(1);
  });

  it("남아 있지 않은 키의 해제는 상태를 방송하지 않는다", async () => {
    const h = makeHarness();
    await h.manager.init();
    const before = h.sent.length;
    h.manager.releaseContentPause("nobody");
    expect(h.sent.length).toBe(before);
  });
});
