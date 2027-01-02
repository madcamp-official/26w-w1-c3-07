/**
 * 통합 계약 보강분 테스트 — SessionManager에 추가된:
 * 1. video-changed.action 행동 신호(추천 체인/자동재생/freshSearch) 보정
 * 2. RuntimeState.pausedUntil (popup 10분 일시정지 표시)
 * 3. watch-tick band의 일간 3색 집계(STORAGE_KEYS.dailyBands)
 * 4. SessionLog.lastActivityAt 기록 + 무활동 역산 종료·SW 재시작 복구 정확도
 */
import { describe, expect, it } from "vitest";
import { InMemoryStorage, TtokbaroStore } from "../core/storage";
import { DEFAULT_SETTINGS, SESSION_INACTIVITY_MS, STORAGE_KEYS } from "../core/types";
import type { BackgroundMessage, Goal, VideoActionSignals, VideoSignal } from "../core/types";
import type { LlmClientConfig } from "../core/llm";
import { SessionManager } from "./session";

const T0 = Date.now();
const MIN = 60 * 1000;

interface Harness {
  manager: SessionManager;
  store: TtokbaroStore;
  sent: BackgroundMessage[];
  replies: BackgroundMessage[];
  reply: (msg: BackgroundMessage) => void;
  advance: (ms: number) => void;
}

function makeHarness(
  options: {
    storageData?: Record<string, unknown>;
    classifyRelevance?: (
      signal: VideoSignal,
      goal: Goal,
      cfg: LlmClientConfig,
    ) => Promise<{ band: "on-goal" | "borderline" | "drift"; reason: string } | null>;
  } = {},
): Harness {
  let t = T0;
  let seq = 0;
  const store = new TtokbaroStore(new InMemoryStorage(options.storageData));
  const sent: BackgroundMessage[] = [];
  const manager = new SessionManager(
    store,
    (msg) => sent.push(msg),
    {
      now: () => t,
      normalizeQuery: async () => ({ text: "리액트 튜토리얼", source: "auto-search-llm" }),
      newId: () => `sid-${(seq += 1)}`,
      ...(options.classifyRelevance !== undefined
        ? { classifyRelevance: options.classifyRelevance }
        : {}),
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

/** 목적(리액트 튜토리얼)과 부분 일치하는 영상 — 기본 점수 36점으로 보정(-20/-10)이 절단 없이 측정된다 */
const mixVideo = { videoId: "mix1", title: "리액트 고양이", channel: "냥TV", tags: ["리액트"] };

const lastAssessmentScore = (h: Harness): number => {
  const reply = h.replies[h.replies.length - 1] as Extract<
    BackgroundMessage,
    { type: "drift-assessment-result" }
  >;
  expect(reply.type).toBe("drift-assessment-result");
  return reply.assessment.score;
};

describe("video-changed.action 행동 신호 (FR-003 ±보정)", () => {
  it("recommendChain 2회 → -20, autoplay → -10이 점수에 반영된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    const scoreOf = async (videoId: string, action?: VideoActionSignals): Promise<number> => {
      await h.manager.handleMessage(
        { type: "video-changed", signal: { ...mixVideo, videoId }, action },
        h.reply,
      );
      return lastAssessmentScore(h);
    };

    const base = await scoreOf("v1");
    const chained = await scoreOf("v2", { recommendChain: 2, autoplay: false, freshSearch: false });
    expect(base - chained).toBe(20);
    const auto = await scoreOf("v3", { recommendChain: 0, autoplay: true, freshSearch: false });
    expect(base - auto).toBe(10);
  });

  it("action.freshSearch=false여도 background의 15분 유추는 유지된다(+10 취소 불가)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    const inferred = lastAssessmentScore(h); // 검색 직후 — 유추 +10 포함
    await h.manager.handleMessage(
      { type: "video-changed", signal: { ...mixVideo, videoId: "v2" }, action: { recommendChain: 0, autoplay: false, freshSearch: false } },
      h.reply,
    );
    // content가 false로 보내도 같은 조건이므로 점수가 같다(유추 유지)
    expect(lastAssessmentScore(h)).toBe(inferred);
  });
});

