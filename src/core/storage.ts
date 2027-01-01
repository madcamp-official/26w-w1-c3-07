/**
 * 똑바로 — chrome.storage.local 타입 래퍼 (어댑터 패턴)
 *
 * chrome 전역이 없는 vitest(node) 환경에서 InMemoryStorage를 주입해 테스트한다.
 * 실제 확장에서는 createChromeStorage()를 사용.
 *
 * 제공 기능:
 * - settings 로드(기본값 병합)/부분 업데이트
 * - goal get/set
 * - sessions·driftEvents append(+갱신) 및 LOG_RETENTION_MS(90일) 프루닝
 * - 통계 초기화(clearLogs), 일시정지 해제 시각(pausedUntil)
 */
import {
  DEFAULT_SETTINGS,
  LOG_RETENTION_MS,
  STORAGE_KEYS,
} from "./types";
import type { SettingsPatch } from "./types";

/** 설정 부분 갱신 계약은 core/types.ts가 소유한다 (재수출) */
export type { SettingsPatch };
import type {
  DailyBands,
  DriftEvent,
  Goal,
  GoalSource,
  SessionLog,
  Settings,
  WarningLevel,
} from "./types";

/** chrome.storage.local의 부분 집합 — 테스트에서 InMemoryStorage로 대체 */
export interface StorageLike {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

function cloneValue(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/** 테스트용 인메모리 구현 — 값은 스토리지처럼 복제해 보관(참조 공유 방지) */
export class InMemoryStorage implements StorageLike {
  private readonly data = new Map<string, unknown>();

  constructor(initial: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(initial)) {
      this.data.set(key, cloneValue(value));
    }
  }

  async get(keys: string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (this.data.has(key)) out[key] = cloneValue(this.data.get(key));
    }
    return out;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) {
      this.data.set(key, cloneValue(value));
    }
  }

  async remove(keys: string[]): Promise<void> {
    for (const key of keys) this.data.delete(key);
  }
}

/** 실제 확장용 어댑터 — chrome.storage.local 위임 */
export function createChromeStorage(): StorageLike {
  return {
    get: async (keys) => (await chrome.storage.local.get(keys)) as Record<string, unknown>,
    set: async (items) => {
      await chrome.storage.local.set(items);
    },
    remove: async (keys) => {
      await chrome.storage.local.remove(keys);
    },
  };
}

// ---------- 저장값 파서(손상 데이터 방어) ----------

function isGoalSource(value: unknown): value is GoalSource {
  return value === "auto-search-llm" || value === "auto-search-raw" || value === "manual";
}

function isWarningLevel(value: unknown): value is WarningLevel {
  return value === 1 || value === 2 || value === 3;
}

const DRIFT_OUTCOMES = ["returned", "kept-watching", "goal-changed", "open"] as const;

function isDriftOutcome(value: unknown): value is DriftEvent["outcome"] {
  return (DRIFT_OUTCOMES as readonly string[]).includes(value as string);
}

function parseGoal(raw: unknown): Goal | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.text !== "string" || o.text === "") return null;
  if (!isGoalSource(o.source) || typeof o.createdAt !== "number") return null;
  return {
    text: o.text,
    source: o.source,
    createdAt: o.createdAt,
    ...(typeof o.expiresAt === "number" && Number.isFinite(o.expiresAt)
      ? { expiresAt: o.expiresAt }
      : {}),
  };
}

function parseSessionLog(raw: unknown): SessionLog | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.sessionId !== "string") return null;
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    sessionId: o.sessionId,
    goal: typeof o.goal === "string" ? o.goal : "",
    goalSource: isGoalSource(o.goalSource) ? o.goalSource : "none",
    startedAt: num(o.startedAt),
    endedAt: typeof o.endedAt === "number" ? o.endedAt : null,
    watchMs: num(o.watchMs),
    onGoalMs: num(o.onGoalMs),
    driftCount: num(o.driftCount),
    returnedCount: num(o.returnedCount),
    maxDriftMs: num(o.maxDriftMs),
    ...(typeof o.lastActivityAt === "number" ? { lastActivityAt: o.lastActivityAt } : {}),
  };
}

function parseDriftEvent(raw: unknown): DriftEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.sessionId !== "string" || typeof o.videoId !== "string") return null;
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const str = (value: unknown): string => (typeof value === "string" ? value : "");
  return {
    sessionId: o.sessionId,
    at: num(o.at),
    videoId: o.videoId,
    videoTitle: str(o.videoTitle),
    channel: str(o.channel),
    score: num(o.score),
    warningLevel: isWarningLevel(o.warningLevel) ? o.warningLevel : null,
    outcome: isDriftOutcome(o.outcome) ? o.outcome : "open",
  };
}

