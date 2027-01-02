/**
 * MockDataSource — 타이머로 상태가 흐르는 시연용 TtokbaroDataSource 구현.
 *
 * UI 단독 개발/데모 전용. 통합 시 같은 인터페이스의 chrome 실구현으로 교체한다.
 * 시연 스크립트(90초 주기): 부합 55초 → 경계 15초 → 이탈 20초.
 * 최초 이탈 진입 시(생성 약 2초 뒤) L1 토스트를 1회 자동 발화한다.
 *
 * 데모 콘솔: window.__ttokbaroDemo (popup/options/main.tsx에서 부착)
 */
import {
  DEFAULT_SETTINGS,
  GOAL_MAX_LEN,
  L3_OVERRIDE_DELAY_SEC,
  type DriftEvent,
  type GoalSource,
  type SessionLog,
  type SessionPhase,
  type Strictness,
  type WarningLevel,
} from "../core/types";
import { downloadCsv, startOfDay } from "./format";
import type {
  ConnectionTestResult,
  DailyBands,
  DataSourceSnapshot,
  TtokbaroDataSource,
  UiEvent,
} from "./store";
import type { LlmProvider } from "../core/types";

const MIN = 60 * 1000;
const DAY = 24 * 60 * 1000;
const BAND_CYCLE_SEC = 90;
/** 부합 | 경계 | 이탈 구간 경계 (초) */
const BAND_SPLIT = { onGoal: 55, borderline: 70 } as const;
const PAUSE_10MIN_MS = 10 * MIN;
/** "계속 보기" 경고 면제 (FR-004 L2) */
const KEEP_WATCHING_EXEMPT_MS = 30 * MIN;
const INITIAL_WATCH_MS = 23 * MIN;
const INITIAL_ON_GOAL_MS = 19 * MIN;

const SESSION_ID = "demo-session";

const ON_GOAL_VIDEO = { videoId: "demo-react", title: "리액트 훅스 완전 정리 강의", channel: "얄코코딩랩" };
const DRIFT_VIDEO = { videoId: "demo-cat", title: "고양이 컴파일레이션 30분", channel: "냥냥펀치" };

/** 지난 6일 시드 — 리포트 주간 막대/테이블이 비지 않게 한다 */
const SEED_DAYS = [
  { onGoalMin: 74, borderlineMin: 18, driftMin: 12, sessions: 2, drifts: 2 },
  { onGoalMin: 46, borderlineMin: 30, driftMin: 21, sessions: 2, drifts: 3 },
  { onGoalMin: 88, borderlineMin: 6, driftMin: 3, sessions: 1, drifts: 1 },
  { onGoalMin: 33, borderlineMin: 25, driftMin: 35, sessions: 2, drifts: 4 },
  { onGoalMin: 61, borderlineMin: 14, driftMin: 9, sessions: 2, drifts: 1 },
  { onGoalMin: 12, borderlineMin: 8, driftMin: 40, sessions: 1, drifts: 5 },
] as const;

const SEED_GOALS = ["리액트 튜토리얼", "타입스크립트 정리"] as const;

const DRIFT_SAMPLES = [
  { title: "고양이 컴파일레이션 30분", channel: "냥냥펀치", score: 8, level: 1 as WarningLevel, outcome: "returned" as const },
  { title: "게임 하이라이트 베스트 10", channel: "게임TV", score: 3, level: 2 as WarningLevel, outcome: "kept-watching" as const },
  { title: "먹방 챌린지 ASMR", channel: "먹부림", score: 12, level: 1 as WarningLevel, outcome: "returned" as const },
  { title: "숏츠 모음 #반려동물", channel: "펫츠로그", score: 5, level: 3 as WarningLevel, outcome: "goal-changed" as const },
  { title: "브이로그 하루 일상", channel: "어니스트", score: 22, level: 1 as WarningLevel, outcome: "open" as const },
] as const;

export interface MockDemoControls {
  /** 경고 강제 표시 (설정 on/off와 무관 — 데모용) */
  triggerWarning(level: WarningLevel): void;
  /** 세션 강제 종료 → S5-A 배너 이벤트 발화 */
  endSession(by?: "user" | "tab-close"): void;
  /** 세션 위상 변경 (idle: 위젯 숨김 / no-goal: 목적 없음 pill / active: 시연 세션) */
  setPhase(phase: SessionPhase): void;
  /** 온보딩(S1) 표시 */
  showOnboarding(): void;
  /** 검색어 자동 설정 시연 — LLM 정제 설정을 반영해 목적 갱신 */
  simulateSearch(query: string): void;
  /** 타이머·구독 정리 (테스트/HMR용) */
  destroy(): void;
}

