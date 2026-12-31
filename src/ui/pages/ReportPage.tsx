/**
 * S5-B 상세 리포트 — 일간/주간 탭, 주간 3색 막대, 이탈 로그 테이블,
 * CSV 내보내기·통계 초기화(확인 다이얼로그) (FR-005). 960px 콘텐츠 영역.
 */
import { useMemo, useState } from "react";
import { useStore } from "zustand";
import { BandLegend, BandStackBar, type BandSplit } from "../components/Bars";
import { ConfirmDialog, SectionCard, btnGhost, btnGhostDanger } from "../components/controls";
import {
  bandOfScore,
  bandTextClass,
  DAY_LABELS,
  fmtClock,
  fmtDuration,
  fmtPercent,
  outcomeChipClass,
  outcomeLabel,
  startOfDay,
  todayBandsOf,
} from "../format";
import type { DailyBands, TtokbaroStore } from "../store";
import type { DriftEvent, SessionLog } from "../../core/types";

type ReportTab = "daily" | "weekly";

/** 최근 7일(오늘 포함)의 일간 3색 집계 */
function last7Days(daily: DailyBands[], now: number): Array<{ dayStart: number; split: BandSplit | null }> {
  const today0 = startOfDay(now);
  return Array.from({ length: 7 }, (_, i) => {
    const dayStart = today0 - (6 - i) * 24 * 60 * 60 * 1000;
    const rec = daily.find((d) => d.dayStart === dayStart);
    return {
      dayStart,
      split: rec
        ? { onGoalMs: rec.onGoalMs, borderlineMs: rec.borderlineMs, driftMs: rec.driftMs }
        : null,
    };
  });
}

