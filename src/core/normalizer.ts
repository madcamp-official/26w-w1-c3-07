/**
 * 똑바로 — 검색어 → 목적 정제 (FR-002)
 *
 * 기본 경로: Gemini API(gemini-3.5-flash-lite)로 검색어를 50자 이내 한국어 목적문 1개로 정제.
 * 폴백: 키 미설정·LLM OFF·타임아웃(3초)·오류 시 불용어를 정리한 원문(auto-search-raw).
 * 정제는 재시도하지 않는다(FR-002).
 *
 * 프롬프트 빌더(buildNormalizePrompt)와 응답 파서(parseNormalizeResponse)는
 * 순수 함수로 분리되어 mock fetch 없이도 테스트 가능하다.
 */
import { GOAL_MAX_LEN } from "./types";
import type { Settings } from "./types";
import { isStopword, stripParticles } from "./tokenize";

/** F-8 — gemini-2.5-flash는 신규 키에서 404. QA가 동일 키로 200 검증한 라이트 모델을 쓴다. */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";

const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/** Gemini HTTP 오류 — 연결 테스트의 실패 사유 구분(모델/키/네트워크)에 쓴다 */
export class GeminiHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Gemini HTTP ${status}`);
    this.name = "GeminiHttpError";
    this.status = status;
  }
}

/** [연결 테스트] 결과 — 사유 구분(F-8): 404=모델 문제 / 400·403=키 문제 / 그 외 예외=네트워크 */
export interface GeminiPingResult {
  ok: boolean;
  model: string;
  reason: "none" | "model" | "key" | "response" | "http" | "network";
  message: string;
}

/** FR-002: 응답 목표 1.5초, 상한 3초 타임아웃 */
const LLM_TIMEOUT_MS = 3000;

export type NormalizedGoalSource = "auto-search-llm" | "auto-search-raw";

export interface NormalizeResult {
  text: string;
  source: NormalizedGoalSource;
}

/** 50자 초과 시 앞 50자 + "…" (FR-002 규칙) */
export function truncateGoal(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= GOAL_MAX_LEN) return trimmed;
  return `${trimmed.slice(0, GOAL_MAX_LEN)}…`;
}

/** FR-002 판단 기준이 내장된 시스템 프롬프트 */
export function buildSystemPrompt(): string {
  return [
    "너는 유튜브 검색어를 '이번 시청 세션의 목적문'으로 정제하는 도우미다.",
    "판단 기준:",
    "1. 원문이 이미 간결한 목적문(명사형 주제, 강의명·영상명 등)이면 원문을 그대로 채택한다.",
    "2. 장황한 문장형·질문형 검색어는 의도를 보존하는 한 줄 목적문으로 정제한다.",
    "3. 판단이 불확실하면 원문을 그대로 유지한다. 목적을 왜곡하지 않는 것이 최우선이다.",
    "4. 출력은 50자 이내의 한국어 목적문 정확히 1개. 부가 설명, 따옴표, 마침표는 금지한다.",
  ].join("\n");
}

/** 요청 본문에 들어갈 프롬프트 (순수 함수) */
export function buildNormalizePrompt(query: string): {
  systemInstruction: string;
  userPrompt: string;
} {
  return { systemInstruction: buildSystemPrompt(), userPrompt: query };
}

/** Gemini generateContent 응답에서 목적문만 추출 (순수 함수, 실패 시 null) */
export function parseNormalizeResponse(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const first = candidates[0];
  if (typeof first !== "object" || first === null) return null;
  const content = (first as { content?: unknown }).content;
  if (typeof content !== "object" || content === null) return null;
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .map((part) =>
      typeof part === "object" && part !== null && typeof (part as { text?: unknown }).text === "string"
        ? (part as { text: string }).text
        : "",
    )
    .join("");
  return cleanLlmText(text);
}

/** 모델 출력 청소: 코드펜스·접두어·따옴표·마침표 제거 후 50자 절단 */
function cleanLlmText(raw: string): string | null {
  let text = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  text = text.replace(/```[a-z]*\s*/gi, "").trim();
  text = text.replace(/^(?:목적|목표|정리)\s*[:：]\s*/, "");
  for (let i = 0; i < 2; i += 1) {
    text = text.replace(/^["'“”‘’「『`]/, "").replace(/["'“”‘’」』`]$/, "").trim();
  }
  text = text.replace(/[.。]$/, "").trim();
  if (text === "") return null;
  return truncateGoal(text);
}

/** 키워드 폴백: 불용어·조사 대략 정리 + 50자 절단한 원문 (FR-002 폴백) */
export function fallbackGoal(query: string): string {
  const words = query
    .normalize("NFC")
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => word.replace(/[.,!?;:~]+$/, ""))
    .map((word) => stripParticles(word))
    .filter((word) => word !== "" && !isStopword(word));
  const cleaned = words.join(" ");
  return truncateGoal(cleaned === "" ? query.trim() : cleaned);
}

