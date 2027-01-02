/**
 * 똑바로 공용 스토어 — 데이터 소스 계약(DataSource) + zustand 팩토리.
 *
 * 계층:
 *   TtokbaroDataSource  상태의 단일 원천. 구독 + 액션.
 *     - mock 구현: src/ui/mockDataSource.ts (타이머로 상태가 흐르는 시연 데이터)
 *     - 실구현(통합자): chrome.runtime 메시지 + chrome.storage로 같은 인터페이스를 채운다.
 *   TtokbaroStore       createTtokbaroStore(dataSource)로 만드는 zustand 스토어.
 *                       popup/options/콘텐츠 오버레이가 모두 이 스토어를 본다.
 *
 * 통합자 교체 지점: DataSourceSnapshot/UiEvent가 chrome 측 페이로드와 1:1 대응되도록
 * 정의되어 있으므로, mock 대신 실구현 DataSource를 createTtokbaroStore에 넘기면 된다.
 */
import { create } from "zustand";
import type { StoreApi, UseBoundStore } from "zustand";
import {
  DEFAULT_SETTINGS,
  GOAL_MAX_LEN,
  STORAGE_KEYS,
  type DailyBands,
  type DriftEvent,
  type GoalSource,
  type LlmProvider,
  type RuntimeState,
  type SessionLog,
  type Settings,
  type SettingsPatch,
  type Strictness,
  type WarningLevel,
  type WarningPayload,
  type WarningResponse,
} from "../core/types";
import { LLM_PROVIDERS, providerInfo, resolveModel } from "../core/llm";

/** 일간 3색(부합/경계/이탈) 집계 — 계약은 core/types.ts가 소유한다 (재수출) */
export type { DailyBands };

/** 데이터 소스가 내려주는 전체 스냅샷 */
export interface DataSourceSnapshot {
  state: RuntimeState;
  settings: Settings;
  /** 확장 일시정지 해제 시각 (epoch ms, 0 = 일시정지 아님) */
  pausedUntil: number;
  /** 세션 로그 (FR-005, 90일 보관) */
  sessions: SessionLog[];
  /** 이탈 상세 로그 */
  driftEvents: DriftEvent[];
  /** 일간 3색 집계 (오늘 포함) */
  daily: DailyBands[];
}

/** overlay 표시를 유발하는 이벤트 — 실구현은 BackgroundMessage(show-warning 등)를 여기로 브리지 */
export type UiEvent =
  | {
      type: "show-warning";
      payload: WarningPayload;
      /** content script가 수집한 현재 영상 문맥 (L2/L3 문구용, 없으면 제목 생략) */
      video?: { title: string; channel: string };
    }
  | { type: "dismiss-warning" }
  | { type: "session-ended"; log: SessionLog }
  | { type: "request-onboarding" };

/** API 키 연결 테스트 결과 (S6 데이터·고급) */
export interface ConnectionTestResult {
  ok: boolean;
  message: string;
}

/** 설정 "온보딩 다시 보기" 결과 — background의 reshow-onboarding 응답 ({ ok, openedTab }) */
export interface ReshowOnboardingResult {
  ok: boolean;
  /** background가 유튜브 홈을 새 탭으로 열었는지 (false = 기존 유튜브 탭을 앞으로 내세움) */
  openedTab: boolean;
}

export interface TtokbaroDataSource {
  getSnapshot(): DataSourceSnapshot;
  /** 스냅샷 변경 구독 → unsubscribe */
  subscribe(listener: (snapshot: DataSourceSnapshot) => void): () => void;
  /** overlay 표시 이벤트 구독 → unsubscribe */
  onUiEvent(handler: (event: UiEvent) => void): () => void;
  // --- 세션/목적 ---
  setGoal(text: string, source: GoalSource): void;
  endSession(by: "user" | "tab-close"): void;
  pause10min(): void;
  resume(): void;
  // --- 설정/데이터 ---
  updateSettings(patch: SettingsPatch): void;
  resetStats(): void;
  exportCsv(): void;
  /** [연결 테스트] — background 경유 ping (콘텐츠 CORS 회피, FR-008) */
  testLlmConnection(provider: LlmProvider, apiKey: string, model?: string): Promise<ConnectionTestResult>;
  /** 설정 "온보딩 다시 보기" — background가 유튜브 탭을 앞으로 내세우고(없으면 홈을 열고) 온보딩 플래그를 해제한다 */
  showOnboardingAgain(): Promise<ReshowOnboardingResult>;
  /** 온보딩 완료 — 엄격도 저장 + 재표시 방지 플래그. llm이 있으면 프로바이더·모델·키도 저장한다 (FR-009) */
  completeOnboarding(
    strictness: Strictness,
    llm?: { provider: LlmProvider; apiKey: string; model?: string },
  ): void;
  // --- 경고 응답 (오버레이 → background) ---
  respondWarning(level: WarningLevel, response: WarningResponse): void;
}