/** settings 병합: 저장값 우선, 누락 필드는 기본값(위젯·apiKeys 중첩 객체 포함).
 *  v0.1.1 레거시 `geminiApiKey`는 `apiKeys.gemini`로 마이그레이션한다 (FR-008). */
function mergeSettings(stored: unknown): Settings {
  const raw = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const widget = (typeof raw.widget === "object" && raw.widget !== null ? raw.widget : {}) as Partial<
    Settings["widget"]
  >;
  const apiKeys = (typeof raw.apiKeys === "object" && raw.apiKeys !== null ? raw.apiKeys : {}) as Partial<
    Settings["apiKeys"]
  >;
  const legacyGeminiKey = typeof raw.geminiApiKey === "string" ? raw.geminiApiKey : "";
  const { geminiApiKey: _legacy, ...rest } = raw as Partial<Settings> & Record<string, unknown>;
  void _legacy;
  return {
    ...DEFAULT_SETTINGS,
    ...rest,
    widget: { ...DEFAULT_SETTINGS.widget, ...widget },
    apiKeys: {
      gemini: apiKeys.gemini ?? (legacyGeminiKey !== "" ? legacyGeminiKey : ""),
      openrouter: apiKeys.openrouter ?? "",
      openai: apiKeys.openai ?? "",
      anthropic: apiKeys.anthropic ?? "",
    },
  };
}

/** ts 기준 90일(LOG_RETENTION_MS) 이전 항목 제거 */
function pruneByTime<T>(items: T[], timestampOf: (item: T) => number): T[] {
  const cutoff = Date.now() - LOG_RETENTION_MS;
  return items.filter((item) => timestampOf(item) >= cutoff);
}

/**
 * 타입 안전 스토어. 모든 메서드는 StorageLike 주입 대상이며
 * 세션 매니저(background/session.ts)와 popup/options(background/index.ts)가 공유한다.
 */
export class TtokbaroStore {
  /** SessionManager가 LLM 판정 캐시 등 파생 저장소를 같은 스토리지 위에 만들 수 있게 노출 */
  get backingStorage(): StorageLike {
    return this.storage;
  }

  constructor(private readonly storage: StorageLike) {}

  // ---------- 설정 ----------

  /** 설정 로드. 저장값이 없으면 DEFAULT_SETTINGS를 저장하고 반환(초기화 겸용). */
  async loadSettings(): Promise<Settings> {
    const raw = (await this.storage.get([STORAGE_KEYS.settings]))[STORAGE_KEYS.settings];
    const merged = mergeSettings(raw);
    if (raw === undefined) {
      await this.storage.set({ [STORAGE_KEYS.settings]: merged });
    }
    return merged;
  }

