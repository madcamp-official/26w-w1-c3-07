/**
 * 똑바로 — LLM 프로바이더 어댑터 (FR-008)
 *
 * 4개 프로바이더를 하나의 인터페이스(llmComplete)로 통일한다:
 * - Gemini:          generateContent (기존 normalizer 구현 흡수)
 * - OpenAI 호환:     chat/completions — OpenAI·OpenRouter 공용 (베이스 URL·헤더만 분기)
 * - Anthropic:       messages (x-api-key 헤더)
 *
 * 호출 규칙:
 * - 타임아웃은 AbortController로 강제(기본 8초). 실패는 예외 또는 null — 재시도 없음.
 * - HTTP 오류는 LlmHttpError로 구분해 [연결 테스트](pingLlm)가 사유를 판별한다:
 *   401/402/403 = 키 문제 / 404 = 모델 문제 / 그 외 = http.
 * - 프롬프트 빌더·응답 파서는 호출 측(normalizer/llmRelevance)이 소유한다.
 *
 * [연결 테스트]은 반드시 background 서비스 워커에서 실행한다(llm-ping 라우팅) —
 * 콘텐츠 스크립트(온보딩)는 origin CORS 제약을 받기 때문이다.
 */
import type { LlmProvider, Settings } from "./types";

// ---------- 프로바이더 카탈로그 ----------

export interface LlmModelOption {
  id: string;
  label: string;
  note?: string;
}

export interface ProviderInfo {
  id: LlmProvider;
  label: string;
  /** API 키 발급 안내 링크 */
  keyUrl: string;
  /** 무료 사용 가능 — 온보딩·설정 문구 표기용 */
  free: boolean;
  freeNote?: string;
  models: LlmModelOption[];
  defaultModel: string;
}

export const LLM_PROVIDERS: readonly ProviderInfo[] = [
  {
    id: "gemini",
    label: "Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    free: true,
    freeNote: "무료 티어는 하루 소수 회 수준으로 빠듯해요",
    models: [
      { id: "gemini-3.5-flash-lite", label: "3.5 Flash-Lite (기본·빠름)" },
      { id: "gemini-3.8-flash", label: "3.8 Flash (최신)" },
      { id: "gemini-3.1-flash-lite", label: "3.1 Flash-Lite (이전 경량)" },
    ],
    defaultModel: "gemini-3.5-flash-lite",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
    free: true,
    freeNote: "무료 모델 하루 약 50회 · 목록은 수시로 변동해요",
    models: [
      { id: "openrouter/free", label: "자동 무료 라우팅 (기본)", note: "요청마다 가용 무료 모델로 연결" },
      { id: "z-ai/glm-5.3", label: "GLM 5.3 (무료·추론)" },
    ],
    defaultModel: "openrouter/free",
  },
  {
    id: "openai",
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    free: false,
    models: [
      { id: "gpt-6-luna", label: "GPT-6 Luna (기본·경량)" },
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol (범용)" },
      { id: "gpt-6.3-astra", label: "GPT-6.3 Astra (최고 성능)" },
    ],
    defaultModel: "gpt-6-luna",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    free: false,
    models: [
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (기본·경량)" },
      { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6 (범용)" },
      { id: "claude-opus-5-6", label: "Claude Opus 5.6 (최고 성능)" },
    ],
    defaultModel: "claude-haiku-5-5",
  },
];

export function providerInfo(provider: LlmProvider): ProviderInfo {
  const info = LLM_PROVIDERS.find((p) => p.id === provider);
  if (info === undefined) throw new Error(`알 수 없는 LLM 프로바이더: ${provider}`);
  return info;
}

/** "" 는 프로바이더 기본 모델로 해석한다 */
export function resolveModel(provider: LlmProvider, model: string): string {
  const info = providerInfo(provider);
  return model.trim() === "" ? info.defaultModel : model.trim();
}

// ---------- 호출 인터페이스 ----------

export interface LlmClientConfig {
  provider: LlmProvider;
  model: string;
  apiKey: string;
}

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}

