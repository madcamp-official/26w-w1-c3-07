/**
 * 3색(부합/경계/이탈) 데이터 시각화 — 스택 바·범례·상태 도트.
 * 색만으로 상태를 전달하지 않고 텍스트/수치를 병기한다 (NFR-04).
 */
import { bandBgClass, fmtPercent } from "../format";
import type { Band } from "../format";

export interface BandSplit {
  onGoalMs: number;
  borderlineMs: number;
  driftMs: number;
}

function splitTotal(split: BandSplit): number {
  return split.onGoalMs + split.borderlineMs + split.driftMs;
}

/** 가로 3색 스택 바 — 부합(녹)/경계(노랑)/이탈(적). 합계 0이면 회색 바. */
export function BandStackBar({
  split,
  height = 8,
  className = "",
}: {
  split: BandSplit;
  height?: number;
  className?: string;
}) {
  const total = splitTotal(split);
  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  const aria =
    total > 0
      ? `부합 ${fmtPercent(split.onGoalMs / total)}, 경계 ${fmtPercent(split.borderlineMs / total)}, 이탈 ${fmtPercent(split.driftMs / total)}`
      : "아직 기록이 없어요";
  return (
    <div
      role="img"
      aria-label={aria}
      className={`flex w-full overflow-hidden rounded-full bg-gray-200 ${className}`}
      style={{ height }}
    >
      {total > 0 && (
        <>
          <div className="bg-ongoal" style={{ width: `${pct(split.onGoalMs)}%` }} />
          <div className="bg-borderline" style={{ width: `${pct(split.borderlineMs)}%` }} />
          <div className="bg-drift" style={{ width: `${pct(split.driftMs)}%` }} />
        </>
      )}
    </div>
  );
}

/** 범례 — 색 점 + 라벨 + 비율 텍스트 */
export function BandLegend({
  split,
  className = "text-ink-soft",
}: {
  split: BandSplit;
  className?: string;
}) {
  const total = splitTotal(split);
  const items: Array<{ band: Band; text: string }> = [
    { band: "on-goal", text: `부합 ${total > 0 ? fmtPercent(split.onGoalMs / total) : "—"}` },
    { band: "borderline", text: `경계 ${total > 0 ? fmtPercent(split.borderlineMs / total) : "—"}` },
    { band: "drift", text: `이탈 ${total > 0 ? fmtPercent(split.driftMs / total) : "—"}` },
  ];
  return (
    <ul className={`flex items-center gap-3 text-[11px] font-medium ${className}`}>
      {items.map((it) => (
        <li key={it.band} className="flex items-center gap-1">
          <span aria-hidden className={`h-2 w-2 rounded-full ${bandBgClass[it.band]}`} />
          {it.text}
        </li>
      ))}
    </ul>
  );
}

/** 상태 도트 — 녹색 집중 / 주황 경계 / 회색 대기 (S4 헤더) */
export function StatusDot({ band }: { band: Band | null }) {
  return (
    <span
      role="img"
      aria-label={band === null ? "대기" : band === "on-goal" ? "집중" : band === "borderline" ? "경계" : "이탈"}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${band ? bandBgClass[band] : "bg-gray-400"}`}
    />
  );
}