  /** 부분 업데이트 — 병합 후 저장, 병합 결과 반환 */
  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    const current = await this.loadSettings();
    const next = mergeSettings({
      ...current,
      ...patch,
      widget: { ...current.widget, ...(patch.widget ?? {}) },
      apiKeys: { ...current.apiKeys, ...(patch.apiKeys ?? {}) },
    });
    await this.storage.set({ [STORAGE_KEYS.settings]: next });
    return next;
  }

  // ---------- 목적 ----------

  async getGoal(): Promise<Goal | null> {
    const raw = (await this.storage.get([STORAGE_KEYS.goal]))[STORAGE_KEYS.goal];
    return parseGoal(raw);
  }

  async setGoal(goal: Goal | null): Promise<void> {
    await this.storage.set({ [STORAGE_KEYS.goal]: goal });
  }

  // ---------- 세션 로그 (90일 보관) ----------

  async getSessionLogs(): Promise<SessionLog[]> {
    const raw = (await this.storage.get([STORAGE_KEYS.sessions]))[STORAGE_KEYS.sessions];
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => parseSessionLog(item))
      .filter((item): item is SessionLog => item !== null);
  }

  async appendSessionLog(log: SessionLog): Promise<void> {
    const logs = await this.getSessionLogs();
    logs.push(log);
    await this.storage.set({
      [STORAGE_KEYS.sessions]: pruneByTime(logs, (l) => l.endedAt ?? l.startedAt),
    });
  }

  /** 같은 sessionId를 교체(없으면 추가) — 세션 종료·복구 시 사용 */
  async updateSessionLog(log: SessionLog): Promise<void> {
    const logs = await this.getSessionLogs();
    const index = logs.findIndex((item) => item.sessionId === log.sessionId);
    if (index >= 0) logs[index] = log;
    else logs.push(log);
    await this.storage.set({
      [STORAGE_KEYS.sessions]: pruneByTime(logs, (l) => l.endedAt ?? l.startedAt),
    });
  }

  // ---------- 이탈 이벤트 (90일 보관) ----------

  async getDriftEvents(): Promise<DriftEvent[]> {
    const raw = (await this.storage.get([STORAGE_KEYS.driftEvents]))[STORAGE_KEYS.driftEvents];
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => parseDriftEvent(item))
      .filter((item): item is DriftEvent => item !== null);
  }

  async appendDriftEvent(event: DriftEvent): Promise<void> {
    const events = await this.getDriftEvents();
    events.push(event);
    await this.storage.set({
      [STORAGE_KEYS.driftEvents]: pruneByTime(events, (e) => e.at),
    });
  }

  /** (sessionId, at)으로 이벤트 1건을 부분 갱신 — 경고 응답·이탈 종료 시 사용 */
  async updateDriftEvent(
    sessionId: string,
    at: number,
    patch: Partial<DriftEvent>,
  ): Promise<boolean> {
    const events = await this.getDriftEvents();
    const index = events.findIndex((e) => e.sessionId === sessionId && e.at === at);
    if (index < 0) return false;
    events[index] = { ...events[index], ...patch };
    await this.storage.set({ [STORAGE_KEYS.driftEvents]: events });
    return true;
  }

  // ---------- 통계 초기화 / 일시정지 / 일간 집계 ----------

  /** reset-stats: 세션 로그 + 이탈 이벤트 + 일간 3색 집계 삭제 (설정·목적은 유지) — FR-005 */
  async clearLogs(): Promise<void> {
    await this.storage.remove([
      STORAGE_KEYS.sessions,
      STORAGE_KEYS.driftEvents,
      STORAGE_KEYS.dailyBands,
    ]);
  }

  async getPausedUntil(): Promise<number> {
    const raw = (await this.storage.get([STORAGE_KEYS.pausedUntil]))[STORAGE_KEYS.pausedUntil];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  }

  async setPausedUntil(timestamp: number): Promise<void> {
    await this.storage.set({ [STORAGE_KEYS.pausedUntil]: timestamp });
  }

  // ---------- 일간 3색 집계 (watch-tick band 누적 — background가 기록, UI가 구독) ----------

  async getDailyBands(): Promise<DailyBands[]> {
    const raw = (await this.storage.get([STORAGE_KEYS.dailyBands]))[STORAGE_KEYS.dailyBands];
    if (!Array.isArray(raw)) return [];
    const bands = raw
      .map((item): DailyBands | null => {
        if (typeof item !== "object" || item === null) return null;
        const o = item as Record<string, unknown>;
        const num = (value: unknown): number =>
          typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
        if (typeof o.dayStart !== "number" || !Number.isFinite(o.dayStart)) return null;
        return {
          dayStart: o.dayStart,
          onGoalMs: num(o.onGoalMs),
          borderlineMs: num(o.borderlineMs),
          driftMs: num(o.driftMs),
        };
      })
      .filter((item): item is DailyBands => item !== null)
      .sort((a, b) => a.dayStart - b.dayStart);
    return bands;
  }

  /** dayStart 오름차순 저장 — 최대 14일 보관(주간 리포트 7일 + 여유) */
  async setDailyBands(bands: DailyBands[]): Promise<void> {
    const pruned = [...bands]
      .sort((a, b) => a.dayStart - b.dayStart)
      .slice(-14);
    await this.storage.set({ [STORAGE_KEYS.dailyBands]: pruned });
  }

  // ---------- 채널 경고 면제 (FR-004 · v0.1.4 — 세션 경계·SW 재시작에도 유지) ----------

  /** 만료분을 정리해 {채널키: 만료 epoch ms} 반환 (기본 현재 시각 기준) */
  async getChannelExemptions(now: number = Date.now()): Promise<Record<string, number>> {
    const raw = (await this.storage.get([STORAGE_KEYS.channelExemptions]))[STORAGE_KEYS.channelExemptions];
    if (typeof raw !== "object" || raw === null) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value) && value > now) out[key] = value;
    }
    return out;
  }

  async setChannelExemptions(map: Record<string, number>): Promise<void> {
    await this.storage.set({ [STORAGE_KEYS.channelExemptions]: map });
  }
}