/** HTTP 오류 — [연결 테스트]의 실패 사유 구분(모델/키/네트워크)에 쓴다 */
export class LlmHttpError extends Error {
  readonly status: number;
  readonly provider: LlmProvider;
  constructor(status: number, provider: LlmProvider) {
    super(`LLM(${provider}) HTTP ${status}`);
    this.name = "LlmHttpError";
    this.status = status;
    this.provider = provider;
  }
}

/** [연결 테스트] 결과 — 사유 구분: 401/402/403=키 / 404=모델 / 그 외 예외=네트워크 */
export interface LlmPingResult {
  ok: boolean;
  provider: LlmProvider;
  model: string;
  reason: "none" | "model" | "key" | "response" | "http" | "network";
  message: string;
}

const OPENAI_BASE = "https://api.openai.com/v1/chat/completions";
const OPENROUTER_BASE = "https://openrouter.ai/api/v1/chat/completions";
const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
/** OpenRouter 권장 어트리뷰션 헤더 — 앱 식별 */
const OPENROUTER_REFERER = "https://github.com/madcamp-official/26w-w1-c3-07";

/** Gemini generateContent 응답에서 텍스트만 추출 (순수 함수, 실패 시 null) */
export function parseGeminiResponse(payload: unknown): string | null {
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
  return text === "" ? null : text;
}

/** OpenAI 호환 chat/completions 응답에서 텍스트만 추출 (순수 함수, 실패 시 null) */
export function parseChatCompletionsResponse(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (typeof first !== "object" || first === null) return null;
  const content = (first as { message?: unknown }).message;
  if (typeof content !== "object" || content === null) return null;
  const text = (content as { content?: unknown }).content;
  return typeof text === "string" && text !== "" ? text : null;
}

/** Anthropic messages 응답에서 텍스트만 추출 (순수 함수, 실패 시 null) */
export function parseAnthropicResponse(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const blocks = (payload as { content?: unknown }).content;
  if (!Array.isArray(blocks)) return null;
  const text = blocks
    .map((block) =>
      typeof block === "object" && block !== null && (block as { type?: unknown }).type === "text"
        ? (block as { text?: unknown }).text
        : "",
    )
    .filter((chunk): chunk is string => typeof chunk === "string")
    .join("");
  return text === "" ? null : text;
}

/**
 * 프로바이더 공통 완성 호출 — 지정한 프로바이더에 system+user 프롬프트를 보내 텍스트를 받는다.
 * @param fetchImpl 테스트 주입용 fetch (기본 globalThis.fetch)
 * @param timeoutMs AbortController 타임아웃 (기본 8초)
 * @throws LlmHttpError (HTTP 오류) — 그 외 실패는 네트워크 예외 그대로
 */
export async function llmComplete(
  cfg: LlmClientConfig,
  req: LlmRequest,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = 8000,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = endpointOf(cfg);
    const response = await fetchImpl(url, {
      method: "POST",
      headers: headersOf(cfg),
      body: JSON.stringify(bodyOf(cfg, req)),
      signal: controller.signal,
    });
    if (!response.ok) throw new LlmHttpError(response.status, cfg.provider);
    const payload: unknown = await response.json();
    return parseResponseOf(cfg.provider, payload);
  } finally {
    clearTimeout(timer);
  }
}

function endpointOf(cfg: LlmClientConfig): string {
  switch (cfg.provider) {
    case "gemini":
      return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        cfg.model,
      )}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    case "openrouter":
      return OPENROUTER_BASE;
    case "openai":
      return OPENAI_BASE;
    case "anthropic":
      return ANTHROPIC_BASE;
  }
}

