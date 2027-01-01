/**
 * core/llmRelevance.ts 단위 테스트 (FR-010) —
 * 응답 파서·캐시 키·저장소(캐시/일일 예산)·호출(fail-open)·판정 변환을 검증한다.
 */
import { describe, expect, it, vi } from "vitest";
import {
  LLM_DAILY_BUDGET,
  LLM_VERDICT_CACHE_MAX,
  LlmRelevanceStore,
  buildRelevanceSystemPrompt,
  buildRelevanceUserPrompt,
  classifyRelevance,
  goalHash,
  parseRelevanceResponse,
  verdictCacheKey,
  verdictToAssessment,
} from "./llmRelevance";
import { InMemoryStorage } from "./storage";
import type { Goal, VideoSignal } from "./types";

const goal: Goal = { text: "3b1b 딥러닝 강의", source: "manual", createdAt: 0 };
const signal: VideoSignal = {
  videoId: "nn1",
  title: "But what is a neural network?",
  channel: "3Blue1Brown",
  tags: ["neural network"],
  playlist: "Neural networks (3B1B)",
};

describe("프롬프트 (순수 함수)", () => {
  it("시스템 프롬프트에 JSON 형식·판정 기준이 포함된다", () => {
    const system = buildRelevanceSystemPrompt();
    expect(system).toContain("\"on-goal\"");
    expect(system).toContain("JSON");
    expect(system).toContain("딴길");
  });

  it("사용자 프롬프트: 신호 전부 포함, 없는 신호는 생략", () => {
    const user = buildRelevanceUserPrompt(goal.text, signal);
    expect(user).toContain("[세션 목적] 3b1b 딥러닝 강의");
    expect(user).toContain("[영상 제목] But what is a neural network?");
    expect(user).toContain("[재생목록] Neural networks (3B1B)");
    const noPlaylist = buildRelevanceUserPrompt("g", { ...signal, playlist: undefined, tags: [] });
    expect(noPlaylist).not.toContain("[재생목록]");
    expect(noPlaylist).not.toContain("[태그]");
  });
});

describe("parseRelevanceResponse", () => {
  it("정상 JSON → 판정", () => {
    expect(parseRelevanceResponse('{"band":"on-goal","reason":"같은 주제의 강의"}')).toEqual({
      band: "on-goal",
      reason: "같은 주제의 강의",
    });
  });

  it("코드펜스·전후 잡설 허용", () => {
    const raw = '판정 결과입니다\n```json\n{"band":"drift","reason":"무관한 영상"}\n```\n감사합니다';
    expect(parseRelevanceResponse(raw)).toEqual({ band: "drift", reason: "무관한 영상" });
  });

  it("빈 reason → 기본 문구로 채운다", () => {
    expect(parseRelevanceResponse('{"band":"borderline","reason":""}')).toEqual({
      band: "borderline",
      reason: "LLM 판정",
    });
  });

  it("잘못된 band·JSON 아님·빈 입력 → null (fail-open)", () => {
    expect(parseRelevanceResponse('{"band":"yes","reason":"x"}')).toBeNull();
    expect(parseRelevanceResponse("그냥 텍스트")).toBeNull();
    expect(parseRelevanceResponse("")).toBeNull();
    expect(parseRelevanceResponse('{"band":1}')).toBeNull();
  });
});

describe("캐시 키", () => {
  it("같은 videoId+목적 → 같은 키, 목적이 다르면 다른 키", () => {
    expect(verdictCacheKey("v1", "리액트")).toBe(verdictCacheKey("v1", "리액트"));
    expect(verdictCacheKey("v1", "리액트")).not.toBe(verdictCacheKey("v1", "뷰"));
    expect(verdictCacheKey("v1", "리액트")).not.toBe(verdictCacheKey("v2", "리액트"));
    expect(goalHash("리액트")).not.toBe("");
  });
});

