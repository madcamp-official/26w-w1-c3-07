/**
 * 위젯 자유 위치 clamp 단위 테스트 (FR-012) — ui/format.ts의 순수 함수.
 */
import { describe, expect, it } from "vitest";
import { clampWidgetPosition, estimateSessionBands } from "./format";

describe("clampWidgetPosition (FR-012)", () => {
  it("뷰포트 안쪽 좌표는 그대로 둔다(반올림만)", () => {
    expect(clampWidgetPosition({ x: 100.4, y: 50.6 }, 272, 160, 1920, 1080)).toEqual({ x: 100, y: 51 });
  });

  it("뷰포트 밖 좌표는 최대 경계로 clamp한다", () => {
    const clamped = clampWidgetPosition({ x: 5000, y: 5000 }, 272, 160, 1920, 1080);
    expect(clamped).toEqual({ x: 1920 - 272 - 16, y: 1080 - 160 - 16 });
  });

  it("음수 좌표는 최소 여백으로 clamp한다", () => {
    expect(clampWidgetPosition({ x: -50, y: -10 }, 272, 160, 1920, 1080)).toEqual({ x: 16, y: 16 });
  });

  it("위젯이 뷰포트보다 커도 최소 여백을 확보한다(퇴화 방지)", () => {
    // 뷰포트 200×100 — 위젯 272×160이 더 큼 → maxX = max(16, 200-272-16) = 16
    expect(clampWidgetPosition({ x: 500, y: 500 }, 272, 160, 200, 100)).toEqual({ x: 16, y: 16 });
  });

  it("여백 인자를 조절할 수 있다", () => {
    const clamped = clampWidgetPosition({ x: 5000, y: 5000 }, 100, 50, 1000, 500, 8);
    expect(clamped).toEqual({ x: 892, y: 442 });
  });
});

describe("estimateSessionBands (v0.1.3 — 근거 없는 주황/빨강 제거)", () => {
  it("오늘 경계·이탈이 없으면 미판정 구간을 색으로 추정하지 않는다", () => {
    const today = { dayStart: 0, onGoalMs: 30000, borderlineMs: 0, driftMs: 0 };
    const split = estimateSessionBands(10000, 0, today);
    expect(split).toEqual({ onGoalMs: 0, borderlineMs: 0, driftMs: 0 }); // 합계 0 → 회색 바
  });

  it("오늘 경계·이탈이 있으면 미판정 구간을 그 비율로 추정한다", () => {
    const today = { dayStart: 0, onGoalMs: 30000, borderlineMs: 30000, driftMs: 90000 };
    const split = estimateSessionBands(20000, 5000, today);
    // rest=15000, bRatio=30/(30+90)=0.25 → 경계 3750 / 이탈 11250
    expect(split).toEqual({ onGoalMs: 5000, borderlineMs: 3750, driftMs: 11250 });
  });

  it("미판정 구간이 없으면 추정하지 않는다", () => {
    const today = { dayStart: 0, onGoalMs: 30000, borderlineMs: 0, driftMs: 5000 };
    expect(estimateSessionBands(5000, 5000, today)).toEqual({ onGoalMs: 5000, borderlineMs: 0, driftMs: 0 });
  });

  it("오늘 데이터가 없어도(=null) 미판정 구간을 추정하지 않는다", () => {
    expect(estimateSessionBands(8000, 2000, null)).toEqual({ onGoalMs: 2000, borderlineMs: 0, driftMs: 0 });
  });
});