declare global {
  interface Window {
    /** 데모 조작 콘솔 — mock 전용 (popup/options main에서 부착) */
    __ttokbaroDemo?: MockDemoControls;
  }
}

/** 편집 카드의 최근 목적 추천 칩 — DEV 데모 전용 샘플 (V-3, 프로덕션은 빈 배열) */
export const MOCK_RECENT_GOALS = ["리액트 hooks 정리", "타입스크립트 제네릭"];

function bandForTick(tick: number): "on-goal" | "borderline" | "drift" {
  const t = tick % BAND_CYCLE_SEC;
  if (t < BAND_SPLIT.onGoal) return "on-goal";
  if (t < BAND_SPLIT.borderline) return "borderline";
  return "drift";
}

function addToToday(daily: DailyBands[], band: "on-goal" | "borderline" | "drift", ms: number): DailyBands[] {
  const dayStart = startOfDay(Date.now());
  const base = daily.find((d) => d.dayStart === dayStart) ?? {
    dayStart,
    onGoalMs: 0,
    borderlineMs: 0,
    driftMs: 0,
  };
  const updated: DailyBands =
    band === "on-goal"
      ? { ...base, onGoalMs: base.onGoalMs + ms }
      : band === "borderline"
        ? { ...base, borderlineMs: base.borderlineMs + ms }
        : { ...base, driftMs: base.driftMs + ms };
  return daily.some((d) => d.dayStart === dayStart)
    ? daily.map((d) => (d.dayStart === dayStart ? updated : d))
    : [...daily, updated];
}

function buildSeedSnapshot(now: number): DataSourceSnapshot {
  const sessions: SessionLog[] = [];
  const driftEvents: DriftEvent[] = [];
  const daily: DailyBands[] = [];

  SEED_DAYS.forEach((seed, i) => {
    const dayStart = startOfDay(now) - (i + 1) * DAY;
    daily.push({
      dayStart,
      onGoalMs: seed.onGoalMin * MIN,
      borderlineMs: seed.borderlineMin * MIN,
      driftMs: seed.driftMin * MIN,
    });
    const totalMs = (seed.onGoalMin + seed.borderlineMin + seed.driftMin) * MIN;
    const shares = seed.sessions === 1 ? [1] : [0.62, 0.38];
    shares.forEach((share, k) => {
      const watchMs = Math.round(totalMs * share);
      const startedAt = dayStart + (14 + k * 3) * 60 * MIN;
      sessions.push({
        sessionId: `demo-d${i}-${k}`,
        goal: SEED_GOALS[k % SEED_GOALS.length],
        goalSource: "auto-search-llm",
        startedAt,
        endedAt: startedAt + watchMs,
        watchMs,
        onGoalMs: Math.round(watchMs * (seed.onGoalMin / (seed.onGoalMin + seed.borderlineMin + seed.driftMin))),
        driftCount: Math.ceil(seed.drifts / seed.sessions),
        returnedCount: Math.max(0, Math.ceil(seed.drifts / seed.sessions) - 1),
        maxDriftMs: Math.round((seed.driftMin / seed.drifts) * MIN),
      });
    });
    for (let k = 0; k < seed.drifts; k++) {
      const sample = DRIFT_SAMPLES[(i + k) % DRIFT_SAMPLES.length];
      driftEvents.push({
        sessionId: `demo-d${i}-0`,
        at: dayStart + (15 + k) * 60 * MIN,
        videoId: `demo-drift-${i}-${k}`,
        videoTitle: sample.title,
        channel: sample.channel,
        score: sample.score,
        warningLevel: sample.level,
        outcome: sample.outcome,
      });
    }
  });

  return {
    state: {
      phase: "active",
      goal: {
        text: "리액트 튜토리얼 완주하기",
        source: "auto-search-llm",
        createdAt: now - INITIAL_WATCH_MS,
      },
      sessionId: SESSION_ID,
      stats: {
        watchMs: INITIAL_WATCH_MS,
        onGoalMs: INITIAL_ON_GOAL_MS,
        driftCount: 2,
        returnedCount: 2,
      },
      lastBand: "on-goal",
      pausedUntil: 0,
    },
    settings: { ...DEFAULT_SETTINGS },
    pausedUntil: 0,
    sessions,
    driftEvents,
    daily: [
      {
        dayStart: startOfDay(now),
        onGoalMs: INITIAL_ON_GOAL_MS,
        borderlineMs: INITIAL_WATCH_MS - INITIAL_ON_GOAL_MS,
        driftMs: 0,
      },
    ],
  };
}

