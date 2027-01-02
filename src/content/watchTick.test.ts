import { describe, expect, it } from "vitest";
import { parseVideoId, resolveWatchTickVideoId } from "./watchTick";

describe("resolveWatchTickVideoId (A6 — 시청 집계를 신호 수집과 분리)", () => {
  it("URL의 영상 id를 우선 사용한다 — 신호 수집 전이라도", () => {
    expect(resolveWatchTickVideoId("https://www.youtube.com/watch?v=abc123&t=3s", null)).toBe(
      "abc123",
    );
    // SPA 전환 직후 — URL은 바뀌었지만 수집이 못 따라온 구간에서도 URL id가 이긴다
    expect(resolveWatchTickVideoId("https://www.youtube.com/watch?v=newId", "oldId")).toBe("newId");
  });

  it("shorts URL도 파싱한다 — 쇼츠 카드 타이머가 늦게 켜지던 문제의 본체", () => {
    expect(resolveWatchTickVideoId("https://www.youtube.com/shorts/sId_9", null)).toBe("sId_9");
    expect(resolveWatchTickVideoId("https://www.youtube.com/shorts/sId_9/", "oldId")).toBe("sId_9");
  });

  it("URL에 영상이 없으면 기존 수집값으로 폴백한다", () => {
    expect(resolveWatchTickVideoId("https://www.youtube.com/", "fallback")).toBe("fallback");
    expect(
      resolveWatchTickVideoId("https://www.youtube.com/results?search_query=re액트", "fallback"),
    ).toBe("fallback");
    // watch 경로에 v 파라미터가 없는 변칙도 폴백 대상이다
    expect(resolveWatchTickVideoId("https://www.youtube.com/watch?t=1", "fallback")).toBe(
      "fallback",
    );
  });

  it("둘 다 없으면 null — 이번 초는 집계하지 않는다", () => {
    expect(resolveWatchTickVideoId("https://www.youtube.com/", null)).toBeNull();
    expect(resolveWatchTickVideoId("not a url", "fallback")).toBe("fallback"); // 파싱 실패 → 폴백
  });
});

describe("parseVideoId", () => {
  it("watch·shorts 이외의 경로와 망가진 URL은 null", () => {
    expect(parseVideoId("https://www.youtube.com/feed/subscriptions")).toBeNull();
    expect(parseVideoId("https://www.youtube.com/results?search_query=x")).toBeNull();
    expect(parseVideoId("not a url")).toBeNull();
  });
});