describe("RuntimeState.pausedUntil (popup 일시정지 표시)", () => {
  it("pauseUntil로 저장·반영되고 refreshPausedUntil로 외부 변경을 따라간다", async () => {
    const h = makeHarness();
    await h.manager.init();
    expect(h.manager.getState().pausedUntil).toBe(0);

    await h.manager.pauseUntil(T0 + 10 * MIN);
    expect(h.manager.getState().pausedUntil).toBe(T0 + 10 * MIN);
    expect(await h.store.getPausedUntil()).toBe(T0 + 10 * MIN);
    // popup [10분 일시정지] 응답도 갱신된 상태를 돌려준다
    expect(h.sent.at(-1)).toMatchObject({ type: "state-changed", state: { pausedUntil: T0 + 10 * MIN } });

    // popup [재개] — 페이지가 스토리지를 직접 되돌리는 시나리오
    await h.store.setPausedUntil(0);
    await h.manager.refreshPausedUntil();
    expect(h.manager.getState().pausedUntil).toBe(0);
  });

  it("init 시 저장된 pausedUntil을 상태에 반영한다", async () => {
    const h = makeHarness();
    await h.store.setPausedUntil(T0 + 5 * MIN);
    await h.manager.init();
    expect(h.manager.getState().pausedUntil).toBe(T0 + 5 * MIN);
  });
});

describe("일간 3색 집계 (STORAGE_KEYS.dailyBands)", () => {
  it("watch-tick의 band가 하루 단위로 누적·저장된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);

    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 60000 }, h.reply);
    const first = await h.store.getDailyBands();
    expect(first).toHaveLength(1);
    expect(first[0].onGoalMs).toBe(60000);
    expect(first[0].borderlineMs).toBe(0);
    expect(first[0].driftMs).toBe(0);

    // 배치 저장 주기(5초) 경과 후 다른 band 누적
    h.advance(6 * 1000);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "drift", ms: 30000 }, h.reply);
    const second = await h.store.getDailyBands();
    expect(second).toHaveLength(1);
    expect(second[0].driftMs).toBe(30000);

    // 저장 주기 안쪽 tick은 세션 종료 시 flush된다
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "borderline", ms: 5000 }, h.reply);
    await h.manager.endSession("user");
    const third = await h.store.getDailyBands();
    expect(third[0].borderlineMs).toBe(5000);
    expect(third[0].onGoalMs + third[0].borderlineMs + third[0].driftMs).toBe(95000);
  });

  it("band가 null인 watch-tick은 일간 집계에 반영하지 않는다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 30000 }, h.reply);
    expect(await h.store.getDailyBands()).toHaveLength(0);
    // watchMs는 누적된다
    expect(h.manager.getState().stats.watchMs).toBe(30000);
  });
});

describe("통계 초기화 (reset-stats — feedback-1 #3 픽스)", () => {
  it("일간 집계·세션 통계가 전부 0이 되고, 이후 누적은 처음부터 다시 시작된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);

    // 통계 누적: 일간 3색 + 세션 실시간 집계
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 60000 }, h.reply);
    h.advance(6 * 1000);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "drift", ms: 30000 }, h.reply);
    expect((await h.store.getDailyBands())[0].onGoalMs).toBe(60000);
    expect(h.manager.getState().stats.watchMs).toBe(90000);
    const sessionId = h.manager.getState().sessionId;
    expect(sessionId).not.toBeNull();

    // 초기화: storage.clearLogs(로그·이탈·일간) + SessionManager.resetStats(메모리) — background reset-stats와 동일 순서
    await h.store.clearLogs();
    await h.manager.resetStats();

    expect(await h.store.getDailyBands()).toHaveLength(0);
    expect(await h.store.getSessionLogs()).toHaveLength(0);
    const stats = h.manager.getState().stats;
    expect(stats.watchMs).toBe(0);
    expect(stats.onGoalMs).toBe(0);
    expect(stats.driftCount).toBe(0);
    // 목적·세션은 유지된다 — 위젯·동작 연속성
    expect(h.manager.getState().phase).toBe("active");
    expect(h.manager.getState().sessionId).toBe(sessionId);

    // 초기화 직후 다시 시청 → 옛 값이 재플러시되지 않고 0부터 누적
    h.advance(6 * 1000);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "borderline", ms: 5000 }, h.reply);
    const daily = await h.store.getDailyBands();
    expect(daily).toHaveLength(1);
    expect(daily[0].onGoalMs).toBe(0);
    expect(daily[0].borderlineMs).toBe(5000);
    expect(daily[0].driftMs).toBe(0);
    expect(h.manager.getState().stats.watchMs).toBe(5000);

    // 진행 세션 로그는 같은 sessionId로 다시 기록된다(체크리스트 12 불변)
    const logs = await h.store.getSessionLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].sessionId).toBe(sessionId);
    expect(logs[0].endedAt).toBeNull();
  });
});

