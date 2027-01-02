import { describe, expect, it } from "vitest";
import { assessRelevance, bandOf, dedupeChannelName, normalizeChannelName } from "./relevance";
import type { Goal, VideoSignal } from "./types";

const goal: Goal = { text: "react tutorial", source: "auto-search-raw", createdAt: 0 };
// 목적 토큰 집합 G = { react, tutorial, "react tutorial" } (3개)
const noAction = { recommendChain: 0, autoplay: false, freshSearch: false };

const signal = (over: Partial<VideoSignal>): VideoSignal => ({
  videoId: "v",
  title: "",
  channel: "",
  tags: [],
  ...over,
});

describe("assessRelevance", () => {
  it("재생목록 제목 토큰이 제목 파트에 병합된다 (FR-011 — 3b1b 케이스)", () => {
    // 목적 "3b1b deep learning" × 제목 "Neural networks" — 토큰 불일치 → 이탈
    const dlGoal: Goal = { text: "3b1b deep learning", source: "manual", createdAt: 0 };
    const withoutPlaylist = assessRelevance(
      signal({ videoId: "pl1", title: "Neural networks", channel: "3Blue1Brown" }),
      dlGoal,
      noAction,
    );
    expect(withoutPlaylist.band).toBe("drift");

    // 같은 영상이 재생목록 "3b1b deep learning" 안에서 재생 중 — 제목 파트 병합으로 경계 이상
    const withPlaylist = assessRelevance(
      signal({ videoId: "pl1", title: "Neural networks", channel: "3Blue1Brown", playlist: "3b1b deep learning" }),
      dlGoal,
      noAction,
    );
    expect(withPlaylist.score).toBeGreaterThan(withoutPlaylist.score);
    expect(withPlaylist.band).not.toBe("drift");
    expect(withPlaylist.reasons.some((r) => r.includes("재생목록"))).toBe(true);
  });

  it("제목 전체 일치 + 검색 직후(+10) → on-goal(60)", () => {
    // 제목 커버리지 3/3 → 50(제목 가중 0.5) + 검색 직후 +10 = 60
    const result = assessRelevance(
      signal({ videoId: "v1", title: "react tutorial guide", channel: "code factory" }),
      goal,
      { ...noAction, freshSearch: true },
    );
    expect(result.score).toBe(60);
    expect(result.band).toBe("on-goal");
    expect(result.videoId).toBe("v1");
  });

  it("완전 무관 영상 → drift(0)", () => {
    const result = assessRelevance(
      signal({
        videoId: "v2",
        title: "고양이 컴파일 모음",
        channel: "냥냥펀치",
        tags: ["고양이", "귀여운"],
      }),
      goal,
      noAction,
    );
    expect(result.score).toBe(0);
    expect(result.band).toBe("drift");
  });

  it("제목만 완전 일치(무 2차 신호) → 경계(50)", () => {
    const result = assessRelevance(
      signal({ videoId: "v3", title: "react tutorial news" }),
      goal,
      noAction,
    );
    expect(result.score).toBe(50);
    expect(result.band).toBe("borderline");
  });

  it("행동 보정: 추천 체인(-20) + 자동재생(-10)", () => {
    const result = assessRelevance(
      signal({ videoId: "v4", title: "react tutorial guide" }),
      goal,
      { recommendChain: 3, autoplay: true, freshSearch: false },
    );
    expect(result.score).toBe(20); // 50 - 20 - 10
    expect(result.band).toBe("drift");
    expect(result.reasons.some((reason) => reason.includes("추천 체인"))).toBe(true);
    expect(result.reasons.some((reason) => reason.includes("자동재생"))).toBe(true);
  });

  it("점수 0~100 클램프: 상한", () => {
    // 제목 50 + 채널 20 + 태그 20(2/3) = 90, 검색 직후 +10 → 100
    const result = assessRelevance(
      signal({
        videoId: "v5",
        title: "react tutorial",
        channel: "react tutorial",
        tags: ["react", "tutorial"],
      }),
      goal,
      { recommendChain: 0, autoplay: false, freshSearch: true },
    );
    expect(result.score).toBe(100);
    expect(result.band).toBe("on-goal");
  });

  it("점수 0~100 클램프: 하한", () => {
    const result = assessRelevance(
      signal({ videoId: "v6", title: "react tutorial guide" }),
      goal,
      { recommendChain: 9, autoplay: true, freshSearch: false },
    );
    expect(result.score).toBe(20); // 50 - 20(체인은 1회 적용) - 10
  });

  it("한글 목적: 부합 영상(60) vs 무관 영상(drift)", () => {
    // G = { 리, 액, 트, 튜, 토, 얼, 리액, 액트, 튜토, 토리, 리얼 } (11개)
    const koGoal: Goal = { text: "리액트 튜토리얼", source: "manual", createdAt: 0 };
    const hit = assessRelevance(
      signal({ videoId: "a", title: "리액트 튜토리얼 기초", channel: "코딩채널" }),
      koGoal,
      { ...noAction, freshSearch: true },
    );
    expect(hit.score).toBe(60); // 제목 커버리지 11/11 → 50 + 10
    expect(hit.band).toBe("on-goal");

    const miss = assessRelevance(
      signal({ videoId: "b", title: "요리 브이로그", channel: "긱푸드" }),
      koGoal,
      noAction,
    );
    expect(miss.score).toBeLessThan(35); // "리" 1/11 유니그램 노이즈만 존재
    expect(miss.band).toBe("drift");
  });

  it("허용 채널 → 즉시 on-goal(100)", () => {
    const result = assessRelevance(
      signal({ videoId: "v7", title: "고양이", channel: "Code Factory" }),
      goal,
      noAction,
      ["code factory"],
    );
    expect(result.score).toBe(100);
    expect(result.band).toBe("on-goal");
    expect(result.reasons[0]).toContain("허용 채널");
  });

  it("허용 채널 비교는 @ 핸들 표기를 정규화해서 맞춘다 (v0.1.5 — 쇼츠 채널 바)", () => {
    // 쇼츠는 채널 바에 "@3blue1brown" 핸들 표기를 내보낸다 — 접두 차이로 놓치면 부합 영상에 경고가 떴다
    const result = assessRelevance(
      signal({ videoId: "v7b", title: "고양이", channel: "@3blue1brown" }),
      goal,
      noAction,
      ["3blue1brown"],
    );
    expect(result.score).toBe(100);
    expect(result.band).toBe("on-goal");
  });

  it("fail-open: 목적 토큰이 비면 부합 취급", () => {
    const emptyish: Goal = { text: "뭐", source: "manual", createdAt: 0 };
    const result = assessRelevance(
      signal({ videoId: "v8", title: "아무 영상" }),
      emptyish,
      noAction,
    );
    expect(result.score).toBe(100);
    expect(result.band).toBe("on-goal");
    expect(result.reasons[0]).toContain("판정 보류");
  });

  it("fail-open: 영상 신호 토큰이 비면 부합 취급", () => {
    const result = assessRelevance(signal({ videoId: "v9" }), goal, noAction);
    expect(result.score).toBe(100);
    expect(result.band).toBe("on-goal");
  });
});