/** mock → 실구현 교체 시 이 파일만 사라지면 되도록, 모든 상태를 클로저 안에 둔다. */
export function createMockDataSource(): TtokbaroDataSource & { demo: MockDemoControls } {
  let snapshot = buildSeedSnapshot(Date.now());
  const snapshotListeners = new Set<(s: DataSourceSnapshot) => void>();
  const uiListeners = new Set<(e: UiEvent) => void>();

  const internals = {
    /** 데모 시계 — 생성 약 2초 뒤 첫 이탈(→ L1 1회)이 오도록 68에서 시작 */
    tick: 68,
    startedAt: Date.now() - INITIAL_WATCH_MS,
    inDrift: false,
    currentDriftMs: 0,
    maxDriftMs: 0,
    l1Fired: false,
    video: ON_GOAL_VIDEO,
    keepQuietUntil: 0,
  };

  function commit(partial: Partial<DataSourceSnapshot>): void {
    snapshot = { ...snapshot, ...partial };
    const current = snapshot;
    snapshotListeners.forEach((l) => l(current));
  }

  function emitUi(event: UiEvent): void {
    uiListeners.forEach((h) => h(event));
  }

  /** 경고 발화 + 이탈 로그 기록 (outcome은 respondWarning에서 확정) */
  function fireWarning(level: WarningLevel): void {
    const now = Date.now();
    const score = level === 2 ? 42 : 12;
    const band = level === 2 ? ("borderline" as const) : ("drift" as const);
    const goalText = snapshot.state.goal?.text ?? "";
    const driftEvent: DriftEvent = {
      sessionId: snapshot.state.sessionId ?? SESSION_ID,
      at: now,
      videoId: internals.video.videoId,
      videoTitle: internals.video.title,
      channel: internals.video.channel,
      score,
      warningLevel: level,
      outcome: "open",
    };
    commit({ driftEvents: [...snapshot.driftEvents, driftEvent] });
    emitUi({
      type: "show-warning",
      payload: {
        level,
        goal: goalText,
        overrideDelaySec: L3_OVERRIDE_DELAY_SEC,
        assessment: {
          score,
          band,
          reasons: ["추천 체인 2회", "자동재생으로 진입"],
          videoId: internals.video.videoId,
        },
      },
      video: { title: internals.video.title, channel: internals.video.channel },
    });
  }

  function setGoalInternal(text: string, source: GoalSource): void {
    const trimmed = text.trim().slice(0, GOAL_MAX_LEN);
    if (!trimmed) return;
    const now = Date.now();
    const wasInactive = snapshot.state.phase !== "active";
    commit({
      state: {
        ...snapshot.state,
        phase: "active",
        goal: { text: trimmed, source, createdAt: now },
        sessionId: snapshot.state.sessionId ?? `demo-${now}`,
        stats: wasInactive
          ? { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 }
          : snapshot.state.stats,
        lastBand: wasInactive ? null : snapshot.state.lastBand,
      },
    });
  }

  function resolveOpenDriftEvent(outcome: DriftEvent["outcome"]): void {
    const events = [...snapshot.driftEvents];
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].warningLevel !== null && events[i].outcome === "open") {
        events[i] = { ...events[i], outcome };
        break;
      }
    }
    commit({ driftEvents: events });
  }

  function tick1s(): void {
    const now = Date.now();
    if (snapshot.pausedUntil > now) return;
    if (snapshot.state.phase !== "active") return;

    const band = bandForTick(internals.tick++);
    const prev = snapshot.state.stats;
    const stats = { ...prev, watchMs: prev.watchMs + 1000 };
    const daily = addToToday(snapshot.daily, band, 1000);
    let fireL1 = false;

    if (band === "on-goal") {
      stats.onGoalMs = prev.onGoalMs + 1000;
      if (internals.inDrift) {
        // 이탈 → 복귀
        stats.returnedCount += 1;
        internals.inDrift = false;
        internals.currentDriftMs = 0;
        internals.video = ON_GOAL_VIDEO;
        resolveOpenDriftEvent("returned");
      }
    } else if (band === "borderline") {
      if (!internals.inDrift) internals.video = ON_GOAL_VIDEO;
    } else {
      internals.currentDriftMs += 1000;
      internals.maxDriftMs = Math.max(internals.maxDriftMs, internals.currentDriftMs);
      if (!internals.inDrift) {
        internals.inDrift = true;
        stats.driftCount += 1;
        internals.video = DRIFT_VIDEO;
        if (!internals.l1Fired && now > internals.keepQuietUntil) {
          internals.l1Fired = true;
          fireL1 = true;
        }
      }
    }

    commit({ state: { ...snapshot.state, stats, lastBand: band }, daily });
    if (fireL1) fireWarning(1);
  }

  const timer = window.setInterval(tick1s, 1000);

  const demo: MockDemoControls = {
    triggerWarning(level) {
      fireWarning(level);
    },
    endSession(by = "user") {
      const st = snapshot.state;
      if (st.phase === "active" && st.stats.watchMs > 0) {
        const log: SessionLog = {
          sessionId: st.sessionId ?? SESSION_ID,
          goal: st.goal?.text ?? "(목적 없음)",
          goalSource: st.goal?.source ?? "none",
          startedAt: internals.startedAt,
          endedAt: Date.now(),
          watchMs: st.stats.watchMs,
          onGoalMs: st.stats.onGoalMs,
          driftCount: st.stats.driftCount,
          returnedCount: st.stats.returnedCount,
          maxDriftMs: internals.maxDriftMs,
        };
        commit({
          sessions: [log, ...snapshot.sessions],
          state: { ...st, phase: "idle", goal: null, sessionId: null, stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 }, lastBand: null },
        });
        emitUi({ type: "session-ended", log });
      } else {
        commit({
          state: { ...st, phase: "idle", lastBand: null },
        });
      }
      void by;
    },
    setPhase(phase) {
      const now = Date.now();
      if (phase === "active") {
        internals.startedAt = now;
        internals.inDrift = false;
        internals.currentDriftMs = 0;
        internals.maxDriftMs = 0;
        internals.l1Fired = false;
        internals.video = ON_GOAL_VIDEO;
        commit({
          state: {
            ...snapshot.state,
            phase: "active",
            goal: snapshot.state.goal ?? {
              text: "리액트 튜토리얼 완주하기",
              source: "auto-search-llm",
              createdAt: now,
            },
            sessionId: snapshot.state.sessionId ?? `demo-${now}`,
            stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
            lastBand: null,
          },
        });
      } else {
        commit({
          state: {
            ...snapshot.state,
            phase,
            goal: null,
            sessionId: null,
            stats: { watchMs: 0, onGoalMs: 0, driftCount: 0, returnedCount: 0 },
            lastBand: null,
          },
        });
      }
    },
    showOnboarding() {
      emitUi({ type: "request-onboarding" });
    },
    simulateSearch(query) {
      const source: GoalSource = snapshot.settings.llmNormalize ? "auto-search-llm" : "auto-search-raw";
      setGoalInternal(query, source);
    },
    destroy() {
      window.clearInterval(timer);
      snapshotListeners.clear();
      uiListeners.clear();
    },
  };

  return {
    demo,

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
      setGoalInternal(text, source);
    },

    endSession(by) {
      demo.endSession(by);
    },

    pause10min() {
      commit({ pausedUntil: Date.now() + PAUSE_10MIN_MS });
    },

    resume() {
      commit({ pausedUntil: 0 });
    },

    updateSettings(patch) {
      commit({
        settings: {
          ...snapshot.settings,
          ...patch,
          widget: { ...snapshot.settings.widget, ...(patch.widget ?? {}) },
          apiKeys: { ...snapshot.settings.apiKeys, ...(patch.apiKeys ?? {}) },
        },
      });
    },

    resetStats() {
      const today = startOfDay(Date.now());
      commit({
        sessions: [],
        driftEvents: [],
        daily: [{ dayStart: today, onGoalMs: 0, borderlineMs: 0, driftMs: 0 }],
      });
    },

    exportCsv() {
      const esc = (v: string) => `"${v.replaceAll('"', '""')}"`;
      const lines: string[] = [];
      lines.push("# 세션 로그 (똑바로)");
      lines.push("sessionId,goal,goalSource,startedAt,endedAt,watchMs,onGoalMs,driftCount,returnedCount,maxDriftMs");
      for (const l of [...snapshot.sessions].sort((a, b) => b.startedAt - a.startedAt)) {
        lines.push(
          [
            l.sessionId,
            esc(l.goal),
            l.goalSource,
            new Date(l.startedAt).toISOString(),
            l.endedAt ? new Date(l.endedAt).toISOString() : "",
            l.watchMs,
            l.onGoalMs,
            l.driftCount,
            l.returnedCount,
            l.maxDriftMs,
          ].join(","),
        );
      }
      lines.push("");
      lines.push("# 이탈 로그 (똑바로)");
      lines.push("sessionId,at,videoId,videoTitle,channel,score,warningLevel,outcome");
      for (const e of snapshot.driftEvents) {
        lines.push(
          [
            e.sessionId,
            new Date(e.at).toISOString(),
            e.videoId,
            esc(e.videoTitle),
            esc(e.channel),
            e.score,
            e.warningLevel ?? "",
            e.outcome,
          ].join(","),
        );
      }
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsv(`ttokbaro-logs-${stamp}.csv`, `\uFEFF${lines.join("\n")}`);
    },

    testLlmConnection(provider: LlmProvider, key: string, _model?: string) {
      void provider;
      return new Promise<ConnectionTestResult>((resolve) => {
        window.setTimeout(() => {
          if (!key.trim()) {
            resolve({ ok: false, message: "키가 비어 있어요. 발급 링크에서 만들어 주세요." });
          } else if (key.length < 12) {
            resolve({ ok: false, message: "키 형식이 아닌 것 같아요 — 다시 확인해 주세요." });
          } else {
            resolve({ ok: true, message: "연결 성공! 똑똑이가 확인했어요. (mock)" });
          }
        }, 900);
      });
    },

    showOnboardingAgain() {
      // 데모는 탭 이동이 없으므로 즉시 온보딩을 다시 표시한다 (결과는 항상 기존 탭 경유)
      emitUi({ type: "request-onboarding" });
      return Promise.resolve({ ok: true, openedTab: false });
    },

    completeOnboarding(
      strictness: Strictness,
      llm?: { provider: LlmProvider; apiKey: string; model?: string },
    ) {
      const levels =
        strictness === "basic"
          ? { l1Enabled: true, l2Enabled: false, l3Enabled: false }
          : strictness === "normal"
            ? { l1Enabled: true, l2Enabled: true, l3Enabled: false }
            : { l1Enabled: true, l2Enabled: true, l3Enabled: true };
      commit({
        settings: {
          ...snapshot.settings,
          strictness,
          ...levels,
          ...(llm !== undefined
            ? {
                llmProvider: llm.provider,
                llmModel: llm.model ?? "",
                apiKeys: {
                  ...snapshot.settings.apiKeys,
                  [llm.provider]: llm.apiKey.trim(),
                },
              }
            : {}),
        },
      });
    },

    respondWarning(level, response) {
      if (response === "return-to-goal") {
        internals.inDrift = false;
        internals.currentDriftMs = 0;
        internals.video = ON_GOAL_VIDEO;
        // 사이클을 부합 구간 시작으로 스냅 — 복귀 연출
        internals.tick = Math.ceil(internals.tick / BAND_CYCLE_SEC) * BAND_CYCLE_SEC;
        const st = snapshot.state;
        commit({
          state: { ...st, stats: { ...st.stats, returnedCount: st.stats.returnedCount + 1 }, lastBand: "on-goal" },
        });
        resolveOpenDriftEvent("returned");
        return;
      }
      if (response === "keep-watching") {
        internals.keepQuietUntil = Date.now() + KEEP_WATCHING_EXEMPT_MS;
        resolveOpenDriftEvent("kept-watching");
        return;
      }
      // change-goal — L2 [목적을 '...'로 바꾸기]
      internals.inDrift = false;
      internals.currentDriftMs = 0;
      internals.tick = Math.ceil(internals.tick / BAND_CYCLE_SEC) * BAND_CYCLE_SEC;
      setGoalInternal(internals.video.title, "manual");
      internals.video = ON_GOAL_VIDEO;
      resolveOpenDriftEvent("goal-changed");
      void level;
    },
  };
}