/** 플레이어 겹침 판정용 직사각형 (viewport 좌표) */
export interface PlayerRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 표시 중 경고 — payload + L2/L3 문구에 쓰는 영상 문맥 */
export interface ActiveWarning {
  payload: WarningPayload;
  video: { title: string; channel: string } | null;
}

export type WidgetMode = "pill" | "card" | "edit";

export interface TtokbaroStoreState {
  snapshot: DataSourceSnapshot;
  /** 위젯 3상태 (FR-001) */
  widgetMode: WidgetMode;
  /** x 버튼(10분 숨김) 해제 시각, epoch ms */
  widgetHiddenUntil: number;
  /** 표시 중 경고 (L1/L2/L3) */
  warning: ActiveWarning | null;
  /** S5-A 세션 종료 배너 */
  endBanner: SessionLog | null;
  /** S1 온보딩 스텝 (0 = 닫힘) — 스텝4는 LLM 요금제 선택(선택, FR-009), 스텝5는 유료 모델 연결 */
  onboardingStep: 0 | 1 | 2 | 3 | 4 | 5;
  /** 온보딩 스텝3 임시 엄격도 */
  onboardingStrictness: Strictness;
  /** 편집 상태의 최근 목적 추천 칩 */
  recentGoals: string[];
  /** 목적 갱신 하이라이트 해제 시각 (검색어에서 갱신됨) */
  goalHighlightUntil: number;
  /** 유튜브 플레이어 영역 — 겹침 자동 축소 판정용 (통합자가 갱신) */
  playerRect: PlayerRect | null;
}

export interface TtokbaroStoreActions {
  setWidgetMode(mode: WidgetMode): void;
  hideWidget10min(): void;
  showWidget(): void;
  /** 경고 로컬 닫기 (L1 자동 닫힘 / x) — 실제 응답은 respondWarning 사용 */
  dismissWarning(): void;
  dismissEndBanner(): void;
  respondWarning(level: WarningLevel, response: WarningResponse): void;
  /** 목적 갱신 하이라이트 켜기 (약 2.6초) */
  markGoalHighlight(): void;
  // 온보딩
  startOnboarding(): void;
  setOnboardingStep(step: 1 | 2 | 3 | 4 | 5): void;
  setOnboardingStrictness(strictness: Strictness): void;
  /** ESC/건너뛰기 — 기본 모드로 저장하고 닫는다 (FR-007) */
  skipOnboarding(): void;
  /** 스텝4의 LLM 연결 정보를 함께 저장하고 온보딩을 닫는다 (FR-009) */
  finishOnboarding(llm?: { provider: LlmProvider; apiKey: string; model?: string }): void;
  // 데이터 소스 위임
  setGoal(text: string, source: GoalSource): void;
  endSessionNow(): void;
  pause10min(): void;
  resume(): void;
  updateSettings(patch: SettingsPatch): void;
  resetStats(): void;
  exportCsv(): void;
  testLlmConnection(provider: LlmProvider, apiKey: string, model?: string): Promise<ConnectionTestResult>;
  showOnboardingAgain(): Promise<ReshowOnboardingResult>;
  setPlayerRect(rect: PlayerRect | null): void;
}

export type TtokbaroStoreData = TtokbaroStoreState & TtokbaroStoreActions;

/** 컴포넌트로 전달되는 스토어 객체 (useStore(store, selector)로 구독) */
export type TtokbaroStore = UseBoundStore<StoreApi<TtokbaroStoreData>>;

