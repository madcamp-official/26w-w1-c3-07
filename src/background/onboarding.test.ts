import { describe, expect, it } from "vitest";
import { pickOnboardingTargetTab } from "./onboarding";

describe("pickOnboardingTargetTab (v0.1.5 — 온보딩 다시 보기 대상 탭)", () => {
  it("살아 있는 콘텐츠 연결 중 가장 최근 탭을 고른다", () => {
    expect(
      pickOnboardingTargetTab([
        { id: 11, windowId: 1 },
        { id: 42, windowId: 3 },
      ]),
    ).toEqual({ id: 42, windowId: 3 });
  });

  it("id·windowId가 없는 sender는 건너뛰고, 후보가 없으면 null(새 홈 탭 열기)", () => {
    expect(pickOnboardingTargetTab([undefined, {}, { id: 7 }])).toBeNull();
    expect(pickOnboardingTargetTab([])).toBeNull();
  });
});