describe("SessionLog.lastActivityAt (역산 종료·복구 정확도)", () => {
  it("마지막 활동 시각을 기록하고 무활동 종료 시 endedAt로 역산한다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    h.advance(5 * MIN);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 1000 }, h.reply);

    const open = await h.store.getSessionLogs();
    expect(open).toHaveLength(1);
    expect(open[0].endedAt).toBeNull();
    expect(open[0].lastActivityAt).toBe(T0 + 5 * MIN);

    // 30분 무활동 후 다음 활동 → endedAt = lastActivityAt
    h.advance(SESSION_INACTIVITY_MS);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v2", band: null, ms: 1000 }, h.reply);
    const after = await h.store.getSessionLogs();
    const closed = after.find((l) => l.sessionId === open[0].sessionId);
    expect(closed?.endedAt).toBe(T0 + 5 * MIN);
    expect(closed?.watchMs).toBe(1000);
  });

  it("SW 재시작 복구 시 lastActivityAt으로 정확히 역산 종료한다", async () => {
    const startedAt = T0 - 10 * MIN;
    const lastActivityAt = T0 - 2 * MIN;
    const h = makeHarness();
    await h.store.setGoal({ text: "리액트", source: "manual", createdAt: startedAt }); // v0.1.5 — 세션 재개는 목적이 있을 때만
    await h.store.appendSessionLog({
      sessionId: "sid-open",
      goal: "리액트",
      goalSource: "manual",
      startedAt,
      endedAt: null,
      watchMs: 5000,
      onGoalMs: 5000,
      driftCount: 0,
      returnedCount: 0,
      maxDriftMs: 0,
      lastActivityAt,
    });
    await h.manager.init(); // 최근 세션 인수
    expect(h.manager.getState().sessionId).toBe("sid-open");

    h.advance(40 * MIN); // 마지막 활동에서 42분 경과
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, h.reply);
    const logs = await h.store.getSessionLogs();
    expect(logs.find((l) => l.sessionId === "sid-open")?.endedAt).toBe(lastActivityAt);
    expect(h.manager.getState().sessionId).toBe("sid-1"); // 새 세션 개설
  });

  it("STORAGE_KEYS.dailyBands 키가 계약에 존재한다", () => {
    expect(STORAGE_KEYS.dailyBands).toBe("ttokbaro:daily-bands");
  });
});

