/**
 * shouldShowHomePrompt 단위 테스트 — 홈 목적 물음 표시 조건 (U-18).
 * 홈("/") + 목적 없음일 때만 보이고, 온보딩·경고·일시정지·닫음·목적 존재에는 숨는다.
 */
import { describe, expect, it } from "vitest";
import { HOME_PATHNAME, shouldShowHomePrompt, type HomePromptInputs } from "./homePrompt";

const base: HomePromptInputs = {
  pathname: HOME_PATHNAME,
  phase: "no-goal",
  hasGoal: false,
  onboardingStep: 0,
  warningLevel: 0,
  paused: false,
  dismissed: false,
};

describe("shouldShowHomePrompt — 홈 목적 물음 표시 조건", () => {
  it("홈 + 목적 없음(no-goal)이면 보인다", () => {
    expect(shouldShowHomePrompt(base)).toBe(true);
  });

  it("홈 + 위상 idle(목적 없음)에도 보인다", () => {
    expect(shouldShowHomePrompt({ ...base, phase: "idle" })).toBe(true);
  });

  it("홈이 아니면(/watch·/results) 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, pathname: "/watch" })).toBe(false);
    expect(shouldShowHomePrompt({ ...base, pathname: "/results" })).toBe(false);
  });

  it("목적이 있으면 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, hasGoal: true })).toBe(false);
  });

  it("위상이 active면 목적과 무관하게 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, phase: "active" })).toBe(false);
  });

  it("온보딩 중에는 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, onboardingStep: 1 })).toBe(false);
  });

  it("경고 표시 중에는 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, warningLevel: 1 })).toBe(false);
    expect(shouldShowHomePrompt({ ...base, warningLevel: 3 })).toBe(false);
  });

  it("일시정지 중에는 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, paused: true })).toBe(false);
  });

  it("이번 홈 방문에서 닫았으면 다시 보이지 않는다", () => {
    expect(shouldShowHomePrompt({ ...base, dismissed: true })).toBe(false);
  });
});
