import { describe, expect, it } from "vitest";
import { asPageMessage, isExtensionPageUrl, routeRuntimeMessage } from "./routing";

const EXT_URL = "chrome-extension://cefcolphoplmeppebbekhiakmbkjoodb/src/options/index.html";
const YT_URL = "https://www.youtube.com/watch?v=aircAruvnKk";

describe("routeRuntimeMessage (v0.1.4 — feedback-3 검증 D2)", () => {
  it("겹치는 타입 session-end: 확장 페이지 → page(항상 user), 유튜브 탭 → content(by 보존)", () => {
    // pagehide 폴백: 콘텐츠 탭이 보낸 by:"tab-close"는 ContentMessage로 가야 TTL 복원이 산다
    expect(routeRuntimeMessage({ type: "session-end", by: "tab-close" }, YT_URL)).toBe("content");
    expect(routeRuntimeMessage({ type: "session-end", by: "user" }, YT_URL)).toBe("content");
    // 위젯 [세션 종료]도 콘텐츠가 by:"user"로 보낸다
    // popup/options 페이지의 세션 종료는 PageMessage(user)로 처리된다
    expect(routeRuntimeMessage({ type: "session-end" }, EXT_URL)).toBe("page");
    expect(routeRuntimeMessage({ type: "session-end", by: "user" }, EXT_URL)).toBe("page");
  });

  it("겹치는 타입 get-state도 발신자로 구분한다", () => {
    expect(routeRuntimeMessage({ type: "get-state" }, EXT_URL)).toBe("page");
    expect(routeRuntimeMessage({ type: "get-state" }, YT_URL)).toBe("content");
  });

  it("콘텐츠가 보내는 PageMessage(settings-update·llm-ping 등)는 발신자와 무관하게 page로 간다", () => {
    // 위젯 드래그 위치 커밋(콘텐츠 origin settings-update)이 드롭되면 안 된다
    expect(
      routeRuntimeMessage({ type: "settings-update", settings: { widget: { position: null } } }, YT_URL),
    ).toBe("page");
    // 온보딩 연결 테스트(콘텐츠 origin llm-ping)도 page 경로
    expect(
      routeRuntimeMessage({ type: "llm-ping", provider: "gemini", apiKey: "k", model: "" }, YT_URL),
    ).toBe("page");
    expect(routeRuntimeMessage({ type: "open-options", hash: "report" }, YT_URL)).toBe("page");
    // v0.1.5 — 온보딩 다시 보기(feedback-4)는 PageMessage 전용 타입 — 어디서 보내도 page로 간다
    expect(routeRuntimeMessage({ type: "reshow-onboarding" }, EXT_URL)).toBe("page");
    expect(routeRuntimeMessage({ type: "reshow-onboarding" }, YT_URL)).toBe("page");
    expect(asPageMessage({ type: "reshow-onboarding" })).not.toBeNull();
  });

  it("ContentMessage 전용 타입은 content로 간다", () => {
    expect(routeRuntimeMessage({ type: "watch-tick", videoId: "v", band: null, ms: 1000 }, YT_URL)).toBe(
      "content",
    );
    expect(
      routeRuntimeMessage({ type: "video-changed", signal: { videoId: "v", title: "t", channel: "c", tags: [] } }, EXT_URL),
    ).toBe("content");
    expect(routeRuntimeMessage({ type: "goal-set", text: "리액트", source: "manual" }, YT_URL)).toBe("content");
  });

  it("알 수 없는 타입·발신자 없음은 무시(null)", () => {
    expect(routeRuntimeMessage({ type: "nope" }, YT_URL)).toBeNull();
    expect(routeRuntimeMessage({ type: "session-end" }, undefined)).toBe("content"); // sender.url 없음 = 콘텐츠 폴백 관대 처리
    expect(routeRuntimeMessage("not-an-object", YT_URL)).toBeNull();
  });

  it("isExtensionPageUrl — chrome-extension:// origin만 참", () => {
    expect(isExtensionPageUrl(EXT_URL)).toBe(true);
    expect(isExtensionPageUrl(YT_URL)).toBe(false);
    expect(isExtensionPageUrl(undefined)).toBe(false);
  });

  it("asPageMessage — 페이지 타입만 통과", () => {
    expect(asPageMessage({ type: "reset-stats" })).not.toBeNull();
    expect(asPageMessage({ type: "watch-tick" })).toBeNull();
    expect(asPageMessage(null)).toBeNull();
  });
});