describe("LlmRelevanceStore (캐시·일일 예산)", () => {
  it("판정 저장·조회 — 손상값·미기록은 null", async () => {
    const at = Date.now();
    const store = new LlmRelevanceStore(new InMemoryStorage());
    expect(await store.getVerdict("k")).toBeNull();
    await store.putVerdict("k", { band: "drift", reason: "r", at });
    expect(await store.getVerdict("k")).toEqual({ band: "drift", reason: "r", at });
    const broken = new InMemoryStorage({
      "ttokbaro:llm-verdicts": { k: { band: "nope", reason: "x", at } },
    });
    expect(await new LlmRelevanceStore(broken).getVerdict("k")).toBeNull();
  });

  it("TTL 만료 판정은 무효 — 재판정 대상 (v0.1.3)", async () => {
    const base = Date.now();
    let now = base;
    const store = new LlmRelevanceStore(new InMemoryStorage(), () => now);
    await store.putVerdict("k", { band: "on-goal", reason: "r", at: base });
    expect(await store.getVerdict("k")).not.toBeNull(); // 신선
    now = base + 8 * 24 * 60 * 60 * 1000; // 8일 경과
    expect(await store.getVerdict("k")).toBeNull(); // 만료
  });

  it(`캐시는 최대 ${LLM_VERDICT_CACHE_MAX}건 — 초과분은 삽입 순(FIFO)으로 제거`, async () => {
    const store = new LlmRelevanceStore(new InMemoryStorage());
    const at = Date.now();
    for (let i = 0; i < LLM_VERDICT_CACHE_MAX + 5; i += 1) {
      await store.putVerdict(`k${i}`, { band: "drift", reason: String(i), at: at + i });
    }
    expect(await store.getVerdict("k0")).toBeNull(); // 가장 오래된 항목 제거
    expect(await store.getVerdict("k4")).toBeNull();
    expect(await store.getVerdict("k5")).not.toBeNull();
    expect(await store.getVerdict(`k${LLM_VERDICT_CACHE_MAX + 4}`)).not.toBeNull();
  });

  it("일일 사용량 — 날짜가 바뀌면 0으로 재설정", async () => {
    const base = new Date("2027-01-01T12:00:00").getTime();
    let now = base;
    const store = new LlmRelevanceStore(new InMemoryStorage(), () => now);
    expect(await store.usageToday()).toBe(0);
    await store.recordUsage();
    await store.recordUsage();
    expect(await store.usageToday()).toBe(2);
    // 다음날 같은 자정 경과 — 재설정
    now = base + 24 * 60 * 60 * 1000;
    expect(await store.usageToday()).toBe(0);
  });
});

describe("classifyRelevance (fail-open)", () => {
  const cfg = { provider: "gemini" as const, model: "gemini-3.5-flash-lite", apiKey: "k" };

  it("정상 응답 → 판정 반환", async () => {
    const fetchMock: typeof fetch = (async () =>
      ({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{"band":"on-goal","reason":"주제 일치"}' }] } }] }),
      }) as unknown as Response) as typeof fetch;
    expect(await classifyRelevance(signal, goal, cfg, fetchMock)).toEqual({
      band: "on-goal",
      reason: "주제 일치",
    });
  });

  it("HTTP 오류·타임아웃·파싱 실패 → null (재시도 없음)", async () => {
    const http500: typeof fetch = (async () => ({ ok: false, status: 500 }) as unknown as Response) as typeof fetch;
    expect(await classifyRelevance(signal, goal, cfg, http500)).toBeNull();

    const garbage: typeof fetch = (async () =>
      ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "말도 안 되는 응답" }] } }] }) }) as unknown as Response) as typeof fetch;
    expect(await classifyRelevance(signal, goal, cfg, garbage)).toBeNull();

    vi.useFakeTimers();
    try {
      const hang: typeof fetch = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const sig = init?.signal ?? null;
          if (sig !== null) sig.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const pending = classifyRelevance(signal, goal, cfg, hang);
      await vi.advanceTimersByTimeAsync(4200);
      expect(await pending).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("verdictToAssessment (점수 고정 매핑)", () => {
  it("band별 점수(75/45/15)·engine=llm·근거 문구", () => {
    const onGoal = verdictToAssessment({ band: "on-goal", reason: "r", provider: "gemini", model: "m" }, "v", false);
    expect(onGoal).toMatchObject({ score: 75, band: "on-goal", engine: "llm", videoId: "v" });
    expect(onGoal.reasons[0]).toContain("gemini m");
    expect(onGoal.reasons[0]).not.toContain("캐시");
    expect(verdictToAssessment({ band: "borderline", reason: "r" }, "v", true).score).toBe(45);
    expect(verdictToAssessment({ band: "drift", reason: "r" }, "v", true).score).toBe(15);
    expect(verdictToAssessment({ band: "drift", reason: "r" }, "v", true).reasons[0]).toContain("캐시");
  });
});

describe("LLM_DAILY_BUDGET 계약", () => {
  it("일일 예산은 FR-010 명세값(40)", () => {
    expect(LLM_DAILY_BUDGET).toBe(40);
  });
});
