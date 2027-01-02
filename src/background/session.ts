/**
 * 똑바로 — SessionManager (background 세션·상태 엔진)
 *
 * ContentMessage 전체를 처리한다.
 * - search-detected → normalizeGoal → 목적 갱신 → goal-normalized·state-changed 브로드캐스트 (FR-002)
 * - video-changed → assessRelevance → drift-assessment-result 응답 (FR-003)
 * - watch-tick → watchMs·onGoalMs 누적 (FR-005)
 * - drift-started/ended·warning-response → DriftEvent 기록, keep-watching 시 해당 채널 30분 면제 (FR-004).
 *   v0.1.5 — 면제는 경고 '표시'만 억제한다: 판정·시간 집계·연속 이탈 계산은 엔진 판정을 그대로 따른다.
 * - 세션 라이프사이클: 목적이 설정된 순간에 시작(setGoal), session-end(탭 pagehide 포함) 또는 30분
 *   무활동(다음 활동 시점 역산)으로 종료 → SessionLog 기록 (FR-005).
 *   v0.1.5 — 목적 없는 구간은 세션이 아니다: watchingNoGoal 표지만 남겨 위젯에 no-goal phase를
 *   보여주고 시청 시간·로그·일간 집계는 전부 하지 않는다(유령 세션 방지).
 * - Strictness별 경고 레벨: basic=L1 / normal=L1(반복 시 L2) / strict=L2(반복 시 L3) (FR-004)
 * - L1 빈도 제한: 세션 첫 이탈 1회 + warningCooldownMs 냉각 (FR-003)
 *
 * 서비스 워커 재시작 복구: init()에서 endedAt === null인 로그를 찾아
 * 최근(무활동 창 이내) 세션 1개는 이어서 인수하고, 나머지는 무활동 상한으로 종료 처리한다.
 */
import { DEFAULT_SETTINGS, GOAL_TTL_MS, L3_OVERRIDE_DELAY_SEC, SESSION_INACTIVITY_MS } from "../core/types";
import type {
  BackgroundMessage,
  ContentMessage,
  DailyBands,
  DriftAssessment,
  DriftEvent,
  Goal,
  RuntimeState,
  SessionLog,
  Settings,
  Strictness,
  VideoSignal,
  WarningLevel,
  WarningResponse,
} from "../core/types";
import { assessRelevance, normalizeChannelName } from "../core/relevance";
import type { ActionSignals } from "../core/relevance";
import { normalizeGoal, truncateGoal } from "../core/normalizer";
import { activeLlmConfig } from "../core/llm";
import type { LlmClientConfig } from "../core/llm";
import {
  LLM_DAILY_BUDGET,
  LlmRelevanceStore,
  classifyRelevance,
  verdictCacheKey,
  verdictToAssessment,
} from "../core/llmRelevance";
import type { LlmVerdict } from "../core/llmRelevance";
import type { SettingsPatch, TtokbaroStore } from "../core/storage";

/** content script ↔ background long-lived 포트 이름 */
export const CONTENT_PORT_NAME = "ttokbaro-content";

/** FR-004: [계속 보기] 선택 시 해당 채널 경고 면제 시간 */
const CHANNEL_EXEMPT_MS = 30 * 60 * 1000;

/** FR-003: 목적 관련 검색 후 이 시간 안에 유입된 영상은 '검색 직후'(+10) 보정 */
const SEARCH_FRESH_MS = 15 * 60 * 1000;

/** 일간 3색 누적 저장 주기 — watch-tick(1초)마다 쓰지 않고 이 주기로 배치 저장 */
const DAILY_PERSIST_MS = 5 * 1000;

/** 세션 로그 저장 주기 — watchMs·lastActivityAt 진행상황을 이 주기로 저장(크래시 손실 최소화) */
const SESSION_LOG_PERSIST_MS = 60 * 1000;

/** 당일 0시 (local) epoch ms — UI(src/ui/format.ts)와 동일한 일 단위 경계 */
function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 탭 제목 폴백으로만 남은 제목 (F-5 + v0.1.3 확장) —
 * "(616) YouTube" 형태와 "(N) …" 알림 카운트 접두 전반(스테일 탭 제목 오염)을 판정 보류한다.
 */
const TAB_TITLE_FALLBACK = /^(?:\(\d+\)\s*YouTube|\(\d+\)\s)/;

/**
 * 영상 신호가 로그 기록에 충분한지 판정 (F-5).
 * 제목·채널 수집이 실패한 세션(폴백 제목·빈 채널)은 이탈로 확정하지 않고 판정 보류(fail-open)한다.
 */
export function isSignalReliable(signal: VideoSignal | null): signal is VideoSignal {
  if (signal === null) return false;
  if (signal.title === "" || signal.channel === "") return false;
  return !TAB_TITLE_FALLBACK.test(signal.title);
}

/** 목적이 지금 시점에 복원 가능한가 — 스탬프가 없으면(활성 목적) 항상 참 (FR-002 TTL) */
export function isGoalRestorable(goal: Goal, now: number): boolean {
  return goal.expiresAt === undefined || goal.expiresAt > now;
}

const WARNING_OUTCOMES: Record<WarningResponse, DriftEvent["outcome"]> = {
  "return-to-goal": "returned",
  "keep-watching": "kept-watching",
  "change-goal": "goal-changed",
};

const CONTENT_MESSAGE_TYPES = [
  "search-detected",
  "video-changed",
  "watch-tick",
  "drift-started",
  "drift-ended",
  "warning-response",
  "goal-set",
  "session-end",
  "pause-toggle",
  "get-state",
  "get-settings",
] as const;