/** 위젯 숨김 지속 (FR-001: 10분) */
export const WIDGET_HIDE_MS = 10 * 60 * 1000;

/** 하이라이트 지속 (검색어에서 갱신됨 연출) */
export const GOAL_HIGHLIGHT_MS = 2600;

/** 온보딩 스텝4의 LLM 요금제 — 무료 모델 | 유료 모델 */
export type LlmPlan = "free" | "paid";

/** 저장된 프로바이더로 온보딩 스텝4의 기본 요금제를 고른다 (무료 기본, 유료 저장 시 유료) */
export function llmPlanOf(provider: LlmProvider): LlmPlan {
  return providerInfo(provider).free ? "free" : "paid";
}

/**
 * 온보딩 스텝4·5 폼 초기값 — "온보딩 다시 보기"가 저장된 프로바이더·모델·키로 시작하게 한다.
 * 저장 프로바이더가 요금제와 같으면 그대로, 다르면 그 요금제 첫 프로바이더의 기본 모델로 시작한다.
 */
export function llmFormDefaults(
  plan: LlmPlan,
  saved: { provider: LlmProvider; model: string; key: string },
): { provider: LlmProvider; model: string; key: string } {
  const wantFree = plan === "free";
  if (providerInfo(saved.provider).free === wantFree) {
    return { provider: saved.provider, model: resolveModel(saved.provider, saved.model), key: saved.key };
  }
  const first = LLM_PROVIDERS.find((p) => p.free === wantFree) ?? LLM_PROVIDERS[0];
  return { provider: first.id, model: resolveModel(first.id, ""), key: "" };
}

/** 엄격도 프리셋 → 경고 단계 조합 (FR-004/FR-006 표) */
export function strictnessToLevels(strictness: Strictness): Pick<
  Settings,
  "l1Enabled" | "l2Enabled" | "l3Enabled"
> {
  switch (strictness) {
    case "basic":
      return { l1Enabled: true, l2Enabled: false, l3Enabled: false };
    case "normal":
      return { l1Enabled: true, l2Enabled: true, l3Enabled: false };
    case "strict":
      return { l1Enabled: true, l2Enabled: true, l3Enabled: true };
  }
}

/** 일시정지 중 여부 파생 셀렉터 */
export const selectPaused = (s: TtokbaroStoreState): boolean =>
  s.snapshot.pausedUntil > Date.now();

/** 세션 부합률 파생 셀렉터 */
export const selectOnGoalRatio = (s: TtokbaroStoreState): number => {
  const { watchMs, onGoalMs } = s.snapshot.state.stats;
  return watchMs > 0 ? onGoalMs / watchMs : 0;
};

/**
 * 스토어 팩토리 — DataSource를 구독해 snapshot을 store에 반영하고,
 * UiEvent(show-warning / session-ended / request-onboarding)를 표시 상태로 승격한다.
 * options.recentGoals: 편집 카드의 최근 목적 추천 칩 초기값 (V-3 — 프로덕션은 빈 배열로 시작,
 * DEV 데모만 mockDataSource의 샘플을 넘긴다).
 */
