import { describe, expect, it } from "vitest";
import { sessionsToCsv } from "./csv";
import type { DriftEvent, SessionLog } from "./types";

const START = 1700000000000; // 2023-11-14T22:13:20.000Z

const log: SessionLog = {
  sessionId: "s1",
  goal: `리액트, "강의"`,
  goalSource: "auto-search-llm",
  startedAt: START,
  endedAt: null,
  watchMs: 60000,
  onGoalMs: 45000,
  driftCount: 2,
  returnedCount: 1,
  maxDriftMs: 30000,
};

const event: DriftEvent = {
  sessionId: "s1",
  at: START,
  videoId: "v1",
  videoTitle: '고양이, 컴파일 "모음"',
  channel: "냥TV",
  score: 12,
  warningLevel: null,
  outcome: "open",
};

describe("sessionsToCsv", () => {
  const csv = sessionsToCsv([log], [event]);

  it("BOM(\uFEFF)으로 시작해 Excel에서 한글이 깨지지 않는다", () => {
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("CRLF 개행을 사용한다", () => {
    expect(csv.includes("\r\n")).toBe(true);
    expect(csv.includes("\n")).toBe(true);
    expect(csv.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });

  it("세션 섹션: 헤더 + 이스케이프된 행, endedAt null은 빈 칸", () => {
    expect(csv).toContain(
      "sessionId,goal,goalSource,startedAt,endedAt,watchMs,onGoalMs,driftCount,returnedCount,maxDriftMs",
    );
    expect(csv).toContain('"리액트, ""강의"""');
    expect(csv).toContain("auto-search-llm,2023-11-14T22:13:20.000Z,,60000,45000,2,1,30000");
  });

  it("이탈 이벤트 섹션: 헤더 + 이스케이프된 행, warningLevel null은 빈 칸", () => {
    expect(csv).toContain("sessionId,at,videoId,videoTitle,channel,score,warningLevel,outcome");
    expect(csv).toContain('"고양이, 컴파일 ""모음"""');
    expect(csv).toContain(",냥TV,12,,open");
  });

  it("빈 입력 → 헤더만 포함", () => {
    const empty = sessionsToCsv([], []);
    expect(empty).toContain("sessions");
    expect(empty).toContain("driftEvents");
    expect(empty).toContain("sessionId,goal,goalSource");
    expect(empty).toContain("sessionId,at,videoId");
  });
});