/** unknown → ContentMessage 가드 (type 필드만 검증 — 세부 필드는 계약 신뢰) */
export function asContentMessage(raw: unknown): ContentMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  if (typeof type !== "string") return null;
  if (!(CONTENT_MESSAGE_TYPES as readonly string[]).includes(type)) return null;
  return raw as ContentMessage;
}

type MsgOf<T extends ContentMessage["type"]> = Extract<ContentMessage, { type: T }>;

export interface SessionManagerDeps {
  now?: () => number;
  normalizeQuery?: (
    query: string,
    settings: Settings,
  ) => Promise<{ text: string; source: "auto-search-llm" | "auto-search-raw" }>;
  newId?: () => string;
  /** 경계 케이스 LLM 의미 판정 (FR-010) — 테스트 주입용. 기본은 core/llmRelevance.classifyRelevance */
  classifyRelevance?: (
    signal: VideoSignal,
    goal: Goal,
    cfg: LlmClientConfig,
  ) => Promise<Pick<LlmVerdict, "band" | "reason"> | null>;
  /** 판정 캐시·일일 예산 저장소 — 기본은 TtokbaroStore와 같은 스토리지를 공유해 생성 */
  llmStore?: LlmRelevanceStore;
}

interface ActiveSession {
  sessionId: string;
  startedAt: number;
  lastActivityAt: number;
  watchMs: number;
  onGoalMs: number;
  driftCount: number;
  returnedCount: number;
  maxDriftMs: number;
}

/** 진행 중인 이탈 에피소드(eventAt은 저장된 DriftEvent 갱신용 키) */
interface OpenDrift {
  startedAt: number;
  eventAt: number;
  returnedCounted: boolean;
}

/**
 * Strictness별 경고 레벨 (FR-004):
 * basic = 항상 L1 / normal = L1(반복 이탈 시 L2) / strict = L2(반복 이탈 시 L3)
 */
export function decideWarningLevel(strictness: Strictness, repeat: boolean): WarningLevel {
  if (strictness === "basic") return 1;
  if (strictness === "normal") return repeat ? 2 : 1;
  return repeat ? 3 : 2;
}

/**
 * v0.1.4 — 설정의 "L1·L2·L3 사용" 체크박스를 경고 발화에 반영한다 (feedback-3 · Notion #4).
 * 꺼진 레벨로 계산된 경고는 표시하지 않는다(이탈 로그·드리프트 카운트는 유지).
 */
export function isWarningLevelEnabled(settings: Settings, level: WarningLevel): boolean {
  if (level === 1) return settings.l1Enabled;
  if (level === 2) return settings.l2Enabled;
  return settings.l3Enabled;
}

export class SessionManager {
  private settings: Settings = DEFAULT_SETTINGS;
  private goal: Goal | null = null;
  private session: ActiveSession | null = null;
  private drift: OpenDrift | null = null;
  private lastBand: DriftAssessment["band"] | null = null;
  private lastSignal: VideoSignal | null = null;
  /** 마지막 on-goal 이후 연속 부합·이탈 영상 수(drift/borderline) — "반복" 판정용 */
  private nonGoalStreak = 0;
  private lastL1At: number | null = null;
  private lastSearchAt: number | null = null;
  /**
   * 콘텐츠별 일시정지 표시 — L3 게이트를 띄운 포트의 키 집합 (v0.1.5, feedback-4 후속).
   * v0.1.4까지의 pausedByContent 불린은 게이트 중 새로고침하면 해제 신호(pause-toggle false)를
   * 못 받아 판정·경고가 영구 무음 정지하는 결함이 있었다. 포트 단절 시 releaseContentPause로 회수한다.
   */
  private readonly contentPauses = new Set<string>();
  /**
   * 목적 없이 시청 중인 구간 표시 (v0.1.5) — 세션이 아니라 위젯 no-goal pill의 존재 마커다.
   * 이 구간에는 시청 시간·로그·일간 집계를 전부 하지 않는다(세션 = 목적이 설정된 순간부터).
   */
  private watchingNoGoal = false;
  /** 확장 일시정지 해제 시각 캐시 — RuntimeState.pausedUntil 표시용(판정 판단은 항상 스토리지에서 재조회) */
  private pausedUntil = 0;
  /** 일간 3색(부합/경계/이탈) 누적 — watch-tick의 band를 하루 단위로 모은다 (DAILY_PERSIST_MS 배치 저장) */
  private dailyBands: DailyBands[] = [];
  private lastDailyPersistAt = 0;
  /** 세션 로그 진행 저장 시각 (SESSION_LOG_PERSIST_MS 스로틀) */
  private lastSessionLogPersistAt = 0;
  /**
   * 판정 대기 중(band=null) watch-tick의 시청시간 — v0.1.4(feedback-3).
   * 새 영상 재생 직후~판정(drift-assessment-result) 도착 전 틱을 즉시 비부합으로
   * 세면 부합률 게이지가 100%가 아닌 값(예: 86%)부터 시작한다. 판정 확정 시점에
   * 해당 영상의 대기분을 확정 band로 소급 귀속한다.
   */
  private pendingWatchMs = 0;
  private pendingWatchVideoId: string | null = null;
  private readonly channelExemptUntil = new Map<string, number>();
  /** init() 1회 보장 — 초기 메시지가 기본 설정으로 판정되는 것을 막는다 (F-4) */
  private initPromise: Promise<void> | null = null;
  private readonly now: () => number;
  private readonly normalizeQuery: (
    query: string,
    settings: Settings,
  ) => Promise<{ text: string; source: "auto-search-llm" | "auto-search-raw" }>;
  private readonly newId: () => string;
  /** 경계 케이스 LLM 의미 판정 (FR-010) */
  private readonly classify: (
    signal: VideoSignal,
    goal: Goal,
    cfg: LlmClientConfig,
  ) => Promise<Pick<LlmVerdict, "band" | "reason"> | null>;
  /** LLM 판정 캐시·일일 예산 (FR-010) */
  private readonly llmStore: LlmRelevanceStore;

