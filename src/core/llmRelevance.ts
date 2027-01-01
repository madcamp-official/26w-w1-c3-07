/**
 * 똑바로 — 경계 케이스 LLM 관련성 판정 (FR-010)
 *
 * 휴리스틱 판정이 애매하거나(경계 35~54점) 맥락 있는 이탈(검색 직후·재생목록 시청)일 때
 * LLM에게 의미 판정을 맡긴다:
 * - 캐시: videoId + 목적 해시 → 판정 (최대 300건 FIFO) — 같은 영상 재판정 시 API 미호출
 * - 일일 예산: 실 API 호출 하루 40회 상한(자정 초기화) — 무료 티어 보존
 * - fail-open: 타임아웃(4초)·오류·파싱 실패 시 휴리스틱 판정 유지 (재시도 없음)
 *
 * 점수 매핑: LLM band → 표시 점수 고정값(부합 75 / 경계 45 / 이탈 15).
 * 점수는 표시·로그용이고 band가 경고·집계를 결정하므로 가짜 정밀도를 만들지 않는다.
 */
import { llmComplete } from "./llm";
import type { LlmClientConfig, LlmPingResult } from "./llm";
import { STORAGE_KEYS } from "./types";
import type { DriftAssessment, Goal, VideoSignal } from "./types";
import type { StorageLike } from "./storage";

/** LLM 판정 요청 타임아웃 — 이 안에 응답이 없으면 휴리스틱을 그대로 쓴다 */
export const LLM_RELEVANCE_TIMEOUT_MS = 4000;
/** 일일 실 API 호출 상한 (FR-010) */
export const LLM_DAILY_BUDGET = 40;
/** 판정 캐시 최대 항목 수 (FIFO) */
export const LLM_VERDICT_CACHE_MAX = 300;
/** 판정 캐시 항목 수명 — 오래된 판정(모델·DOM 변화)은 재판정한다 */
export const LLM_VERDICT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** LLM band → 표시 점수 고정값 (FR-010 점수 매핑) */
const BAND_SCORE: Record<VerdictBand, number> = { "on-goal": 75, borderline: 45, drift: 15 };

export type VerdictBand = DriftAssessment["band"];

/** LLM 판정 결과 — 저장 시 at·provider·model이 덧붙는다 */
export interface LlmVerdict {
  band: VerdictBand;
  reason: string;
  /** 판정 시각 (epoch ms) */
  at: number;
  /** 판정에 쓴 프로바이더·모델 (리포트·디버그용) */
  provider?: string;
  model?: string;
}

// ---------- 프롬프트·파서 (순수 함수) ----------

export function buildRelevanceSystemPrompt(): string {
  return [
    "너는 유튜브 시청 세션의 '목적'과 '현재 영상'의 관련성을 판정하는 심판이다.",
    "판정 기준:",
    "1. 영상이 목적의 주제를 본질적으로 다루면 \"on-goal\" (같은 단어가 아니어도 의미상 관련이면 관련이다)",
    "2. 목적과 무관한 딴길이면 \"drift\"",
    "3. 판단이 서지 않으면 \"borderline\"",
    "출력은 다음 JSON 형식 정확히 1개다. 부가 설명·코드펜스·따옴표 금지:",
    "{\"band\":\"on-goal|borderline|drift\",\"reason\":\"한국어 근거 한 문장(40자 이내)\"}",
  ].join("\n");
}

export function buildRelevanceUserPrompt(goal: string, signal: VideoSignal): string {
  const lines = [
    `[세션 목적] ${goal}`,
    `[영상 제목] ${signal.title}`,
    `[채널] ${signal.channel}`,
  ];
  if (signal.tags.length > 0) lines.push(`[태그] ${signal.tags.join(", ")}`);
  if (signal.playlist !== undefined && signal.playlist !== "") lines.push(`[재생목록] ${signal.playlist}`);
  return lines.join("\n");
}

/** 모델 출력 → 판정. 코드펜스·전후 잡설 허용, JSON이 아니면 null (fail-open) */
export function parseRelevanceResponse(raw: string): Pick<LlmVerdict, "band" | "reason"> | null {
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced !== null) text = fenced[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const { band, reason } = parsed as { band?: unknown; reason?: unknown };
    if (band !== "on-goal" && band !== "borderline" && band !== "drift") return null;
    const reasonText =
      typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    return { band, reason: reasonText === "" ? "LLM 판정" : reasonText };
  } catch {
    return null;
  }
}

// ---------- 캐시 키 (videoId + 목적 해시) ----------

