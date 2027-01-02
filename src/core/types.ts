/**
 * 똑바로 (Ttokbaro) — 공유 타입 계약 (Single Source of Truth)
 *
 * 이 파일은 content script ↔ background ↔ popup/options 간의
 * 데이터 구조와 메시지 프로토콜을 정의한다. 기능 명세서(docs/02_기능명세서.md)의
 * FR-001~007과 storage 스키마를 따른다.
 * 수정이 필요하면 통합 담당자와 상의 후 이 파일 한 곳에서만 변경한다.
 */

// ---------- 목적 (FR-001, FR-002) ----------

/** 목적 출처 */
export type GoalSource = "auto-search-llm" | "auto-search-raw" | "manual";

/** 현재 세션의 목적 */
export interface Goal {
  /** 목적 문구 (최대 50자) */
  text: string;
  source: GoalSource;
  /** 설정 시각 (epoch ms) */
  createdAt: number;
  /**
   * 복원 만료 시각 (epoch ms) — 세션 종료 시 종료+GOAL_TTL_MS로 찍힌다 (FR-002).
   * 활성 목적에는 없다. TTL 안에 재방문(새로고침·탭 재오픈)하면 목적을 그대로 복원한다.
   */
  expiresAt?: number;
}

/** 목적 복원 TTL — 세션 종료 후 이 시간 안에 돌아오면 목적을 유지한다 (FR-002) */
export const GOAL_TTL_MS = 60 * 60 * 1000;

// ---------- 세션 (FR-005) ----------

/** 세션 로그 1건 — 옵션 페이지 리포트의 최소 집계 단위 */
export interface SessionLog {
  sessionId: string;
  goal: string;
  goalSource: GoalSource | "none";
  startedAt: number;
  /** null = 아직 진행 중 */
  endedAt: number | null;
  /** 총 시청 시간 (ms) */
  watchMs: number;
  /** 목적 부합 시청 시간 (ms) */
  onGoalMs: number;
  driftCount: number;
  /** 경고 후 목적으로 복귀한 횟수 */
  returnedCount: number;
  /** 최장 연속 이탈 지속 (ms) */
  maxDriftMs: number;
  /** 마지막 활동 시각 (epoch ms, 선택) — 30분 무활동 역산 종료·SW 재시작 복구 정확도용 */
  lastActivityAt?: number;
}

/** 이탈 이벤트 상세 로그 */
export interface DriftEvent {
  sessionId: string;
  /** epoch ms */
  at: number;
  videoId: string;
  videoTitle: string;
  channel: string;
  /** 관련도 0~100 */
  score: number;
  /** 표시된 경고 단계 */
  warningLevel: WarningLevel | null;
  /** 복귀 / 계속 시청 / 목적 변경 */
  outcome: "returned" | "kept-watching" | "goal-changed" | "open";
}

// ---------- 관련도 판정 (FR-003) ----------

/** content script가 수집한 현재 영상 신호 */
export interface VideoSignal {
  videoId: string;
  title: string;
  channel: string;
  /** 해시태그/태그 토큰 (# 제거) */
  tags: string[];
  /** 재생목록(큐 패널) 제목 — 재생목록 시청 컨텍스트 (FR-011, 수집 실패 시 미첨부) */
  playlist?: string;
}

/**
 * content script가 수집한 행동 신호 (FR-003 · Deliberate 벤치마크 흡수).
 * video-changed 메시지에 선택적으로 실려 관련도 판정의 ±보정에 쓰인다.
 */
export interface VideoActionSignals {
  /** 사이드바·엔드스크린 추천 클릭으로 연속 이동한 횟수 (2회 이상 시 -20 보정) */
  recommendChain: number;
  /** 사용자 클릭 없이(자동재생 등) 다음 영상으로 전환했는지 (-10 보정) */
  autoplay: boolean;
  /** 마지막 검색 후 60초 이내 유입인지 (+10 보정) */
  freshSearch: boolean;
}

/** 관련도 판정 결과 */
export interface DriftAssessment {
  /** 0~100 */
  score: number;
  band: "on-goal" | "borderline" | "drift";
  /** 판정 근거 (디버그/리포트용) */
  reasons: string[];
  videoId: string;
  /** 판정 엔진 — 경계 케이스의 LLM 보강 시 "llm" (FR-010, 기본 휴리스틱) */
  engine?: "heuristic" | "llm";
}

// ---------- 경고 (FR-004) ----------

export type WarningLevel = 1 | 2 | 3;

/** L1/L2/L3 표시 직전 배경 상태를 위한 컨텍스트 */
export interface WarningPayload {
  level: WarningLevel;
  assessment: DriftAssessment;
  goal: string;
  /** L3의 [그래도 볼래요] 카운트다운(초) */
  overrideDelaySec: number;
}

