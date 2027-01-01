/**
 * core/llm.ts 단위 테스트 (FR-008) —
 * 4개 프로바이더 어댑터의 요청 형태·응답 파서·ping 사유 구분·설정 해석을 검증한다.
 */
import { describe, expect, it, vi } from "vitest";
import {
  LLM_PROVIDERS,
  LlmHttpError,
  activeLlmConfig,
  llmComplete,
  parseAnthropicResponse,
  parseChatCompletionsResponse,
  parseGeminiResponse,
  pingLlm,
  providerInfo,
  resolveModel,
} from "./llm";
import { DEFAULT_SETTINGS } from "./types";
import type { LlmClientConfig, LlmRequest } from "./llm";
import type { Settings } from "./types";

const geminiJson = (text: string): unknown => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
});
const chatJson = (text: string): unknown => ({
  choices: [{ message: { role: "assistant", content: text } }],
});
const anthropicJson = (text: string): unknown => ({
  content: [{ type: "text", text }],
});

const REQ: LlmRequest = { system: "시스템", user: "사용자", temperature: 0, maxTokens: 100 };

/** fetch 목 — URL·헤더·바디를 기록하고 지정 응답을 돌려준다 */
function recorderFetch(payload: unknown, status = 200) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const fetchMock: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return { ok: status < 400, status, json: async () => payload } as unknown as Response;
  }) as typeof fetch;
  return { fetchMock, calls };
}

describe("프로바이더 카탈로그", () => {
  it("4종 프로바이더가 모두 기본 모델·발급 링크를 갖는다", () => {
    expect(LLM_PROVIDERS.map((p) => p.id)).toEqual(["gemini", "openrouter", "openai", "anthropic"]);
    for (const p of LLM_PROVIDERS) {
      expect(p.defaultModel).not.toBe("");
      expect(p.models.some((m) => m.id === p.defaultModel)).toBe(true);
      expect(p.keyUrl).toMatch(/^https:\/\//);
    }
  });

  it("resolveModel: 빈 문자열은 프로바이더 기본 모델로 해석한다", () => {
    expect(resolveModel("gemini", "")).toBe("gemini-3.5-flash-lite");
    expect(resolveModel("openrouter", "")).toBe("openrouter/free");
    expect(resolveModel("openai", "")).toBe("gpt-6-luna");
    expect(resolveModel("anthropic", "")).toBe("claude-haiku-5-5");
    expect(resolveModel("gemini", " gemini-3.8-flash ")).toBe("gemini-3.8-flash");
  });

  it("providerInfo: 알 수 없는 프로바이저는 예외", () => {
    expect(() => providerInfo("nope" as never)).toThrow();
  });
});

describe("어댑터 요청 형태 (FR-008)", () => {
  it("Gemini: generateContent 엔드포인트 + key 쿼리 + thinkingConfig 미포함 (F-8)", async () => {
    const { fetchMock, calls } = recorderFetch(geminiJson("응답"));
    const cfg: LlmClientConfig = { provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "k" };
    const text = await llmComplete(cfg, REQ, fetchMock);
    expect(text).toBe("응답");
    expect(calls[0].url).toContain("models/gemini-3.5-flash-lite:generateContent");
    expect(calls[0].url).toContain("key=k");
    expect(JSON.stringify(calls[0].body)).not.toContain("thinkingConfig");
    expect(calls[0].body.generationConfig).toMatchObject({ temperature: 0, maxOutputTokens: 100 });
    expect((calls[0].body.systemInstruction as { parts: unknown[] }).parts).toHaveLength(1);
  });

  it("OpenAI: Bearer 인증 + chat/completions 메시지 형태", async () => {
    const { fetchMock, calls } = recorderFetch(chatJson("응답"));
    const cfg: LlmClientConfig = { provider: "openai", model: "gpt-6-luna", apiKey: "sk" };
    const text = await llmComplete(cfg, REQ, fetchMock);
    expect(text).toBe("응답");
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].headers.Authorization).toBe("Bearer sk");
    expect(calls[0].body).toMatchObject({ model: "gpt-6-luna", max_tokens: 100, temperature: 0 });
    expect((calls[0].body.messages as unknown[])[0]).toEqual({ role: "system", content: "시스템" });
  });

  it("OpenRouter: OpenAI와 같은 형태 + 어트리뷰션 헤더", async () => {
    const { fetchMock, calls } = recorderFetch(chatJson("응답"));
    const cfg: LlmClientConfig = { provider: "openrouter", model: "openrouter/free", apiKey: "or" };
    const text = await llmComplete(cfg, REQ, fetchMock);
    expect(text).toBe("응답");
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0].headers.Authorization).toBe("Bearer or");
    expect(typeof calls[0].headers["HTTP-Referer"]).toBe("string");
    expect(calls[0].body).toMatchObject({ model: "openrouter/free" });
  });

  it("Anthropic: x-api-key 헤더 + messages API 형태", async () => {
    const { fetchMock, calls } = recorderFetch(anthropicJson("응답"));
    const cfg: LlmClientConfig = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "ak" };
    const text = await llmComplete(cfg, REQ, fetchMock);
    expect(text).toBe("응답");
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[0].headers["x-api-key"]).toBe("ak");
    expect(calls[0].headers["anthropic-version"]).toBe("2023-06-01");
    expect(calls[0].body).toMatchObject({ model: "claude-haiku-5-5", system: "시스템", max_tokens: 100 });
    expect((calls[0].body.messages as unknown[])[0]).toEqual({ role: "user", content: "사용자" });
  });

  it("HTTP 오류 → LlmHttpError(상태·프로바이더 보존)", async () => {
    const { fetchMock } = recorderFetch({}, 500);
    const cfg: LlmClientConfig = { provider: "openai", model: "gpt-6-luna", apiKey: "sk" };
    await expect(llmComplete(cfg, REQ, fetchMock)).rejects.toBeInstanceOf(LlmHttpError);
    await expect(llmComplete(cfg, REQ, fetchMock)).rejects.toMatchObject({ status: 500, provider: "openai" });
  });
});