function headersOf(cfg: LlmClientConfig): Record<string, string> {
  switch (cfg.provider) {
    case "gemini":
      return { "Content-Type": "application/json" };
    case "openrouter":
      return {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
        "HTTP-Referer": OPENROUTER_REFERER,
        "X-Title": "Ttokbaro",
      };
    case "openai":
      return { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` };
    case "anthropic":
      return {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      };
  }
}

function bodyOf(cfg: LlmClientConfig, req: LlmRequest): Record<string, unknown> {
  const maxTokens = req.maxTokens ?? 200;
  const temperature = req.temperature ?? 0;
  switch (cfg.provider) {
    case "gemini":
      return {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ parts: [{ text: req.user }] }],
        // thinkingConfig(thinkingBudget:0)는 gemini-3.5-flash-lite에서 400을 유발한다(F-8 실측) — 미포함
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      };
    case "openrouter":
    case "openai":
      return {
        model: cfg.model,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        temperature,
        max_tokens: maxTokens,
      };
    case "anthropic":
      return {
        model: cfg.model,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        temperature,
        max_tokens: maxTokens,
      };
  }
}

function parseResponseOf(provider: LlmProvider, payload: unknown): string | null {
  switch (provider) {
    case "gemini":
      return parseGeminiResponse(payload);
    case "openrouter":
    case "openai":
      return parseChatCompletionsResponse(payload);
    case "anthropic":
      return parseAnthropicResponse(payload);
  }
}

// ---------- 설정 → 활성 클라이언트 ----------

/** 설정에서 현재 프로바이더의 키를 꺼낸다 */
export function apiKeyOf(settings: Pick<Settings, "apiKeys">, provider: LlmProvider): string {
  return settings.apiKeys[provider].trim();
}

/** 설정의 활성 LLM 구성 — 키가 비어 있으면 null (LLM 미사용) */
export function activeLlmConfig(
  settings: Pick<Settings, "llmProvider" | "llmModel" | "apiKeys">,
): LlmClientConfig | null {
  const provider = settings.llmProvider;
  const apiKey = apiKeyOf(settings, provider);
  if (apiKey === "") return null;
  return { provider, model: resolveModel(provider, settings.llmModel), apiKey };
}

/**
 * [연결 테스트] — 주어진 구성으로 실제 호출 1회 (F-8 패턴의 4프로바이더 일반화).
 * HTTP 200 + 응답 파싱 성공이면 유효한 키로 본다. 실패 사유를 구분해 돌려준다.
 */
export async function pingLlm(
  cfg: LlmClientConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<LlmPingResult> {
  let text: string | null = null;
  try {
    text = await llmComplete(cfg, { system: "연결 테스트", user: "연결 테스트", maxTokens: 32 }, fetchImpl, 5000);
  } catch (error) {
    if (error instanceof LlmHttpError) {
      const providerLabel = providerInfo(cfg.provider).label;
      if (error.status === 404) {
        return {
          ok: false,
          provider: cfg.provider,
          model: cfg.model,
          reason: "model",
          message: `연결 실패 (HTTP 404) — 모델(${cfg.model})을 ${providerLabel}에서 사용할 수 없어요. 다른 모델을 선택해 주세요.`,
        };
      }
      if (error.status === 401 || error.status === 402 || error.status === 403) {
        return {
          ok: false,
          provider: cfg.provider,
          model: cfg.model,
          reason: "key",
          message: `연결 실패 (HTTP ${error.status}) — API 키 형식 또는 권한을 다시 확인해 주세요.`,
        };
      }
      return {
        ok: false,
        provider: cfg.provider,
        model: cfg.model,
        reason: "http",
        message: `연결 실패 (HTTP ${error.status}) — 잠시 후 다시 시도해 주세요.`,
      };
    }
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      reason: "network",
      message: "연결 실패 — 네트워크 상태를 확인해 주세요.",
    };
  }
  if (text === null) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      reason: "response",
      message: "연결은 됐지만 응답을 이해하지 못했어요 — 다른 모델을 시도해 보세요.",
    };
  }
  return {
    ok: true,
    provider: cfg.provider,
    model: cfg.model,
    reason: "none",
    message: `연결 성공 — ${providerInfo(cfg.provider).label} ${cfg.model}`,
  };
}
