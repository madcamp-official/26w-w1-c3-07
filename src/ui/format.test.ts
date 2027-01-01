/**
 * 위젯 자유 위치 clamp 단위 테스트 (FR-012) — ui/format.ts의 순수 함수.
 */
import { describe, expect, it } from "vitest";
import { clampWidgetPosition } from "./format";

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