describe("응답 파서 (순수 함수)", () => {
  it("parseGeminiResponse: parts 결합, 빈/오형식 → null", () => {
    expect(parseGeminiResponse(geminiJson("가나"))).toBe("가나");
    expect(parseGeminiResponse(geminiJson(""))).toBeNull();
    expect(parseGeminiResponse({ candidates: [] })).toBeNull();
    expect(parseGeminiResponse(null)).toBeNull();
  });

  it("parseChatCompletionsResponse: message.content, 누락 → null", () => {
    expect(parseChatCompletionsResponse(chatJson("답"))).toBe("답");
    expect(parseChatCompletionsResponse({ choices: [] })).toBeNull();
    expect(parseChatCompletionsResponse({ choices: [{ message: { content: null } }] })).toBeNull();
  });

  it("parseAnthropicResponse: text 블록 결합, 비-text 무시", () => {
    expect(parseAnthropicResponse(anthropicJson("답"))).toBe("답");
    expect(parseAnthropicResponse({ content: [{ type: "tool_use" }, { type: "text", text: "부분" }] })).toBe("부분");
    expect(parseAnthropicResponse({})).toBeNull();
  });
});

describe("activeLlmConfig (설정 → 활성 클라이언트)", () => {
  const withKeys = (provider: Settings["llmProvider"], keys: Partial<Settings["apiKeys"]>): Settings => ({
    ...DEFAULT_SETTINGS,
    llmProvider: provider,
    apiKeys: { ...DEFAULT_SETTINGS.apiKeys, ...keys },
  });

  it("활성 프로바이더의 키가 있으면 구성 반환 — 모델은 기본값 해석", () => {
    const cfg = activeLlmConfig(withKeys("openai", { openai: " sk " }));
    expect(cfg).toEqual({ provider: "openai", model: "gpt-6-luna", apiKey: "sk" });
  });

  it("키가 비어 있으면 null — LLM 미사용", () => {
    expect(activeLlmConfig(DEFAULT_SETTINGS)).toBeNull();
    // 다른 프로바이더 키가 있어도 활성 프로바이더 키가 없으면 null
    expect(activeLlmConfig(withKeys("anthropic", { openai: "x" }))).toBeNull();
  });

  it("llmModel 지정 시 그 모델을 쓴다", () => {
    const settings = { ...withKeys("gemini", { gemini: "g" }), llmModel: "gemini-3.8-flash" };
    expect(activeLlmConfig(settings)).toEqual({ provider: "gemini", model: "gemini-3.8-flash", apiKey: "g" });
  });
});

describe("pingLlm (F-8 사유 구분의 4프로바이더 일반화)", () => {
  const cfg: LlmClientConfig = { provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "test-key" };

  it("성공 시 ok=true + 모델명이 메시지에 표기된다", async () => {
    const { fetchMock } = recorderFetch(geminiJson("연결 테스트 응답"));
    const result = await pingLlm(cfg, fetchMock);
    expect(result.ok).toBe(true);
    expect(result.model).toBe("gemini-3.5-flash-lite");
    expect(result.message).toContain("gemini-3.5-flash-lite");
  });

  it("HTTP 404 → 사유 model", async () => {
    const { fetchMock } = recorderFetch({}, 404);
    const result = await pingLlm(cfg, fetchMock);
    expect(result.reason).toBe("model");
    expect(result.message).toContain("모델");
  });

  it("HTTP 401/402/403 → 사유 key — 키 형식 안내", async () => {
    for (const status of [401, 402, 403]) {
      const { fetchMock } = recorderFetch({}, status);
      const result = await pingLlm(cfg, fetchMock);
      expect(result.reason).toBe("key");
      expect(result.message).toContain("키");
    }
  });

  it("HTTP 429 등 기타 → 사유 http", async () => {
    const { fetchMock } = recorderFetch({}, 429);
    const result = await pingLlm(cfg, fetchMock);
    expect(result.reason).toBe("http");
    expect(result.message).toContain("429");
  });

  it("네트워크 예외 → 사유 network", async () => {
    const fetchMock: typeof fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const result = await pingLlm(cfg, fetchMock);
    expect(result.reason).toBe("network");
    expect(result.message).toContain("네트워크");
  });

  it("200이지만 응답 해석 실패 → 사유 response", async () => {
    const { fetchMock } = recorderFetch({});
    const result = await pingLlm(cfg, fetchMock);
    expect(result.reason).toBe("response");
  });

  it("타임아웃(5초) → network로 처리된다", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock: typeof fetch = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal ?? null;
          if (signal !== null) signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const pending = pingLlm(cfg, fetchMock);
      await vi.advanceTimersByTimeAsync(5200);
      const result = await pending;
      expect(result.reason).toBe("network");
    } finally {
      vi.useRealTimers();
    }
  });
});