/** 사용자가 경고에 응한 방식 */
export type WarningResponse = "return-to-goal" | "keep-watching" | "change-goal";

// ---------- 설정 (FR-006) ----------

export type Strictness = "basic" | "normal" | "strict";
export type WidgetCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

/** 위젯 자유 위치 (FR-012) — viewport 좌표(px), null = 코너 기본 배치 */
export interface WidgetPosition {
  x: number;
  y: number;
}

/** LLM 프로바이더 (FR-008) — core/llm.ts의 LLM_PROVIDERS가 카탈로그를 소유한다 */
export type LlmProvider = "gemini" | "openrouter" | "openai" | "anthropic";

/** 프로바이더별 API 키 (로컬 저장, 마스킹 표시) */
export interface LlmApiKeys {
  gemini: string;
  openrouter: string;
  openai: string;
  anthropic: string;
}

export interface Settings {
  strictness: Strictness;
  /** 경고 단계별 on/off (기본: L1만) */
  l1Enabled: boolean;
  l2Enabled: boolean;
  l3Enabled: boolean;
  widget: {
    corner: WidgetCorner;
    size: "normal" | "small";
    /** 플레이어 겹침 시 자동 축소 */
    autoCollapse: boolean;
    /** 사용자가 드래그해 저장한 자유 위치 — null이면 corner 배치 (FR-012) */
    position?: WidgetPosition | null;
  };
  /** 검색어 → 목적 자동 설정 (FR-002 마스터 스위치) */
  autoGoalFromSearch: boolean;
  /** 검색어 LLM 정제 사용 (false면 원문 그대로) */
  llmNormalize: boolean;
  /** 경계 케이스 LLM 이탈 판정 보강 (FR-010) */
  llmRelevance: boolean;
  /** LLM 프로바이더 (FR-008) */
  llmProvider: LlmProvider;
  /** 모델 ID ("" = 프로바이더 기본값, FR-008) */
  llmModel: string;
  /** 프로바이더별 API 키 (FR-008) */
  apiKeys: LlmApiKeys;
  /** 경고 면제 채널 */
  allowedChannels: string[];
  /** L1 재표시 냉각 (ms, 기본 10분) */
  warningCooldownMs: number;
}

export const DEFAULT_SETTINGS: Settings = {
  strictness: "basic",
  l1Enabled: true,
  l2Enabled: false,
  l3Enabled: false,
  widget: { corner: "bottom-right", size: "normal", autoCollapse: true, position: null },
  autoGoalFromSearch: true,
  llmNormalize: true,
  llmRelevance: true,
  llmProvider: "gemini",
  llmModel: "",
  apiKeys: { gemini: "", openrouter: "", openai: "", anthropic: "" },
  allowedChannels: [],
  warningCooldownMs: 10 * 60 * 1000,
};

/** 설정 부분 갱신 — 위젯·apiKeys는 중첩 필드 단위 부분 병합을 허용 (FR-008) */
export type SettingsPatch = Partial<Omit<Settings, "widget" | "apiKeys">> & {
  widget?: Partial<Settings["widget"]>;
  apiKeys?: Partial<Settings["apiKeys"]>;
};

// ---------- 런타임 상태 (background가 관리, content/popup이 구독) ----------

export type SessionPhase = "idle" | "no-goal" | "active";

/** popup 위젯 대시보드와 위젯 UI가 함께 보는 스냅샷 */
export interface RuntimeState {
  phase: SessionPhase;
  goal: Goal | null;
  sessionId: string | null;
  /** 현재 세션 실시간 집계 */
  stats: {
    watchMs: number;
    onGoalMs: number;
    driftCount: number;
    returnedCount: number;
  };
  /** 마지막 판정 (경계 표시용) */
  lastBand: DriftAssessment["band"] | null;
  /** 확장 일시정지 해제 시각 (epoch ms, 0 = 일시정지 아님 — popup 10분 일시정지 표시용) */
  pausedUntil: number;
}

/** 일간 3색(부합/경계/이탈) 집계 — 팝업 요약·리포트 주간 막대·위젯 게이지 공용.
 * background가 watch-tick의 band를 하루 단위로 누적해 STORAGE_KEYS.dailyBands에 기록한다. */
export interface DailyBands {
  /** 당일 0시 (local) epoch ms */
  dayStart: number;
  onGoalMs: number;
  borderlineMs: number;
  driftMs: number;
}

// ---------- 메시지 프로토콜 (content → background) ----------