  constructor(
    private readonly store: TtokbaroStore,
    private readonly broadcast: (msg: BackgroundMessage) => void,
    deps: SessionManagerDeps = {},
  ) {
    this.now = deps.now ?? Date.now;
    this.normalizeQuery = deps.normalizeQuery ?? normalizeGoal;
    this.newId = deps.newId ?? ((): string => crypto.randomUUID());
    this.classify = deps.classifyRelevance ?? classifyRelevance;
    this.llmStore = deps.llmStore ?? new LlmRelevanceStore(store.backingStorage);
  }

  /** 서비스 워커 기동 시 1회 — 설정/목적/일시정지/일간 집계 로드 + 미종료 세션 복구.
   *  handleMessage는 init 완료를 기다렸다 처리한다(F-4 — 저장된 최신 settings로 첫 판정). */
  async init(): Promise<void> {
    if (this.initPromise === null) this.initPromise = this.doInit();
    await this.initPromise;
  }

  private async doInit(): Promise<void> {
    this.watchingNoGoal = false; // SW 재시작 직후는 활동이 없다 — 목적 없음 표시도 없다
    this.settings = await this.store.loadSettings();
    this.goal = await this.store.getGoal();
    // FR-002(v0.1.3) — TTL 만료된 목적은 복원하지 않고 지운다 (새로고침·재방문 복원의 반대 급부)
    if (this.goal !== null && !isGoalRestorable(this.goal, this.now())) {
      this.goal = null;
      await this.store.setGoal(null);
    }
    this.pausedUntil = await this.store.getPausedUntil();
    this.dailyBands = await this.store.getDailyBands();
    // v0.1.4 — 채널 면제는 세션 경계·SW 재시작에도 유지된다(스토리지 로드, 만료분은 프린) (FR-004)
    for (const [key, until] of Object.entries(await this.store.getChannelExemptions(this.now()))) {
      this.channelExemptUntil.set(key, until);
    }

    const open = (await this.store.getSessionLogs())
      .filter((log) => log.endedAt === null)
      .sort((a, b) => b.startedAt - a.startedAt);
    let adopted = false;
    for (const log of open) {
      if (!adopted && this.now() - log.startedAt < SESSION_INACTIVITY_MS) {
        // 최근 세션(SW 재시작 등) 인수 — lastActivityAt이 기록돼 있으면 정확한 역산 종료가 가능하다
        adopted = true;
        this.session = {
          sessionId: log.sessionId,
          startedAt: log.startedAt,
          lastActivityAt: log.lastActivityAt ?? this.now(),
          watchMs: log.watchMs,
          onGoalMs: log.onGoalMs,
          driftCount: log.driftCount,
          returnedCount: log.returnedCount,
          maxDriftMs: log.maxDriftMs,
        };
      } else {
        // 오래 끊긴 세션은 무활동 상한(30분)을 가정해 종료 처리 (FR-005 예외)
        await this.store.updateSessionLog({ ...log, endedAt: log.startedAt + SESSION_INACTIVITY_MS });
      }
    }
  }

  /** ContentMessage 라우팅. reply는 요청 포트로의 응답(drift-assessment-result 등).
   *  senderKey는 보낸 콘텐츠 포트의 고유 키(pause-toggle 귀속 대상) — 미지정 시 익명 키로 처리한다. */
  async handleMessage(
    msg: ContentMessage,
    reply: (msg: BackgroundMessage) => void,
    senderKey?: string,
  ): Promise<void> {
    // F-4 — SW 기동 직후 초기 메시지가 기본 설정(basic)으로 판정되는 경주를 막는다
    if (this.initPromise !== null) await this.initPromise;
    switch (msg.type) {
      case "search-detected":
        return this.onSearchDetected(msg);
      case "video-changed":
        return this.onVideoChanged(msg, reply);
      case "watch-tick":
        return this.onWatchTick(msg);
      case "drift-started":
        return this.onDriftStarted(msg);
      case "drift-ended":
        return this.onDriftEnded(msg);
      case "warning-response":
        return this.onWarningResponse(msg);
      case "goal-set":
        return this.onGoalSet(msg);
      case "session-end":
        // 활동으로 간주하지 않는다(무활동 종료 판정을 방해하지 않음)
        return this.endSession(msg.by);
      case "pause-toggle": {
        // content가 띄운 전체화면 게이트(L3) 등에서 재생을 멈췄음을 알린다 — 새 경고 발화를 멈춘다.
        // v0.1.5 — 어느 콘텐츠(포트)가 일시정지했는지 키로 추적한다. 게이트 중 새로고침하면
        // 해제 신호(pause-toggle false)를 못 받으므로 background가 포트 단절에서 회수한다(A4).
        // 함께 pausedUntil 캐시를 재조회해 popup의 resume() 등 외부 변경도 상태에 반영한다.
        const key = senderKey ?? "__anon__";
        if (msg.paused) this.contentPauses.add(key);
        else this.contentPauses.delete(key);
        await this.refreshPausedUntil();
        return;
      }
      case "get-state":
        reply({ type: "state-changed", state: this.buildState() });
        return;
      case "get-settings":
        reply({ type: "settings-changed", settings: this.settings });
        return;
    }
  }