/** 목적문용 간단 해시(djb2) — SW 동기 컨텍스트에서 쓸 수 있어야 한다 */
export function goalHash(goal: string): string {
  let hash = 5381;
  for (let i = 0; i < goal.length; i += 1) {
    hash = ((hash << 5) + hash + goal.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export function verdictCacheKey(videoId: string, goal: string): string {
  return `${videoId}:${goalHash(goal)}`;
}

// ---------- 저장소 (캐시 + 일일 사용량) ----------

/** 당일 0시 (local) epoch ms — background/session.ts와 동일한 일 단위 경계 */
function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

interface LlmUsage {
  dayStart: number;
  count: number;
}

/** 판정 캐시·일일 사용량의 storage 래퍼 — StorageLike 주입으로 vitest에서 검증한다 */
export class LlmRelevanceStore {
  constructor(private readonly storage: StorageLike, private readonly now: () => number = Date.now) {}

  async getVerdict(key: string): Promise<LlmVerdict | null> {
    const raw = (await this.storage.get([STORAGE_KEYS.llmVerdicts]))[STORAGE_KEYS.llmVerdicts];
    if (typeof raw !== "object" || raw === null) return null;
    const verdict = (raw as Record<string, unknown>)[key];
    if (typeof verdict !== "object" || verdict === null) return null;
    const v = verdict as Record<string, unknown>;
    if (v.band !== "on-goal" && v.band !== "borderline" && v.band !== "drift") return null;
    // TTL 만료 판정은 무효 — 재판정 대상 (오탐이 캐시로 굳는 것을 막는다)
    if (typeof v.at === "number" && this.now() - v.at > LLM_VERDICT_TTL_MS) return null;
    return {
      band: v.band,
      reason: typeof v.reason === "string" ? v.reason : "LLM 판정",
      at: typeof v.at === "number" ? v.at : 0,
      provider: typeof v.provider === "string" ? v.provider : undefined,
      model: typeof v.model === "string" ? v.model : undefined,
    };
  }

  /** 판정 저장 — 최대 300건, 초과분은 삽입 순(FIFO)으로 제거한다 */
  async putVerdict(key: string, verdict: LlmVerdict): Promise<void> {
    const raw = (await this.storage.get([STORAGE_KEYS.llmVerdicts]))[STORAGE_KEYS.llmVerdicts];
    const cache: Record<string, LlmVerdict> =
      typeof raw === "object" && raw !== null ? { ...(raw as Record<string, LlmVerdict>) } : {};
    cache[key] = verdict;
    const keys = Object.keys(cache);
    if (keys.length > LLM_VERDICT_CACHE_MAX) {
      for (const stale of keys.slice(0, keys.length - LLM_VERDICT_CACHE_MAX)) delete cache[stale];
    }
    await this.storage.set({ [STORAGE_KEYS.llmVerdicts]: cache });
  }

  /** 오늘의 사용량 — 날짜가 바뀌면 0으로 재설정한다 */
  async usageToday(): Promise<number> {
    const raw = (await this.storage.get([STORAGE_KEYS.llmUsage]))[STORAGE_KEYS.llmUsage];
    if (typeof raw !== "object" || raw === null) return 0;
    const usage = raw as Partial<LlmUsage>;
    if (typeof usage.dayStart !== "number" || usage.dayStart !== startOfDay(this.now())) return 0;
    return typeof usage.count === "number" ? usage.count : 0;
  }

  /** 실제 API 호출 1회를 기록한다 (캐시 히트는 기록하지 않는다) */
  async recordUsage(): Promise<void> {
    const dayStart = startOfDay(this.now());
    const count = await this.usageToday();
    await this.storage.set({ [STORAGE_KEYS.llmUsage]: { dayStart, count: count + 1 } satisfies LlmUsage });
  }
}

// ---------- LLM 판정 호출 ----------

/**
 * 경계 케이스 의미 판정 — llmComplete를 쓰되 여기서는 실패를 null로 삼킨다(fail-open).
 * @param fetchImpl 테스트 주입용 fetch
 */
export async function classifyRelevance(
  signal: VideoSignal,
  goal: Goal,
  cfg: LlmClientConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Pick<LlmVerdict, "band" | "reason"> | null> {
  try {
    const text = await llmComplete(
      cfg,
      {
        system: buildRelevanceSystemPrompt(),
        user: buildRelevanceUserPrompt(goal.text, signal),
        temperature: 0,
        maxTokens: 120,
      },
      fetchImpl,
      LLM_RELEVANCE_TIMEOUT_MS,
    );
    if (text === null) return null;
    return parseRelevanceResponse(text);
  } catch {
    // 타임아웃·네트워크·HTTP 오류 — fail-open (재시도 없음)
    return null;
  }
}

/** LLM 판정 → DriftAssessment (점수 고정 매핑 + 근거 문구) */
export function verdictToAssessment(
  verdict: Pick<LlmVerdict, "band" | "reason" | "provider" | "model">,
  videoId: string,
  fromCache: boolean,
): DriftAssessment {
  const source = verdict.model !== undefined ? `${verdict.provider ?? ""} ${verdict.model}`.trim() : "LLM";
  return {
    score: BAND_SCORE[verdict.band],
    band: verdict.band,
    reasons: [`LLM 의미 판정(${source})${fromCache ? " — 캐시" : ""}: ${verdict.reason}`],
    videoId,
    engine: "llm",
  };
}

/** pingLlm 재수출 — 연결 테스트 UI가 한 곳에서 임포트할 수 있게 (llm.ts 소유) */
export type { LlmPingResult };