export type ContentMessage =
  | { type: "search-detected"; query: string }
  | { type: "video-changed"; signal: VideoSignal; action?: VideoActionSignals }
  | { type: "watch-tick"; videoId: string; band: DriftAssessment["band"] | null; ms: number }
  | { type: "drift-started"; assessment: DriftAssessment }
  | { type: "drift-ended"; outcome: "returned" | "goal-changed" }
  | { type: "warning-response"; level: WarningLevel; response: WarningResponse; assessment: DriftAssessment }
  | { type: "goal-set"; text: string; source: GoalSource }
  | { type: "session-end"; by: "tab-close" | "user" | "inactivity" }
  | { type: "pause-toggle"; paused: boolean }
  | { type: "get-state" }
  | { type: "get-settings" };

// ---------- 메시지 프로토콜 (background → content) ----------

export type BackgroundMessage =
  | { type: "state-changed"; state: RuntimeState }
  | { type: "settings-changed"; settings: Settings }
  | { type: "show-warning"; payload: WarningPayload }
  | { type: "drift-assessment-result"; assessment: DriftAssessment }
  | { type: "goal-normalized"; goal: Goal };

// ---------- popup/options → background ----------

export type PageMessage =
  | { type: "get-state" }
  | { type: "session-end" }
  | { type: "pause-10min" }
  | { type: "settings-update"; settings: SettingsPatch }
  | { type: "reset-stats" }
  | { type: "export-csv" }
  /** [연결 테스트] — 콘텐츠(온보딩) 스크립트의 CORS 제약 회피 목적의 background 경유 ping (FR-008) */
  | { type: "llm-ping"; provider: LlmProvider; apiKey: string; model?: string }
  /** 옵션 페이지 열기 — 콘텐츠의 window.open(chrome-extension://)은 차단되므로 background가 탭을 만든다 (v0.1.3 픽스) */
  | { type: "open-options"; hash: "report" | "settings" }
  /** 설정 [온보딩 다시 보기] (v0.1.5, feedback-4) — background가 유튜브 탭을 앞으로 내세우거나(없으면 열고)
   *  온보딩 플래그를 해제한다. 응답 { ok, openedTab } — 옵션 페이지가 결과를 토스트로 알린다 */
  | { type: "reshow-onboarding" };

// ---------- 저장소 키 (chrome.storage.local, "DB 스키마") ----------

export const STORAGE_KEYS = {
  /** 현재 목적: Goal | null */
  goal: "ttokbaro:goal",
  /** 설정: Settings */
  settings: "ttokbaro:settings",
  /** 세션 로그: SessionLog[] (90일 보관) */
  sessions: "ttokbaro:sessions",
  /** 이탈 상세: DriftEvent[] (90일 보관) */
  driftEvents: "ttokbaro:drift-events",
  /** 온보딩 완료 플래그: boolean */
  onboarded: "ttokbaro:onboarded",
  /** 일시정지 해제 시각: epoch ms | 0 */
  pausedUntil: "ttokbaro:paused-until",
  /** 일간 3색 집계: DailyBands[] (dayStart 오름차순, 최대 14일) */
  dailyBands: "ttokbaro:daily-bands",
  /** 위젯 10분 숨김 해제 시각: epoch ms — 새로고침 후에도 유지 (F-6) */
  widgetHiddenUntil: "ttokbaro:widget-hidden-until",
  /** LLM 의미 판정 결과 캐시: Record<string, LlmVerdict> — videoId+목적 해시 → 판정 (FR-010) */
  llmVerdicts: "ttokbaro:llm-verdicts",
  /** LLM 일일 사용량: { dayStart, count } — 일일 예산 산정 (FR-010) */
  llmUsage: "ttokbaro:llm-usage",
  /** 유튜브 홈 검색 안내 pill 1회 닫음 플래그: boolean (U-17) */
  searchHintDismissed: "ttokbaro:search-hint-dismissed",
  /** 채널 경고 면제 만료시각: Record<채널키, epoch ms> — [계속 보기] 30분 면제가 세션 경계·SW 재시동에도 유지 (v0.1.4) */
  channelExemptions: "ttokbaro:channel-exemptions",
  /** 스키마 버전: number */
  schemaVersion: "ttokbaro:schema-version",
} as const;

export const SCHEMA_VERSION = 1;

/** 로그 보관 기간 (ms) — 90일 */
export const LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

// ---------- 관련도 임계 (FR-003) ----------

export const RELEVANCE_THRESHOLDS = {
  /** 55 이상 = 부합 */
  onGoal: 55,
  /** 35~54 = 경계 */
  borderline: 35,
} as const;

// ---------- 공통 유틸 ----------

/** 세션 종료 조건: 30분 무활동 (ms) */
export const SESSION_INACTIVITY_MS = 30 * 60 * 1000;

/** L3 [그래도 볼래요] 카운트다운 (초) */
export const L3_OVERRIDE_DELAY_SEC = 10;

/** 목적 최대 길이 */
export const GOAL_MAX_LEN = 50;