/**
 * 검색어를 목적문으로 정제한다.
 * @param fetchImpl 테스트 주입용 fetch (기본 globalThis.fetch)
 */
export async function normalizeGoal(
  query: string,
  settings: Settings,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<NormalizeResult> {
  const trimmed = query.trim();
  if (trimmed === "") return { text: "", source: "auto-search-raw" };

  if (settings.llmNormalize && settings.geminiApiKey !== "") {
    try {
      const text = await requestGemini(trimmed, settings.geminiApiKey, fetchImpl);
      if (text !== null) return { text, source: "auto-search-llm" };
    } catch {
      // 타임아웃·네트워크 오류·응답 파싱 실패 → 폴백 (재시도 없음, FR-002)
    }
  }
  return { text: fallbackGoal(trimmed), source: "auto-search-raw" };
}

/** Gemini 호출 — 3초 AbortController 타임아웃. 실패 시 예외 또는 null. */
async function requestGemini(
  query: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const { systemInstruction, userPrompt } = buildNormalizePrompt(query);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ parts: [{ text: userPrompt }] }],
        // thinkingConfig(thinkingBudget:0)는 gemini-3.5-flash-lite에서 400
        // INVALID_ARGUMENT를 유발하므로 보내지 않는다(F-8 실측 — 미포함 시 0.9초 응답).
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 200,
        },
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new GeminiHttpError(response.status);
    const payload: unknown = await response.json();
    return parseNormalizeResponse(payload);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * S6 설정 [연결 테스트] — 주어진 키로 실제 Gemini 호출 1회.
 * HTTP 200 + 응답 파싱 성공이면 유효한 키로 본다. (3초 타임아웃 동일)
 * 실패 시 예외를 삼키고 사유(model/key/network/http/response)를 구분해 돌려준다(F-8).
 * @param fetchImpl 테스트 주입용 fetch (기본 globalThis.fetch)
 */
export async function pingGemini(
  apiKey: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<GeminiPingResult> {
  let text: string | null = null;
  try {
    text = await requestGemini("연결 테스트", apiKey, fetchImpl);
  } catch (error) {
    if (error instanceof GeminiHttpError) {
      if (error.status === 404) {
        return {
          ok: false,
          model: GEMINI_MODEL,
          reason: "model",
          message: `연결 실패 (HTTP 404) — API 키가 아닌 모델 문제예요. 이 키에서 모델(${GEMINI_MODEL})을 사용할 수 없어 확장 업데이트가 필요해요.`,
        };
      }
      if (error.status === 400 || error.status === 403) {
        return {
          ok: false,
          model: GEMINI_MODEL,
          reason: "key",
          message: `연결 실패 (HTTP ${error.status}) — API 키 형식 또는 권한을 다시 확인해 주세요.`,
        };
      }
      return {
        ok: false,
        model: GEMINI_MODEL,
        reason: "http",
        message: `연결 실패 (HTTP ${error.status}) — 잠시 후 다시 시도해 주세요.`,
      };
    }
    return {
      ok: false,
      model: GEMINI_MODEL,
      reason: "network",
      message: "네트워크 오류예요. 잠시 후 다시 시도해 주세요.",
    };
  }
  if (text === null) {
    return {
      ok: false,
      model: GEMINI_MODEL,
      reason: "response",
      message: "연결은 됐지만 모델 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.",
    };
  }
  return {
    ok: true,
    model: GEMINI_MODEL,
    reason: "none",
    message: `연결 성공! 사용 모델: ${GEMINI_MODEL}`,
  };
}