export function createTtokbaroStore(
  dataSource: TtokbaroDataSource,
  options: { recentGoals?: string[] } = {},
): TtokbaroStore {
  const store = create<TtokbaroStoreData>()((set, get) => {
    dataSource.subscribe((snapshot) => set({ snapshot }));

    dataSource.onUiEvent((event) => {
      switch (event.type) {
        case "show-warning":
          set({
            warning: { payload: event.payload, video: event.video ?? null },
          });
          break;
        case "dismiss-warning":
          set({ warning: null });
          break;
        case "session-ended":
          set({ endBanner: event.log });
          break;
        case "request-onboarding":
          set((s) => ({
            onboardingStep: 1,
            onboardingStrictness: s.snapshot.settings.strictness,
          }));
          break;
      }
    });

    return {
      snapshot: dataSource.getSnapshot(),
      widgetMode: "pill",
      widgetHiddenUntil: 0,
      warning: null,
      endBanner: null,
      onboardingStep: 0,
      onboardingStrictness: DEFAULT_SETTINGS.strictness,
      recentGoals: options.recentGoals ?? [],
      goalHighlightUntil: 0,
      playerRect: null,

      setWidgetMode: (mode) => set({ widgetMode: mode }),
      // F-6 — 10분 숨김을 storage에 기록해 새로고침 후에도 유지한다.
      // chrome API 부재(단독 UI 개발·테스트) 환경에서는 메모리 상태만 바꾼다.
      hideWidget10min: () => {
        const until = Date.now() + WIDGET_HIDE_MS;
        persistWidgetHiddenUntil(until);
        set({ widgetHiddenUntil: until, widgetMode: "pill" });
      },
      showWidget: () => {
        persistWidgetHiddenUntil(0);
        set({ widgetHiddenUntil: 0 });
      },
      dismissWarning: () => set({ warning: null }),
      dismissEndBanner: () => set({ endBanner: null }),
      respondWarning: (level, response) => {
        dataSource.respondWarning(level, response);
        set({ warning: null });
      },
      markGoalHighlight: () => set({ goalHighlightUntil: Date.now() + GOAL_HIGHLIGHT_MS }),

      startOnboarding: () =>
        set((s) => ({
          onboardingStep: 1,
          onboardingStrictness: s.snapshot.settings.strictness,
        })),
      setOnboardingStep: (step) => set({ onboardingStep: step }),
      setOnboardingStrictness: (strictness) => set({ onboardingStrictness: strictness }),
      skipOnboarding: () => {
        dataSource.completeOnboarding("basic");
        set({ onboardingStep: 0 });
      },
      finishOnboarding: (llm) => {
        dataSource.completeOnboarding(get().onboardingStrictness, llm);
        set({ onboardingStep: 0, widgetMode: "pill" });
      },

      setGoal: (text, source) => {
        const trimmed = text.trim().slice(0, GOAL_MAX_LEN);
        if (!trimmed) return;
        dataSource.setGoal(trimmed, source);
        if (source === "manual") {
          set((s) => ({
            recentGoals: [trimmed, ...s.recentGoals.filter((g) => g !== trimmed)].slice(0, 3),
          }));
        }
      },
      endSessionNow: () => dataSource.endSession("user"),
      pause10min: () => dataSource.pause10min(),
      resume: () => dataSource.resume(),
      updateSettings: (patch) => dataSource.updateSettings(patch),
      resetStats: () => dataSource.resetStats(),
      exportCsv: () => dataSource.exportCsv(),
      testLlmConnection: (provider, apiKey, model) =>
        dataSource.testLlmConnection(provider, apiKey, model),
      showOnboardingAgain: () => dataSource.showOnboardingAgain(),
      setPlayerRect: (rect) => set({ playerRect: rect }),
    };
  });

  // F-6 — 저장된 위젯 숨김 해제 시각 복원 (새로고침·브라우저 재시작 후에도 10분 유지)
  hydrateWidgetHiddenUntil(store);
  return store;
}

/**
 * 위젯 숨김 해제 시각을 chrome.storage.local에 기록/해제한다 (F-6).
 * chrome API가 없는 환경(단독 UI 개발·테스트)에서는 조용히 건너뛴다.
 */
function persistWidgetHiddenUntil(until: number): void {
  try {
    if (until > 0) {
      void chrome.storage.local.set({ [STORAGE_KEYS.widgetHiddenUntil]: until }).catch(() => {});
    } else {
      void chrome.storage.local.remove(STORAGE_KEYS.widgetHiddenUntil).catch(() => {});
    }
  } catch {
    // chrome API 부재 — 메모리 상태만 유지
  }
}

/** 저장된 위젯 숨김 해제 시각을 스토어에 복원한다 (F-6) */
function hydrateWidgetHiddenUntil(store: TtokbaroStore): void {
  try {
    void chrome.storage.local
      .get(STORAGE_KEYS.widgetHiddenUntil)
      .then((raw) => {
        const until = raw?.[STORAGE_KEYS.widgetHiddenUntil];
        if (typeof until === "number" && until > Date.now()) {
          store.setState({ widgetHiddenUntil: until });
        } else if (typeof until === "number") {
          chrome.storage.local.remove(STORAGE_KEYS.widgetHiddenUntil).catch(() => {}); // 만료분 청소
        }
      })
      .catch(() => {});
  } catch {
    // chrome API 부재 — 복원할 것 없음
  }
}
