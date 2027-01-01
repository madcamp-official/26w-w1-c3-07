import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildNormalizePrompt,
  buildSystemPrompt,
  fallbackGoal,
  normalizeGoal,
  parseNormalizeResponse,
} from "./normalizer";
import { LlmHttpError } from "./llm";
import { DEFAULT_SETTINGS, GOAL_MAX_LEN } from "./types";
import type { Settings } from "./types";

const settingsWithKey = (overrides: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  apiKeys: { ...DEFAULT_SETTINGS.apiKeys, gemini: "test-key" },
  ...overrides,
});

const geminiJson = (text: string): unknown => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
});

describe("buildNormalizePrompt", () => {
  it("FR-002 판단 기준이 시스템 프롬프트에 포함된다", () => {
    const { systemInstruction, userPrompt } = buildNormalizePrompt("리액트 튜토리얼");
    expect(systemInstruction).toContain("원문을 그대로 채택");
    expect(systemInstruction).toContain("한 줄 목적문");
    expect(systemInstruction).toContain("불확실");
    expect(systemInstruction).toContain(`${GOAL_MAX_LEN}자 이내`);
    expect(userPrompt).toBe("리액트 튜토리얼");
  });

  it("buildSystemPrompt는 동일 프롬프트를 반환한다", () => {
    expect(buildSystemPrompt()).toBe(buildNormalizePrompt("x").systemInstruction);
  });
});

describe("parseNormalizeResponse", () => {
  it("정상 응답 파싱", () => {
    expect(parseNormalizeResponse(geminiJson("리액트 튜토리얼"))).toBe("리액트 튜토리얼");
  });

  it("따옴표·마침표·접두어 제거", () => {
    expect(parseNormalizeResponse(geminiJson('"리액트 튜토리얼."'))).toBe("리액트 튜토리얼");
    expect(parseNormalizeResponse(geminiJson("목적: 리액트 튜토리얼"))).toBe("리액트 튜토리얼");
    expect(parseNormalizeResponse(geminiJson("`리액트 튜토리얼`"))).toBe("리액트 튜토리얼");
  });

  it("개행·공백 정리 후 한 줄화", () => {
    expect(parseNormalizeResponse(geminiJson("리액트\n  튜토리얼"))).toBe("리액트 튜토리얼");
  });

  it(`${GOAL_MAX_LEN}자 초과 출력은 앞 ${GOAL_MAX_LEN}자 + "…"로 절단`, () => {
    const parsed = parseNormalizeResponse(geminiJson("가".repeat(60)));
    expect(parsed).toBe(`${"가".repeat(GOAL_MAX_LEN)}…`);
  });

  it("빈/형식 오류 응답 → null", () => {
    expect(parseNormalizeResponse(geminiJson("   "))).toBeNull();
    expect(parseNormalizeResponse(geminiJson('"  "'))).toBeNull();
    expect(parseNormalizeResponse({})).toBeNull();
    expect(parseNormalizeResponse({ candidates: [] })).toBeNull();
    expect(parseNormalizeResponse(null)).toBeNull();
    expect(parseNormalizeResponse({ candidates: [{ content: {} }] })).toBeNull();
  });
});

describe("fallbackGoal", () => {
  it("불용어 제거 + 원문 보존", () => {
    const result = fallbackGoal("어떻게 리액트를 배우지?");
    expect(result).toContain("리액트");
    expect(result).not.toContain("어떻게");
  });

  it("빈 검색어 → 빈 문자열", () => {
    expect(fallbackGoal("   ")).toBe("");
  });

  it(`${GOAL_MAX_LEN}자 초과 → 앞 ${GOAL_MAX_LEN}자 + "…"`, () => {
    expect(fallbackGoal("가".repeat(60))).toBe(`${"가".repeat(GOAL_MAX_LEN)}…`);
  });

  it("정리 결과가 비면 원문을 유지한다", () => {
    expect(fallbackGoal("뭐")).toBe("뭐");
  });

  it("v0.1.4 — 조사 제거로 명사를 왜곡하지 않는다(호랑이 → 호랑 방지, feedback-3 · Notion #1)", () => {
    expect(fallbackGoal("호랑이")).toBe("호랑이");
    expect(fallbackGoal("호랑이 사냥")).toBe("호랑이 사냥");
    expect(fallbackGoal("고양이")).toBe("고양이");
  });
});