describe("경계 케이스 LLM 판정 보강 (FR-010)", () => {
  const settingsWithKey = {
    [STORAGE_KEYS.settings]: {
      ...DEFAULT_SETTINGS,
      apiKeys: { ...DEFAULT_SETTINGS.apiKeys, gemini: "test-key" },
    },
  };
  const startOfDay = (ms: number): number => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const lastAssessment = (h: Harness) => {
    const reply = h.replies[h.replies.length - 1] as Extract<
      BackgroundMessage,
      { type: "drift-assessment-result" }
    >;
    expect(reply.type).toBe("drift-assessment-result");
    return reply.assessment;
  };

  it("경계 판정 → LLM이 부합으로 정정(engine=llm)·사용량·캐시 기록, 재판정은 캐시", async () => {
    let classifyCalls = 0;
    const h = makeHarness({
      storageData: settingsWithKey,
      classifyRelevance: async () => {
        classifyCalls += 1;
        return { band: "on-goal", reason: "딥러닝 재생목록의 관련 강의" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    const first = lastAssessment(h);
    expect(first.band).toBe("on-goal");
    expect(first.engine).toBe("llm");
    expect(first.score).toBe(75);
    expect(first.reasons[0]).toContain("딥러닝 재생목록의 관련 강의");
    expect(classifyCalls).toBe(1);

    // 같은 영상 재판정 — 캐시 히트로 API 미호출
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    const second = lastAssessment(h);
    expect(second.band).toBe("on-goal");
    expect(second.engine).toBe("llm");
    expect(second.reasons[0]).toContain("캐시");
    expect(classifyCalls).toBe(1);

    // 일일 사용량 1회만 기록 (캐시 히트는 미기록)
    const raw = await h.store.backingStorage.get([STORAGE_KEYS.llmUsage]);
    expect((raw[STORAGE_KEYS.llmUsage] as { count: number }).count).toBe(1);
  });

  it("LLM 실패(null) → 휴리스틱 경계 판정 유지(fail-open)·사용량 미기록", async () => {
    const h = makeHarness({
      storageData: settingsWithKey,
      classifyRelevance: async () => null,
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    const assessment = lastAssessment(h);
    expect(assessment.band).toBe("borderline");
    expect(assessment.engine).toBeUndefined();
    const raw = await h.store.backingStorage.get([STORAGE_KEYS.llmUsage]);
    expect(raw[STORAGE_KEYS.llmUsage]).toBeUndefined();
  });

  it("llmRelevance=false → LLM을 호출하지 않는다", async () => {
    let called = false;
    const h = makeHarness({
      storageData: {
        [STORAGE_KEYS.settings]: {
          ...DEFAULT_SETTINGS,
          llmRelevance: false,
          apiKeys: { ...DEFAULT_SETTINGS.apiKeys, gemini: "test-key" },
        },
      },
      classifyRelevance: async () => {
        called = true;
        return { band: "on-goal", reason: "x" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    expect(called).toBe(false);
    expect(lastAssessment(h).band).toBe("borderline");
  });

  it("API 키가 없으면 LLM을 호출하지 않는다", async () => {
    let called = false;
    const h = makeHarness({
      classifyRelevance: async () => {
        called = true;
        return { band: "on-goal", reason: "x" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    expect(called).toBe(false);
  });

  it("일일 예산(40회) 소진 → 휴리스틱 유지 + 사유 기록", async () => {
    let called = false;
    const h = makeHarness({
      storageData: {
        ...settingsWithKey,
        [STORAGE_KEYS.llmUsage]: { dayStart: startOfDay(T0), count: 40 },
      },
      classifyRelevance: async () => {
        called = true;
        return { band: "on-goal", reason: "x" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: mixVideo }, h.reply);
    expect(called).toBe(false);
    const assessment = lastAssessment(h);
    expect(assessment.band).toBe("borderline");
    expect(assessment.reasons.some((r) => r.includes("일일 예산"))).toBe(true);
  });

  it("드리프트+맥락(검색 직후·재생목록) → LLM 재판정, 맥락 없는 이탌은 미호출 — 무료 한도 보존", async () => {
    let called = 0;
    const h = makeHarness({
      storageData: settingsWithKey,
      classifyRelevance: async () => {
        called += 1;
        return { band: "drift", reason: "x" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);

    // ① 검색 직후(freshSearch 유추 +10도 반영) 무관 영상 → drift지만 맥락 신호로 LLM 재판정
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "cat", title: "고양이 컴파일", channel: "냥TV", tags: ["고양이"] } },
      h.reply,
    );
    expect(called).toBe(1);
    expect(lastAssessment(h).engine).toBe("llm");

    // ② 재생목록 맥락 — 한국어 목적×영어 영상(토큰 교집합 없음, 점수 0)이라도 재판정
    await h.manager.handleMessage(
      {
        type: "video-changed",
        signal: {
          videoId: "nn1",
          title: "But what is a neural network?",
          channel: "3Blue1Brown",
          tags: [],
          playlist: "Neural networks (3B1B)",
        },
        action: { recommendChain: 0, autoplay: false, freshSearch: false },
      },
      h.reply,
    );
    expect(called).toBe(2);

    // ③ 맥락 없는 순수 이탈(검색 15분 경과 + 재생목록 없음) — LLM 미호출
    h.advance(16 * 60 * 1000);
    await h.manager.handleMessage(
      {
        type: "video-changed",
        signal: { videoId: "cat2", title: "고양이 컴파일 2", channel: "냥TV", tags: ["고양이"] },
        action: { recommendChain: 0, autoplay: false, freshSearch: false },
      },
      h.reply,
    );
    expect(called).toBe(2);
    expect(lastAssessment(h).band).toBe("drift");
    expect(lastAssessment(h).engine).toBeUndefined();
  });

  it("v0.1.5 — 맥락 없는 이탈도 캐시된 LLM 판정이 있으면 우선 적용한다(재로드 뒤집힘 방지)", async () => {
    let called = 0;
    const h = makeHarness({
      storageData: settingsWithKey,
      classifyRelevance: async () => {
        called += 1;
        return { band: "on-goal", reason: "재생목록 주제와 일치" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);

    // ① 맥락(재생목록) 있는 이탈 → LLM 재판정 → 부합 판정 캐시 저장
    await h.manager.handleMessage(
      {
        type: "video-changed",
        signal: {
          videoId: "nn1",
          title: "But what is a neural network?",
          channel: "3Blue1Brown",
          tags: [],
          playlist: "Neural networks",
        },
        action: { recommendChain: 0, autoplay: false, freshSearch: false },
      },
      h.reply,
    );
    expect(called).toBe(1);
    expect(lastAssessment(h).band).toBe("on-goal");

    // ② 검색 맥락 만료 + 재생목록 없음(새로고침 후 재방문) — 휴리스틱은 drift지만 같은
    //    영상·목적의 캐시 판정을 우선 적용한다(재호출 없음·사용량 미기록)
    h.advance(16 * 60 * 1000);
    await h.manager.handleMessage(
      {
        type: "video-changed",
        signal: { videoId: "nn1", title: "But what is a neural network?", channel: "3Blue1Brown", tags: [] },
        action: { recommendChain: 0, autoplay: false, freshSearch: false },
      },
      h.reply,
    );
    expect(called).toBe(1); // LLM 재호출 없음
    const cached = lastAssessment(h);
    expect(cached.band).toBe("on-goal");
    expect(cached.engine).toBe("llm");
    expect(cached.reasons[0]).toContain("캐시");
  });

  it("부합 판정은 맥락이 있어도 LLM을 호출하지 않는다", async () => {
    let called = false;
    const h = makeHarness({
      storageData: settingsWithKey,
      classifyRelevance: async () => {
        called = true;
        return { band: "drift", reason: "x" };
      },
    });
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    // 부합(골 토큰 전체 일치 + 검색 직후 +10 → 60점) — 맥락 신호가 있어도 LLM 미호출
    await h.manager.handleMessage(
      { type: "video-changed", signal: { videoId: "on1", title: "리액트 튜토리얼 강의", channel: "code factory", tags: [] } },
      h.reply,
    );
    expect(called).toBe(false);
    expect(lastAssessment(h).band).toBe("on-goal");
  });
});

describe("목적 복원 TTL (FR-002 v0.1.3 — 새로고침·재방문 시 이전 목적 유지 · v0.1.4 탭 닫힘/무활동에 한정)", () => {
  /** 목적 "리액트 튜토리얼"과 토큰이 전부 일치하는 부합 영상 */
  const onGoalVideo = { videoId: "og1", title: "리액트 튜토리얼 강의", channel: "code factory", tags: [] };

  it("세션 종료 → 목적이 종료+1시간 스탬프로 보존된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    await h.manager.endSession("tab-close");

    // 메모리·스토리지 모두 스탬프 사본으로 보존 (phase는 idle — 위젯 숨김)
    const persisted = await h.store.getGoal();
    expect(persisted).toEqual(h.manager.getState().goal);
    expect(persisted?.text).toBe("리액트 튜토리얼");
    expect(persisted?.expiresAt).toBe(T0 + 60 * 60 * 1000); // 종료 시각(T0) + TTL
  });

  it("TTL 안 재방문 → 목적 그대로 복원(스탬프 제거) — 새로고침 시나리오", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    await h.manager.endSession("tab-close"); // 새로고침(pagehide → session-end)
    h.advance(10 * 60 * 1000); // 10분 뒤 재방문

    // 재방문 첫 활동 — video-changed → 새 세션이 복원 목적을 채택한다
    // (재방문 시점에 검색이 최근였다는 action 신호도 함께 — +10 보정으로 부합 판정)
    await h.manager.handleMessage(
      { type: "video-changed", signal: onGoalVideo, action: { recommendChain: 0, autoplay: false, freshSearch: true } },
      h.reply,
    );
    const state = h.manager.getState();
    expect(state.phase).toBe("active");
    expect(state.goal).toEqual({ text: "리액트 튜토리얼", source: "auto-search-llm", createdAt: T0 });
    // 채택된 목적에는 만료 스탬프가 없다 — 다음 종료 때 새 TTL이 찍힌다
    expect((await h.store.getGoal())?.expiresAt).toBeUndefined();
    // 복원된 목적으로 판정이 동작한다 (부합)
    expect(h.replies.at(-1)).toMatchObject({ type: "drift-assessment-result", assessment: { band: "on-goal" } });
  });

  it("TTL 경과 후 재방문 → 목적 미복원(새 검색 필요)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    await h.manager.endSession("tab-close");
    h.advance(61 * 60 * 1000); // 1시간 1분 뒤

    await h.manager.handleMessage({ type: "video-changed", signal: onGoalVideo }, h.reply);
    expect(h.manager.getState().phase).toBe("no-goal"); // 목적 없음 — 세션은 시작
    expect(await h.store.getGoal()).toBeNull();
    // 목적이 없으므로 판정 응답도 없다
    expect(h.replies.at(-1)).not.toMatchObject({ type: "drift-assessment-result" });
  });

  it("30분 무활동 종료(역산) 후 1시간 안 복귀 → 복원된다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    h.advance(35 * 60 * 1000); // 35분 무활동 후 복귀
    await h.manager.handleMessage({ type: "video-changed", signal: onGoalVideo }, h.reply);
    // 역산 종료(lastActivity 기준) → 스탬프 = 마지막 활동+1h = 지금+25분 → 복원
    expect(h.manager.getState().phase).toBe("active");
    expect(h.manager.getState().goal?.text).toBe("리액트 튜토리얼");
  });

  it("SW 재시작(init) 시 만료된 목적은 지워진다", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    await h.manager.endSession("tab-close");
    h.advance(61 * 60 * 1000);

    const revived = new SessionManager(h.store, () => {}, { now: () => T0 + 61 * 60 * 1000 + 5000 });
    await revived.init();
    expect(revived.getState().goal).toBeNull();
    expect(await h.store.getGoal()).toBeNull();
  });

  it("v0.1.4 — 사용자 [세션 종료]는 목적·위젯 위치를 완전 초기화한다 (feedback-3)", async () => {
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.applySettings({ widget: { position: { x: 500, y: 500 } } });
    await h.manager.handleMessage({ type: "watch-tick", videoId: "v", band: "on-goal", ms: 5000 }, h.reply);
    await h.manager.endSession("user");
    expect(h.manager.getState().goal).toBeNull();
    expect(await h.store.getGoal()).toBeNull();
    const settings = await h.store.loadSettings();
    expect(settings.widget.position).toBeNull();
    // 이후 활동이 목적 없는 세션(no-goal)을 열 뿐, 낡은 목적은 부활하지 않는다
    await h.manager.handleMessage({ type: "video-changed", signal: onGoalVideo }, h.reply);
    expect(h.manager.getState().phase).toBe("no-goal");
    expect(h.manager.getState().goal).toBeNull();
  });

  it("v0.1.4 — 채널 면제(계속 보기)는 세션 종료·SW 재시작 후에도 유지된다 (feedback-3 재현 B)", async () => {
    const catVideo = { videoId: "cat1", title: "고양이 컴파일", channel: "냥TV", tags: [] };
    const drift = { score: 0, band: "drift" as const, reasons: [], videoId: "cat1" };
    const h = makeHarness();
    await h.manager.init();
    await h.manager.handleMessage({ type: "search-detected", query: "react" }, h.reply);
    await h.manager.handleMessage({ type: "video-changed", signal: catVideo }, h.reply);
    await h.manager.handleMessage({ type: "drift-started", assessment: drift }, h.reply);
    await h.manager.handleMessage(
      { type: "warning-response", level: 1, response: "keep-watching", assessment: drift },
      h.reply,
    );
    // 탭 닫힘 종료 — 면제가 스토리지에 남는다(세션 경계에서 소거되지 않음)
    await h.manager.endSession("tab-close");
    // SW 재시작 5분 후 재방문 — 목적(TTL)·면제 모두 복구된다
    h.advance(5 * 60 * 1000);
    const revived = new SessionManager(h.store, () => {}, { now: () => T0 + 5 * 60 * 1000 });
    await revived.init();
    await revived.handleMessage(
      { type: "video-changed", signal: { ...catVideo, videoId: "cat2" } },
      h.reply,
    );
    const reply = h.replies.at(-1) as Extract<BackgroundMessage, { type: "drift-assessment-result" }>;
    expect(reply.type).toBe("drift-assessment-result");
    // v0.1.5 — 면제는 경고 표시만 억제: 판정은 엔진 결과(drift)를 유지하고, 면제 표시가 살아남았다
    expect(reply.assessment.band).toBe("drift");
    expect(reply.assessment.reasons.some((r) => r.includes("면제 중(30분)"))).toBe(true);
  });
});
