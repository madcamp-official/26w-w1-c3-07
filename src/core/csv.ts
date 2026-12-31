/**
 * 똑바로 — 세션 로그 + 이탈 이벤트 → CSV 내보내기 (FR-005/006)
 *
 * - BOM(\uFEFF) + CRLF: Excel에서 한글이 깨지지 않도록 함 ("한글 인코딩 고려")
 * - 두 섹션(sessions / driftEvents)을 한 파일에 담는다. 각 섹션은 라벨 행 + 헤더 행으로 시작.
 * - 쉼표·따옴표·개행이 포함된 필드는 RFC 4180 방식으로 이스케이프한다.
 * - 타임스탬프는 사람이 읽는 ISO 8601(UTC)로, null(endedAt/warningLevel)은 빈 칸으로 기록.
 */
import type { DriftEvent, SessionLog } from "./types";

const SESSION_HEADER = [
  "sessionId",
  "goal",
  "goalSource",
  "startedAt",
  "endedAt",
  "watchMs",
  "onGoalMs",
  "driftCount",
  "returnedCount",
  "maxDriftMs",
];

const DRIFT_HEADER = [
  "sessionId",
  "at",
  "videoId",
  "videoTitle",
  "channel",
  "score",
  "warningLevel",
  "outcome",
];

function csvField(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function isoOrNull(ms: number | null): string {
  return ms === null ? "" : new Date(ms).toISOString();
}

function row(fields: Array<string | number>): string {
  return fields.map((field) => csvField(field)).join(",");
}

export function sessionsToCsv(sessions: SessionLog[], driftEvents: DriftEvent[]): string {
  const lines: string[] = [];

  lines.push("sessions");
  lines.push(SESSION_HEADER.join(","));
  for (const log of sessions) {
    lines.push(
      row([
        log.sessionId,
        log.goal,
        log.goalSource,
        new Date(log.startedAt).toISOString(),
        isoOrNull(log.endedAt),
        log.watchMs,
        log.onGoalMs,
        log.driftCount,
        log.returnedCount,
        log.maxDriftMs,
      ]),
    );
  }

  lines.push("");
  lines.push("driftEvents");
  lines.push(DRIFT_HEADER.join(","));
  for (const event of driftEvents) {
    lines.push(
      row([
        event.sessionId,
        new Date(event.at).toISOString(),
        event.videoId,
        event.videoTitle,
        event.channel,
        event.score,
        event.warningLevel ?? "",
        event.outcome,
      ]),
    );
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