  /** popup/options의 settings-update 반영 (patch 없으면 저장값 재로드) */
  async applySettings(patch?: SettingsPatch): Promise<Settings> {
    this.settings = patch
      ? await this.store.updateSettings(patch)
      : await this.store.loadSettings();
    this.broadcast({ type: "settings-changed", settings: this.settings });
    this.broadcast({ type: "state-changed", state: this.buildState() });
    return this.settings;
  }

  /** popup [10분 일시정지] — 저장 + 캐시 갱신 + 상태 브로드캐스트 */
  async pauseUntil(timestamp: number): Promise<void> {
    this.pausedUntil = timestamp;
    await this.store.setPausedUntil(timestamp);
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  /** 스토리지의 pausedUntil 재조회(popup resume 등 외부 변경 반영) + 상태 브로드캐스트 */
  async refreshPausedUntil(): Promise<void> {
    this.pausedUntil = await this.store.getPausedUntil();
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  /** 세션 종료 (by: content session-end / popup session-end / 무활동 역산)
   *  v0.1.4 — 사용자가 명시적으로 종료한 세션은 목적·위젯 위치까지 초기화한다.
   *  v0.1.5 — 진행 세션이 없어도 '목적 없음' 표시(watchingNoGoal)는 종료 대상이다: 사용자 종료와
   *  탭 닫힘은 표시를 꺼 phase를 idle로 되돌린다(재생 지속 중에 유령 세션이 남지 않게). */
  async endSession(by: "tab-close" | "user" | "inactivity"): Promise<void> {
    if (this.session === null) {
      // 진행 세션은 없지만 TTL 복원 목적이 남아 있을 수 있다 — 명시적 종료면 함께 정리한다
      if (by === "user") await this.clearGoalAndWidgetPosition();
      if (by !== "inactivity" && this.watchingNoGoal) {
        this.watchingNoGoal = false;
        this.broadcast({ type: "state-changed", state: this.buildState() });
      }
      return;
    }
    const endedAt = by === "inactivity" ? this.session.lastActivityAt : this.now();
    await this.closeSession(endedAt, by);
  }

  /**
   * 통계 초기화 (FR-005) — 저장 로그·이탈 이벤트·일간 집계는 storage.clearLogs()가 지운다.
   * 여기서는 메모리 상태를 맞춘다: 일간 3색 누적 비우기(재플러시 방지) + 진행 세션 통계 0.
   * 세션 자체·목적·설정·채널 면제·L1 냉각은 유지 — 위젯·동작의 연속성을 해치지 않는다.
   * 진행 세션의 저장 로그도 삭제되므로 이후 flush 시 같은 sessionId로 다시 기록된다.
   */
  async resetStats(): Promise<void> {
    this.dailyBands = [];
    this.lastDailyPersistAt = 0;
    this.lastBand = null;
    this.drift = null;
    this.pendingWatchMs = 0;
    this.pendingWatchVideoId = null;
    if (this.session !== null) {
      this.session = {
        ...this.session,
        watchMs: 0,
        onGoalMs: 0,
        driftCount: 0,
        returnedCount: 0,
        maxDriftMs: 0,
      };
      // 이미 삭제된 진행 로그와 달라진 카운터를 다음 flush에서 올바르게 다시 쓰게 한다
      this.lastSessionLogPersistAt = 0;
    }
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  getState(): RuntimeState {
    return this.buildState();
  }

  // ---------- 세션 라이프사이클 ----------

  /** 모든 활동의 공통 전치 처리: 무활동 종료(역산) + 필요 시 세션 시작.
   *  v0.1.5 — 세션은 목적이 있을 때만 연다. 목적 없는 활동은 watchingNoGoal 표지만 켠다
   *  (false→true 전환에 1회 상태 방송 — 위젯이 no-goal pill을 띄운다). */
  private async touch(): Promise<void> {
    const t = this.now();
    if (this.session !== null && t - this.session.lastActivityAt >= SESSION_INACTIVITY_MS) {
      await this.closeSession(this.session.lastActivityAt, "inactivity");
    }
    if (this.session === null) {
      if (this.goal !== null) {
        await this.openSession(t);
      } else {
        if (!this.watchingNoGoal) {
          this.watchingNoGoal = true;
          this.broadcast({ type: "state-changed", state: this.buildState() });
        }
      }
    } else {
      this.session.lastActivityAt = t;
    }
  }

  private async openSession(startedAt: number): Promise<void> {
    // FR-002(v0.1.3) — TTL이 지난 복원 목적은 채택하지 않고 버린다.
    // 살아 있는 복원 목적을 채택하면 만료 스탬프를 지운다(활성 목적에는 만료가 없다 —
    // 다음 종료 때 종료 시점 기준 새 TTL이 찍힌다).
    if (this.goal !== null && this.goal.expiresAt !== undefined) {
      if (isGoalRestorable(this.goal, startedAt)) {
        const { expiresAt: _stamp, ...active } = this.goal;
        void _stamp;
        this.goal = active;
        await this.store.setGoal(this.goal);
      } else {
        this.goal = null;
        await this.store.setGoal(null);
      }
    }
    this.session = {
      sessionId: this.newId(),
      startedAt,
      lastActivityAt: startedAt,
      watchMs: 0,
      onGoalMs: 0,
      driftCount: 0,
      returnedCount: 0,
      maxDriftMs: 0,
    };
    this.drift = null;
    this.lastBand = null;
    this.nonGoalStreak = 0;
    this.lastL1At = null;
    // v0.1.5 — lastSearchAt는 여기서 리셋하지 않는다: setGoal 경유로 세션이 열릴 때는
    // 같은 검색의 '검색 직후' 컨텍스트가 살아 있어야 하고, 그 외 경로(touch 복원·무활동
    // 롤오버)는 closeSession이 이미 세션 범위 컨텍스트를 정리했다.
    this.watchingNoGoal = false; // 목적이 생긴 순간이므로 no-goal 표시는 해제
    this.lastSessionLogPersistAt = startedAt;
    this.pendingWatchMs = 0;
    this.pendingWatchVideoId = null;
    await this.store.appendSessionLog(this.snapshotLog(this.session, null));
  }

  /** v0.1.4 — 사용자 명시적 종료 시 목적·위젯 위치를 완전 초기화 (feedback-3) */
  private async clearGoalAndWidgetPosition(): Promise<void> {
    this.goal = null;
    await this.store.setGoal(null);
    if (this.settings.widget.position != null) {
      await this.applySettings({ widget: { position: null } });
    }
  }

  private async closeSession(
    endedAt: number,
    by: "tab-close" | "user" | "inactivity" = "tab-close",
  ): Promise<void> {
    const session = this.session;
    if (session === null) return;
    if (this.drift !== null) {
      // 세션 종료 시점에 이탈 중이었던 경우 — 최장 이탈만 반영(이벤트 outcome은 "open" 유지)
      session.maxDriftMs = Math.max(session.maxDriftMs, Math.max(0, endedAt - this.drift.startedAt));
      this.drift = null;
    }
    this.session = null;
    this.lastBand = null;
    this.nonGoalStreak = 0;
    this.lastL1At = null;
    this.lastSearchAt = null;
    this.watchingNoGoal = false;
    this.pendingWatchMs = 0;
    this.pendingWatchVideoId = null;
    await this.store.updateSessionLog(this.snapshotLog(session, endedAt));
    await this.flushDailyBands();
    // FR-002(v0.1.3) — 세션이 끝나도 목적을 지우지 않고 종료+GOAL_TTL_MS의 복원 만료 시각을
    // 찍어 보존한다(메모리·스토리지 동일 사본 — phase는 idle이라 위젯은 숨겨진다).
    // TTL 안에 재방문(새로고침·탭 재오픈)하면 openSession이 목적을 그대로 복원하고,
    // 만료됐으면 버린다. SW 재시작은 doInit이 같은 판정을 한다.
    // v0.1.4(feedback-3) — 단, 사용자가 [세션 종료]로 명시적으로 닫은 경우는 예외:
    // 목적을 비우고 위젯 위치도 초기화한다(재방문 시 낡은 목적이 배너로 부활하는 문제).
    if (by === "user") {
      await this.clearGoalAndWidgetPosition();
    } else if (this.goal !== null) {
      this.goal = { ...this.goal, expiresAt: endedAt + GOAL_TTL_MS };
      await this.store.setGoal(this.goal);
    }
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private snapshotLog(session: ActiveSession, endedAt: number | null): SessionLog {
    return {
      sessionId: session.sessionId,
      goal: this.goal?.text ?? "",
      goalSource: this.goal?.source ?? "none",
      startedAt: session.startedAt,
      endedAt,
      watchMs: session.watchMs,
      onGoalMs: session.onGoalMs,
      driftCount: session.driftCount,
      returnedCount: session.returnedCount,
      maxDriftMs: session.maxDriftMs,
      lastActivityAt: session.lastActivityAt,
    };
  }

  private async flushSessionLog(): Promise<void> {
    if (this.session !== null) {
      await this.store.updateSessionLog(this.snapshotLog(this.session, null));
    }
  }

  // ---------- 메시지 처리 ----------

  private async onSearchDetected(msg: MsgOf<"search-detected">): Promise<void> {
    await this.touch();
    const query = msg.query.trim();
    if (!this.settings.autoGoalFromSearch || query === "") {
      // v0.1.5 — 목적 자동 설정이 꺼져 있어도 검색 자체는 '검색 직후' 컨텍스트가 된다
      this.lastSearchAt = this.now();
      return;
    }
    const normalized = await this.normalizeQuery(query, this.settings);
    // v0.1.5 — setGoal이 세션을 열고 openSession이 세션 범위 검색 컨텍스트를 리셋하므로,
    // 검색 직후(freshSearch) 기록은 목적 설정(세션 시작) 이후에 찍는다.
    this.lastSearchAt = this.now();
    if (normalized.text === "") return;
    await this.setGoal(
      { text: normalized.text, source: normalized.source, createdAt: this.now() },
      true,
    );
  }

  private async onVideoChanged(
    msg: MsgOf<"video-changed">,
    reply: (msg: BackgroundMessage) => void,
  ): Promise<void> {
    await this.touch();
    this.lastSignal = msg.signal;
    if (this.goal === null) return; // FR-003: 목적 미설정 시 판정하지 않음
    if (await this.isPaused()) return;

    const t = this.now();

    // content가 수집한 행동 신호(video-changed.action)를 사용하고, 전달되지 않은 신호는
    // background가 유추해 보완한다. freshSearch는 content의 60초 플래그 또는
    // background의 15분 유추(SEARCH_FRESH_MS) 중 하나라도 참이면 +10 보정.
    const action: ActionSignals = {
      recommendChain: msg.action?.recommendChain ?? 0,
      autoplay: msg.action?.autoplay ?? false,
      freshSearch:
        msg.action?.freshSearch === true ||
        (this.lastSearchAt !== null && t - this.lastSearchAt < SEARCH_FRESH_MS),
    };
    const heuristic = assessRelevance(msg.signal, this.goal, action, this.settings.allowedChannels);
    // FR-010 — 경계(35~54) 또는 맥락 있는 이탈(검색 직후·재생목록 시청)일 때 LLM 의미 판정으로
    // 보강한다. 실패·예산 초과는 휴리스틱 유지. 한국어 목적×영어 영상처럼 토큰 교집합이 없어도
    // 사용자 의도 맥락이 있으면 의미 판정을 요청한다(오탐 경고가 미탐보다 위험 — 헌장 P1).
    const assessment = await this.refineWithLlm(msg.signal, this.goal, heuristic, action);
    // v0.1.5 — 채널 면제는 경고 '표시'만 억제한다(A3): 판정(band·점수)은 엔진 결과를 그대로 유지해
    // 부합 시간·연속 이탈 계산이 면제 채널에서도 정상 동작한다(면제 채널 = 부합 취급 폐지).
    if (this.isChannelExempt(msg.signal.channel)) {
      assessment.reasons.push("채널 면제 중(30분) — 경고만 억제, 판정은 유지");
    }
    this.lastBand = assessment.band;
    this.nonGoalStreak = assessment.band === "on-goal" ? 0 : this.nonGoalStreak + 1;
    // v0.1.4 — 이 영상의 판정 대기 중 틱을 확정 band로 소급 귀속한다 (게이지 100% 시작)
    await this.settlePendingWatch(msg.signal.videoId, assessment.band);
    // 이탈 중에 목적 부합 영상으로 돌아왔다면(drift-ended 누락 보완) 에피소드를 복귀로 닫는다
    if (assessment.band === "on-goal" && this.drift !== null) {
      await this.closeDriftEpisode(t, { outcome: "returned" });
    }
    reply({ type: "drift-assessment-result", assessment });
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  /**
   * FR-010 — LLM 의미 판정 보강.
   * 트리거: ① 휴리스틱 band가 borderline ② drift이지만 맥락 신호(재생목록 시청·검색 직후 유입)가 있음.
   * 조건: llmRelevance ON · 활성 프로바이더 키 있음.
   * 1) 캐시 히트 → 즉시 판정 재사용(API 미호출)
   * 2) 일일 예산 초과 → 휴리스틱 유지(사유만 reasons에 기록)
   * 3) LLM 호출(타임아웃 4초) → 성공 시 판정 교체·사용량 기록·캐시 저장, 실패 시 휴리스틱(fail-open)
   */
  private async refineWithLlm(
    signal: VideoSignal,
    goal: Goal,
    heuristic: DriftAssessment,
    action: ActionSignals,
  ): Promise<DriftAssessment> {
    const contextual = signal.playlist !== undefined || action.freshSearch;
    const needsLlm = heuristic.band === "borderline" || (heuristic.band === "drift" && contextual);
    if (!needsLlm) {
      // v0.1.5 — 새로고침 등으로 검색 맥락이 사라져 LLM 재판정 트리거가 아니어도, 이 영상·목적으로
      // 저장해둔 LLM 판정이 캐시에 있으면 그 판정을 우선 적용한다(A5): 이전에 LLM이 부합이라 본
      // 영상이 휴리스틱 이탈로 뒤집히는 것을 막는다. 캐시 조회는 로컬 읽기 — API 호출·사용량 기록 없음.
      if (heuristic.band === "drift" && this.settings.llmRelevance) {
        const cached = await this.llmStore.getVerdict(verdictCacheKey(signal.videoId, goal.text));
        if (cached !== null) return verdictToAssessment(cached, signal.videoId, true);
      }
      return heuristic;
    }
    if (!this.settings.llmRelevance) return heuristic;
    const cfg = activeLlmConfig(this.settings);
    if (cfg === null) return heuristic;

    const key = verdictCacheKey(signal.videoId, goal.text);
    const cached = await this.llmStore.getVerdict(key);
    if (cached !== null) {
      return verdictToAssessment(cached, signal.videoId, true);
    }

    const used = await this.llmStore.usageToday();
    if (used >= LLM_DAILY_BUDGET) {
      return {
        ...heuristic,
        reasons: [...heuristic.reasons, `LLM 일일 예산(${LLM_DAILY_BUDGET}회) 초과 — 휴리스틱 판정 유지`],
      };
    }

    const verdict = await this.classify(signal, goal, cfg);
    if (verdict === null) return heuristic; // fail-open — 재시도 없음
    await this.llmStore.recordUsage();
    const stored: LlmVerdict = {
      ...verdict,
      at: this.now(),
      provider: cfg.provider,
      model: cfg.model,
    };
    await this.llmStore.putVerdict(key, stored);
    return verdictToAssessment(stored, signal.videoId, false);
  }

  private async onWatchTick(msg: MsgOf<"watch-tick">): Promise<void> {
    await this.touch();
    if (this.session === null) return;
    // 일시정지 중에도 시청 시간은 측정한다(경고만 멈춤 — 리포트 정확성 우선)
    const ms = Math.max(0, msg.ms);
    this.session.watchMs += ms;
    if (msg.band === null) {
      // v0.1.4 — 판정 대기 구간: 즉시 비부합으로 세지 않고 판정 확정 시 소급 귀속한다.
      // 다른 영상의 미해결 대기분은 귀속 불가 — 폐기한다(fail-open, watchMs에는 남는다).
      if (this.pendingWatchVideoId !== msg.videoId) {
        this.pendingWatchMs = 0;
        this.pendingWatchVideoId = msg.videoId;
      }
      this.pendingWatchMs += ms;
    } else {
      await this.applyWatchTickBand(msg.band, ms);
    }
    // watchMs·lastActivityAt 진행상황을 주기 저장 — 크래시 시에도 무활동 역산이 정확하다
    const t = this.now();
    if (t - this.lastSessionLogPersistAt >= SESSION_LOG_PERSIST_MS) {
      this.lastSessionLogPersistAt = t;
      await this.flushSessionLog();
    }
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  /** band가 확정된 시청시간의 공통 반영: 부합 누적·lastBand·일간 3색 집계 */
  private async applyWatchTickBand(band: DriftAssessment["band"], ms: number): Promise<void> {
    if (this.session === null) return;
    if (band === "on-goal") {
      this.session.onGoalMs += ms;
      this.nonGoalStreak = 0;
    }
    this.lastBand = band;
    await this.recordDailyBand(band, ms);
  }

  /** 판정 대기 중이던 시청시간을 확정 band로 소급 귀속 (v0.1.4) */
  private async settlePendingWatch(videoId: string, band: DriftAssessment["band"]): Promise<void> {
    if (this.pendingWatchVideoId !== videoId || this.pendingWatchMs <= 0) return;
    const ms = this.pendingWatchMs;
    this.pendingWatchMs = 0;
    this.pendingWatchVideoId = null;
    await this.applyWatchTickBand(band, ms);
  }

  /** watch-tick의 band를 오늘의 일간 3색 집계에 누적하고 (DAILY_PERSIST_MS) 주기로 저장한다 */
  private async recordDailyBand(band: DriftAssessment["band"], ms: number): Promise<void> {
    const dayStart = startOfDay(this.now());
    const index = this.dailyBands.findIndex((entry) => entry.dayStart === dayStart);
    const today: DailyBands = index >= 0
      ? { ...this.dailyBands[index] }
      : { dayStart, onGoalMs: 0, borderlineMs: 0, driftMs: 0 };
    if (band === "on-goal") today.onGoalMs += ms;
    else if (band === "borderline") today.borderlineMs += ms;
    else today.driftMs += ms;
    if (index >= 0) this.dailyBands[index] = today;
    else this.dailyBands = [...this.dailyBands, today];

    const t = this.now();
    if (t - this.lastDailyPersistAt >= DAILY_PERSIST_MS) {
      this.lastDailyPersistAt = t;
      await this.flushDailyBands();
    }
  }

  private async flushDailyBands(): Promise<void> {
    if (this.dailyBands.length === 0) return;
    await this.store.setDailyBands(this.dailyBands);
  }

  private async onDriftStarted(msg: MsgOf<"drift-started">): Promise<void> {
    await this.touch();
    if (this.goal === null || this.session === null) return;
    if (msg.assessment.band !== "drift") return; // 엔진 판정과 불일치 — 무시(fail-open)
    if (await this.isPaused()) return;

    const t = this.now();
    // F-5 — 신호 수집 실패(폴백 제목·빈 채널) 세션은 이탈 확정하지 않는다.
    // driftCount·로그·경고 모두 생략(fail-open) — 리포트 오염을 막는다.
    const signal = this.lastSignal;
    if (!isSignalReliable(signal)) {
      this.broadcast({ type: "state-changed", state: this.buildState() });
      return;
    }
    this.session.driftCount += 1;
    const repeat = this.nonGoalStreak >= 2;
    let level: WarningLevel | null = decideWarningLevel(this.settings.strictness, repeat);
    // v0.1.4 — 설정의 L1/L2/L3 사용 체크박스가 꺼진 레벨이면 경고를 표시하지 않는다 (Notion #4)
    if (level !== null && !isWarningLevelEnabled(this.settings, level)) level = null;
    // v0.1.5 — 면제 채널의 이탈은 [계속 보기] 약속 범위 안: 경고만 띄우지 않는다(A3).
    // 이탈 기록(DriftEvent warningLevel null·driftCount)과 nonGoalStreak는 그대로 유지되고
    // lastL1At도 건드리지 않는다(면제가 끝난 뒤 L1 빈도 제한이 정상 동작).
    if (level !== null && this.isChannelExempt(signal.channel)) level = null;
    if (level === 1) {
      // L1 빈도 제한: 세션 첫 이탈 1회 + 이후 warningCooldownMs 냉각
      const cooledDown = this.lastL1At === null || t - this.lastL1At >= this.settings.warningCooldownMs;
      if (this.session.driftCount !== 1 && !cooledDown) level = null;
    }

    const event: DriftEvent = {
      sessionId: this.session.sessionId,
      at: t,
      videoId: msg.assessment.videoId,
      videoTitle: signal.title,
      channel: signal.channel,
      score: msg.assessment.score,
      warningLevel: level,
      outcome: "open",
    };
    // 이전 에피소드가 닫히지 않은 채 다음 이탈로 넘어간 경우(경고 미응답) 먼저 닫는다
    if (this.drift !== null) await this.closeDriftEpisode(t, null);
    this.drift = { startedAt: t, eventAt: t, returnedCounted: false };

    await this.store.appendDriftEvent(event);
    await this.flushSessionLog();

    if (level !== null) {
      if (level === 1) this.lastL1At = t;
      this.broadcast({
        type: "show-warning",
        payload: {
          level,
          assessment: msg.assessment,
          goal: this.goal.text,
          overrideDelaySec: L3_OVERRIDE_DELAY_SEC,
        },
      });
    }
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private async onDriftEnded(msg: MsgOf<"drift-ended">): Promise<void> {
    await this.touch();
    if (this.session === null) return;
    await this.closeDriftEpisode(this.now(), { outcome: msg.outcome });
    this.nonGoalStreak = 0;
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private async onWarningResponse(msg: MsgOf<"warning-response">): Promise<void> {
    await this.touch();
    if (this.session === null) return;
    const t = this.now();

    // FR-004: 계속 보기 → 해당 채널 30분 경고 면제
    if (msg.response === "keep-watching" && this.lastSignal !== null) {
      const key = normalizeChannelName(this.lastSignal.channel);
      if (key !== "") {
        this.channelExemptUntil.set(key, t + CHANNEL_EXEMPT_MS);
        // v0.1.4 — 세션 경계(탭 니힘·재시작)에도 면제 약속이 유지되도록 스토리지에 기록한다
        await this.persistChannelExemptions();
      }
    }

    if (this.drift !== null) {
      await this.closeDriftEpisode(t, {
        outcome: WARNING_OUTCOMES[msg.response],
        warningLevel: msg.level,
      });
    }
    // v0.1.4(feedback-3) — [계속 보기]는 이탈 상태를 유지한 선택이다: 연속 이탈(nonGoalStreak)을
    // 리셋하지 않아 "이탈 → 계속 보기 → 다른 이탈"이 반복 이탈(L2→L3 사다리)로 이어진다.
    // 돌아가기·목적 변경은 목적 궤도 복귀이므로 기존대로 리셋한다.
    if (msg.response !== "keep-watching") this.nonGoalStreak = 0;
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private async onGoalSet(msg: MsgOf<"goal-set">): Promise<void> {
    await this.touch();
    const text = truncateGoal(msg.text.trim());
    if (text === "") return;
    await this.setGoal({ text, source: msg.source, createdAt: this.now() }, false);
  }

  // ---------- 내부 유틸 ----------

  private async isPaused(): Promise<boolean> {
    if (this.contentPauses.size > 0) return true;
    const pausedUntil = await this.store.getPausedUntil();
    return pausedUntil > this.now();
  }

  /** 콘텐츠 일시정지 해제 — 포트 단절(새로고침·탭 닫힘)에서 호출(A4). 실제 해제가 있었을 때만 상태를 방송한다 */
  releaseContentPause(key: string): void {
    if (!this.contentPauses.delete(key)) return;
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private isChannelExempt(channel: string): boolean {
    const key = normalizeChannelName(channel);
    if (key === "") return false;
    const until = this.channelExemptUntil.get(key);
    if (until === undefined) return false;
    if (until <= this.now()) {
      this.channelExemptUntil.delete(key);
      return false;
    }
    return true;
  }

  /** 채널 면제 맵을 스토리지에 기록 (v0.1.4 — 세션 경계 보존) */
  private async persistChannelExemptions(): Promise<void> {
    await this.store.setChannelExemptions(Object.fromEntries(this.channelExemptUntil));
  }

  /**
   * 열린 이탈 에피소드를 닫는다: 최장 이탈 갱신 + 저장 이벤트 부분 갱신.
   * patch.outcome이 "returned"면 복귀 횟수를 1회만 올린다(경고 응답·drift-ended 중복 방지).
   */
  private async closeDriftEpisode(t: number, patch: Partial<DriftEvent> | null): Promise<void> {
    const drift = this.drift;
    const session = this.session;
    this.drift = null;
    if (drift === null || session === null) return;
    session.maxDriftMs = Math.max(session.maxDriftMs, Math.max(0, t - drift.startedAt));
    if (patch !== null && patch.outcome === "returned" && !drift.returnedCounted) {
      session.returnedCount += 1;
      drift.returnedCounted = true;
    }
    if (patch !== null && Object.keys(patch).length > 0) {
      await this.store.updateDriftEvent(session.sessionId, drift.eventAt, patch);
    }
    await this.flushSessionLog();
  }

  private async setGoal(goal: Goal, broadcastGoalEvent: boolean): Promise<void> {
    this.goal = goal;
    await this.store.setGoal(goal);
    // v0.1.5 — 세션은 목적이 생긴 순간 시작한다(A1): startedAt=설정 시각, 그 이전 무목적 시청은 집계하지 않는다.
    if (this.session === null) await this.openSession(this.now());
    if (broadcastGoalEvent) {
      this.broadcast({ type: "goal-normalized", goal });
    }
    this.broadcast({ type: "state-changed", state: this.buildState() });
  }

  private buildState(): RuntimeState {
    const session = this.session;
    return {
      // v0.1.5 — 세션은 목적이 있을 때만 존재한다. 목적 없는 구간은 watchingNoGoal 표시로
      // phase no-goal(위젯 "목적 없음" pill)을 보여주고, 아무 활동이 없으면 idle이다.
      phase:
        session !== null
          ? this.goal === null
            ? "no-goal"
            : "active"
          : this.watchingNoGoal
            ? "no-goal"
            : "idle",
      goal: this.goal,
      sessionId: session?.sessionId ?? null,
      stats: {
        watchMs: session?.watchMs ?? 0,
        onGoalMs: session?.onGoalMs ?? 0,
        driftCount: session?.driftCount ?? 0,
        returnedCount: session?.returnedCount ?? 0,
      },
      lastBand: this.lastBand,
      pausedUntil: this.pausedUntil,
    };
  }
}