function DailyView({ store }: { store: TtokbaroStore }) {
  const daily = useStore(store, (s) => s.snapshot.daily);
  const sessions = useStore(store, (s) => s.snapshot.sessions);
  const today = todayBandsOf(daily);
  const split: BandSplit = today
    ? { onGoalMs: today.onGoalMs, borderlineMs: today.borderlineMs, driftMs: today.driftMs }
    : { onGoalMs: 0, borderlineMs: 0, driftMs: 0 };
  const total = split.onGoalMs + split.borderlineMs + split.driftMs;
  const today0 = startOfDay(Date.now());
  const todaySessions = useMemo(
    () => sessions.filter((s) => s.startedAt >= today0).sort((a, b) => b.startedAt - a.startedAt),
    [sessions, today0],
  );

  return (
    <div className="space-y-4">
      <SectionCard title="오늘 부합률" description="부합(녹) · 경계(노랑) · 이탈(적) 시청 시간 비율">
        <BandStackBar split={split} height={12} />
        <BandLegend split={split} className="mt-2.5" />
        <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
          {[
            { label: "총 시청", value: fmtDuration(total) },
            { label: "부합", value: fmtDuration(split.onGoalMs) },
            { label: "이탈 시간", value: fmtDuration(split.driftMs) },
            { label: "부합률", value: total > 0 ? fmtPercent(split.onGoalMs / total) : "—" },
          ].map((it) => (
            <div key={it.label} className="rounded-xl bg-black/[.03] p-2">
              <dt className="text-[11px] font-medium text-ink-soft">{it.label}</dt>
              <dd className="mt-0.5 tabular-nums text-[15px] font-bold text-ink">{it.value}</dd>
            </div>
          ))}
        </dl>
      </SectionCard>

      <SectionCard title="오늘의 세션">
        {todaySessions.length === 0 ? (
          <p className="text-[13px] text-ink-soft">아직 오늘의 기록이 없어요. 유튜브에서 세션을 시작해 보세요!</p>
        ) : (
          <ul className="space-y-1.5">
            {todaySessions.map((s: SessionLog) => {
              const r = s.watchMs > 0 ? s.onGoalMs / s.watchMs : 0;
              return (
                <li key={s.sessionId} className="flex items-center gap-3 rounded-xl bg-black/[.03] px-3 py-2 text-[12px]">
                  <span className="tabular-nums text-ink-soft">{fmtClock(s.startedAt)}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">
                    {s.goal === "" ? <span className="text-ink-soft">—</span> : s.goal}
                  </span>
                  <span className="tabular-nums text-ink-soft">{fmtDuration(s.watchMs)}</span>
                  <span className={`tabular-nums font-semibold ${r >= 0.55 ? "text-ongoal-deep" : r >= 0.35 ? "text-borderline-deep" : "text-drift-deep"}`}>
                    {fmtPercent(r)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function WeeklyView({ store }: { store: TtokbaroStore }) {
  const daily = useStore(store, (s) => s.snapshot.daily);
  const days = useMemo(() => last7Days(daily, Date.now()), [daily]);
  const week = days.reduce(
    (acc, d) => {
      if (!d.split) return acc;
      acc.onGoalMs += d.split.onGoalMs;
      acc.borderlineMs += d.split.borderlineMs;
      acc.driftMs += d.split.driftMs;
      return acc;
    },
    { onGoalMs: 0, borderlineMs: 0, driftMs: 0 },
  );
  const weekTotal = week.onGoalMs + week.borderlineMs + week.driftMs;

  return (
    <div className="space-y-4">
      <SectionCard
        title="주간 부합률 추이"
        description={`이번 주 부합률 ${weekTotal > 0 ? fmtPercent(week.onGoalMs / weekTotal) : "—"} · 막대는 요일별 시청 시간 3색 비율`}
      >
        <div className="flex items-end justify-between gap-2" role="img" aria-label="요일별 부합/경계/이탈 시청 시간">
          {days.map((d, i) => {
            const total = d.split ? d.split.onGoalMs + d.split.borderlineMs + d.split.driftMs : 0;
            const h = (v: number) => (total > 0 ? `${(v / total) * 100}%` : "0%");
            const isToday = i === days.length - 1;
            return (
              <div key={d.dayStart} className="flex w-full flex-col items-center gap-1.5">
                <div className="flex h-24 w-full max-w-[30px] flex-col justify-end overflow-hidden rounded-lg bg-gray-100">
                  {d.split && total > 0 && (
                    <>
                      <div className="w-full bg-drift" style={{ height: h(d.split.driftMs) }} />
                      <div className="w-full bg-borderline" style={{ height: h(d.split.borderlineMs) }} />
                      <div className="w-full bg-ongoal" style={{ height: h(d.split.onGoalMs) }} />
                    </>
                  )}
                </div>
                <span className={`text-[11px] ${isToday ? "font-bold text-ink" : "text-ink-soft"}`}>
                  {new Date(d.dayStart).getDay() === new Date().getDay() && isToday
                    ? "오늘"
                    : DAY_LABELS[new Date(d.dayStart).getDay()]}
                </span>
              </div>
            );
          })}
        </div>
        <BandLegend split={week} className="mt-3" />
      </SectionCard>
    </div>
  );
}

function DriftLogTable({ store }: { store: TtokbaroStore }) {
  const driftEvents = useStore(store, (s) => s.snapshot.driftEvents);
  const rows = useMemo(
    () => [...driftEvents].sort((a, b) => b.at - a.at).slice(0, 30),
    [driftEvents],
  );

  return (
    <SectionCard title="이탈 로그" description="최근 30건 · 로그는 90일간 보관돼요">
      {rows.length === 0 ? (
        <p className="text-[13px] text-ink-soft">이탈 기록이 없어요 — 똑똑이가 기뻐하고 있어요.</p>
      ) : (
        <div className="max-h-[280px] overflow-y-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="sticky top-0 bg-white">
              <tr className="text-[11px] font-medium text-ink-soft">
                <th scope="col" className="py-1.5 pr-2">시각</th>
                <th scope="col" className="py-1.5 pr-2">영상</th>
                <th scope="col" className="py-1.5 pr-2">관련도</th>
                <th scope="col" className="py-1.5">결과</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e: DriftEvent) => (
                <tr key={`${e.sessionId}-${e.at}`} className="border-t border-line">
                  <td className="py-2 pr-2 tabular-nums text-ink-soft">{fmtClock(e.at)}</td>
                  <td className="py-2 pr-2">
                    <span className="block max-w-[240px] truncate font-medium text-ink">
                      {e.videoTitle === "" ? <span className="text-ink-soft">—</span> : e.videoTitle}
                    </span>
                    <span className="block text-[11px] text-ink-soft">{e.channel === "" ? "—" : e.channel}</span>
                  </td>
                  <td className={`py-2 pr-2 tabular-nums font-semibold ${bandTextClass[bandOfScore(e.score)]}`}>
                    {e.score}%
                  </td>
                  <td className="py-2">
                    <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${outcomeChipClass[e.outcome]}`}>
                      {outcomeLabel[e.outcome]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

export function ReportPage({ store }: { store: TtokbaroStore }) {
  const [tab, setTab] = useState<ReportTab>("daily");
  const [confirmReset, setConfirmReset] = useState(false);
  const exportCsv = useStore(store, (s) => s.exportCsv);
  const resetStats = useStore(store, (s) => s.resetStats);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div role="tablist" aria-label="리포트 기간" className="flex gap-1 rounded-xl bg-black/5 p-1">
          {(
            [
              { key: "daily", label: "일간" },
              { key: "weekly", label: "주간" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                tab === t.key ? "bg-white text-ink shadow-card" : "text-ink-soft hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button type="button" className={btnGhost} onClick={exportCsv}>
            CSV 내보내기
          </button>
          <button type="button" className={btnGhostDanger} onClick={() => setConfirmReset(true)}>
            통계 초기화
          </button>
        </div>
      </div>

      {tab === "daily" ? <DailyView store={store} /> : <WeeklyView store={store} />}
      <DriftLogTable store={store} />

      <ConfirmDialog
        open={confirmReset}
        title="통계를 모두 초기화할까요?"
        body="세션·이탈 기록이 모두 삭제돼요. 되돌릴 수 없어요."
        confirmLabel="모두 삭제"
        danger
        onConfirm={resetStats}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