describe("normalizeGoal", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("LLM 성공 → auto-search-llm, gemini-3.5-flash-lite 엔드포인트 사용 (F-8)", async () => {
    const calls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      calls.push(String(input));
      return { ok: true, json: async () => geminiJson("리액트 튜토리얼") } as unknown as Response;
    };
    const result = await normalizeGoal("react tutorial 어떻게 찾지?", settingsWithKey(), fetchMock);
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-llm" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("models/gemini-3.5-flash-lite:generateContent");
    expect(calls[0]).toContain("key=test-key");
  });

  it("LLM 파싱 실패(빈 candidates) → 키워드 폴백(auto-search-raw)", async () => {
    const fetchMock: typeof fetch = async () =>
      ({ ok: true, json: async () => ({}) }) as unknown as Response;
    const result = await normalizeGoal("리액트 튜토리얼", settingsWithKey(), fetchMock);
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-raw" });
  });

  it("HTTP 오류 → 폴백", async () => {
    const fetchMock: typeof fetch = async () =>
      ({ ok: false, status: 500 }) as unknown as Response;
    const result = await normalizeGoal("리액트 튜토리얼", settingsWithKey(), fetchMock);
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-raw" });
  });

  it("타임아웃 3초(AbortController) → 폴백", async () => {
    vi.useFakeTimers();
    const fetchMock: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal ?? null;
        if (signal !== null) {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }
      });
    const pending = normalizeGoal("리액트 튜토리얼", settingsWithKey(), fetchMock);
    await vi.advanceTimersByTimeAsync(3100);
    const result = await pending;
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-raw" });
  });

  it("API 키가 없으면 fetch를 호출하지 않고 폴백", async () => {
    let called = false;
    const fetchMock: typeof fetch = (async () => {
      called = true;
      throw new Error("should not be called");
    }) as typeof fetch;
    const result = await normalizeGoal("리액트 튜토리얼", DEFAULT_SETTINGS, fetchMock);
    expect(called).toBe(false);
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-raw" });
  });

  it("llmNormalize=false이면 fetch를 호출하지 않고 폴백", async () => {
    let called = false;
    const fetchMock: typeof fetch = (async () => {
      called = true;
      throw new Error("should not be called");
    }) as typeof fetch;
    const result = await normalizeGoal(
      "리액트 튜토리얼",
      settingsWithKey({ llmNormalize: false }),
      fetchMock,
    );
    expect(called).toBe(false);
    expect(result.source).toBe("auto-search-raw");
  });

  it("빈 검색어 → 빈 목적(raw), fetch 호출 없음", async () => {
    const fetchMock: typeof fetch = async () => {
      throw new Error("should not be called");
    };
    const result = await normalizeGoal("   ", settingsWithKey(), fetchMock);
    expect(result).toEqual({ text: "", source: "auto-search-raw" });
  });
});

describe("normalizeGoal — LlmHttpError 폴백 (F-8 회귀)", () => {
  it("HTTP 404여도 조용히 원문 폴백으로 동작한다(기능 정지 없음)", async () => {
    const fetchMock: typeof fetch = async () => {
      throw new LlmHttpError(404, "gemini");
    };
    const result = await normalizeGoal("리액트 튜토리얼", settingsWithKey(), fetchMock);
    expect(result).toEqual({ text: "리액트 튜토리얼", source: "auto-search-raw" });
  });
});

describe("requestGemini 요청 본문 (F-8 실측 회귀)", () => {
  it("gemini-3.5-flash-lite에서 400을 유발하는 thinkingConfig를 보내지 않는다", async () => {
    const bodies: string[] = [];
    const fetchMock: typeof fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return { ok: true, json: async () => geminiJson("정제된 목적") } as unknown as Response;
    };
    await normalizeGoal("리액트 튜토리얼", settingsWithKey(), fetchMock);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain("thinkingConfig");
    expect(bodies[0]).toContain("maxOutputTokens");
  });
});
