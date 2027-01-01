/**
 * 똑바로 — 검색어 → 목적 정제 (FR-002)
 *
 * 기본 경로: 설정의 LLM 프로바이더(FR-008, 기본 Gemini gemini-3.5-flash-lite)로 검색어를
 * 50자 이내 한국어 목적문 1개로 정제.
 * 폴백: 키 미설정·LLM OFF·타임아웃(3초)·오류 시 불용어를 정리한 원문(auto-search-raw).
 * 정제는 재시도하지 않는다(FR-002).
 *
 * 프로바이더 어댑터·ping은 core/llm.ts가 소유한다. 여기선 프롬프트·파서만 담당하며,
 * 프롬프트 빌더(buildNormalizePrompt)와 응답 파서(parseNormalizeResponse)는
 * 순수 함수로 분리되어 mock fetch 없이도 테스트 가능하다.
 */
import { activeLlmConfig, llmComplete, parseGeminiResponse } from "./llm";
import { GOAL_MAX_LEN } from "./types";
import type { Settings } from "./types";
import { isStopword } from "./tokenize";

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

/** 모델 출력 청소: 코드펜스·접두어·따옴표·마침표 제거 후 50자 절단 (실패 시 null) */
export function cleanLlmText(raw: string): string | null {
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

/** Gemini generateContent 응답에서 목적문만 추출 (순수 함수, 실패 시 null) — 레거시 계약 유지 */
export function parseNormalizeResponse(payload: unknown): string | null {
  const text = parseGeminiResponse(payload);
  return text === null ? null : cleanLlmText(text);
}

/**
 * 키워드 폴백: 불용어 정리 + 50자 절단한 원문 (FR-002 폴백).
 * v0.1.4 — 조사 제거(stripParticles)를 여기서 쓰지 않는다: “호랑이”의 끝글자 “이”를
 * 조사로 오인해 “호랑”으로 왜곡하는 문제(feedback-3 · Notion #1) 때문이다. 어간 추정은
 * 판정 엔진(tokenize)이 목적·영상 양쪽에 같은 규칙으로 적용하므로 목적문 원문에는
 * 손대지 않아도 토큰 일치율이 유지된다. 폴백 목적문은 원문 단어를 그대로 보존한다.
 */
export function fallbackGoal(query: string): string {
  const words = query
    .normalize("NFC")
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => word.replace(/[.,!?;:~]+$/, ""))
    .filter((word) => word !== "" && !isStopword(word));
  const cleaned = words.join(" ");
  return truncateGoal(cleaned === "" ? query.trim() : cleaned);
}

/**
 * 검색어를 목적문으로 정제한다. LLM 호출은 core/llm.ts의 프로바이더 어댑터를 쓴다.
 * @param fetchImpl 테스트 주입용 fetch (기본 globalThis.fetch)
 */
export async function normalizeGoal(
  query: string,
  settings: Settings,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<NormalizeResult> {
  const trimmed = query.trim();
  if (trimmed === "") return { text: "", source: "auto-search-raw" };

  const cfg = activeLlmConfig(settings);
  if (settings.llmNormalize && cfg !== null) {
    try {
      const { systemInstruction, userPrompt } = buildNormalizePrompt(trimmed);
      const text = await llmComplete(
        cfg,
        { system: systemInstruction, user: userPrompt, temperature: 0, maxTokens: 200 },
        fetchImpl,
        LLM_TIMEOUT_MS,
      );
      if (text !== null) {
        const cleaned = cleanLlmText(text);
        if (cleaned !== null) return { text: cleaned, source: "auto-search-llm" };
      }
    } catch {
      // 타임아웃·네트워크 오류·응답 파싱 실패 → 폴백 (재시도 없음, FR-002)
    }
  }
  return { text: fallbackGoal(trimmed), source: "auto-search-raw" };
}