describe("bandOf", () => {
  it("RELEVANCE_THRESHOLDS 경계 판정", () => {
    expect(bandOf(55)).toBe("on-goal");
    expect(bandOf(54)).toBe("borderline");
    expect(bandOf(35)).toBe("borderline");
    expect(bandOf(34)).toBe("drift");
  });
});

// ---------- 채널 이름 정규화 (v0.1.5 — "@" 핸들 접두 제거) ----------

describe("normalizeChannelName (v0.1.5)", () => {
  it("@ 접두를 떼고 소문자·공백 정리를 한다", () => {
    expect(normalizeChannelName("@3Blue1Brown")).toBe("3blue1brown");
    expect(normalizeChannelName("@3blue1brown")).toBe("3blue1brown");
    expect(normalizeChannelName("  Code   Factory ")).toBe("code factory");
    expect(normalizeChannelName("")).toBe("");
  });

  it("허용 채널·면제 키가 같은 정규화를 공유한다(같은 이름 하나의 철자)", () => {
    // 쇼츠 채널 바 핸들과 설정의 일반 표기가 같은 키로 만나야 면제가 동작한다
    expect(normalizeChannelName("@노마드 코더")).toBe(normalizeChannelName("노마드 코더"));
  });
});

// ---------- F-7 — 채널명 중복 표기 정리 ----------

describe("dedupeChannelName (F-7)", () => {
  it("전체 이름이 두 번 이어 붙은 중복을 한 번으로 줄인다", () => {
    expect(dedupeChannelName("코딩애플 코딩애플")).toBe("코딩애플");
    expect(dedupeChannelName("크랩 KLAB 크랩 KLAB")).toBe("크랩 KLAB");
  });

  it("연속 단어 중복도 제거한다", () => {
    expect(dedupeChannelName("냥TV 냥TV")).toBe("냥TV");
    expect(dedupeChannelName("노마드 코더 코더")).toBe("노마드 코더");
  });

  it("정상 채널명은 그대로 유지하고 공백만 정리한다", () => {
    expect(dedupeChannelName("  코딩애플  ")).toBe("코딩애플");
    expect(dedupeChannelName("크랩 KLAB")).toBe("크랩 KLAB");
    expect(dedupeChannelName("")).toBe("");
    // 단어가 서로 다르면 절반 분할로 오판하지 않는다
    expect(dedupeChannelName("코딩 애플")).toBe("코딩 애플");
  });
});
