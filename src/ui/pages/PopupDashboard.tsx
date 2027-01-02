/**
 * S4 팝업 대시보드 — 360px 상황판 (FR-005 요약).
 * 현재 목적 + 상태 도트, 세션 카드, 빠른 조작 3버튼, 오늘의 요약 3색 스택바,
 * [상세 리포트][설정]. 유튜브 세션 없으면 대기 상태.
 */
import { useState } from "react";
import { useStore } from "zustand";
import { BandLegend, BandStackBar, StatusDot } from "../components/Bars";
import { LogoMark } from "../components/Owl";
import { btnGhost, btnGoal, inputBase } from "../components/controls";
import {
  estimateSessionBands,
  fmtDuration,
  fmtElapsed,
  fmtPercent,
  openOptionsPage,
  todayBandsOf,
  type Band,
} from "../format";
import { selectPaused } from "../store";
import type { TtokbaroStore } from "../store";
import { GOAL_MAX_LEN } from "../../core/types";

function statusLine(band: Band | null, hasGoal: boolean): { text: string; className: string } {
  if (!hasGoal) return { text: "목적을 설정하면 세션이 시작돼요", className: "text-ink-soft" };
  switch (band) {
    case "on-goal":
      return { text: "집중 유지 중", className: "text-ongoal-deep" };
    case "borderline":
      return { text: "경계 — 슬쩍 돌아올까요?", className: "text-borderline-deep" };
    case "drift":
      return { text: "딴길 감지!", className: "text-drift-deep" };
    default:
      return { text: "상황을 살펴보는 중", className: "text-ink-soft" };
  }
}

export function PopupDashboard({ store }: { store: TtokbaroStore }) {
  const phase = useStore(store, (s) => s.snapshot.state.phase);
  const goal = useStore(store, (s) => s.snapshot.state.goal);
  const stats = useStore(store, (s) => s.snapshot.state.stats);
  const lastBand = useStore(store, (s) => s.snapshot.state.lastBand);
  const daily = useStore(store, (s) => s.snapshot.daily);
  const paused = useStore(store, selectPaused);
  const setGoal = useStore(store, (s) => s.setGoal);
  const endSessionNow = useStore(store, (s) => s.endSessionNow);
  const pause10min = useStore(store, (s) => s.pause10min);
  const resume = useStore(store, (s) => s.resume);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const active = phase !== "idle";
  const ratio = stats.watchMs > 0 ? stats.onGoalMs / stats.watchMs : 0;
  const status =
    phase === "idle"
      ? { text: "유튜브 세션 대기 중", className: "text-ink-soft" }
      : statusLine(lastBand, Boolean(goal));
  const today = todayBandsOf(daily);
  const todaySplit = today ?? { onGoalMs: 0, borderlineMs: 0, driftMs: 0 };

  return (
    <div className="min-h-[420px] w-[360px] bg-canvas font-sans text-ink">
      {/* 헤더 */}
      <header className="border-b border-line bg-white px-4 pb-3 pt-4">
        <div className="flex items-center gap-2">
          <LogoMark size={30} />
          <span className="text-[15px] font-bold">똑바로</span>
          {paused && (
            <span className="ml-auto rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
              10분 일시정지 중
            </span>
          )}
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <StatusDot
            band={
              active && goal
                ? lastBand === "drift"
                  ? "drift"
                  : lastBand === "borderline"
                    ? "borderline"
                    : "on-goal"
                : null
            }
          />
          <p className="min-w-0 flex-1 truncate text-[14px] font-bold">
            {active ? (goal?.text ?? "목적 없음") : "유튜브 세션 대기 중"}
          </p>
        </div>
        <p className={`mt-0.5 text-[12px] font-medium ${status.className}`}>
          {active && goal ? `${status.text} · 부합률 ${fmtPercent(ratio)}` : status.text}
        </p>
      </header>

      <div className="space-y-3 p-4">
        {/* 목적 변경 인라인 편집기 */}
        {editing && (
          <div className="rounded-[14px] border border-goal bg-white p-3 shadow-card">
            <input
              autoFocus
              value={draft}
              maxLength={GOAL_MAX_LEN}
              placeholder="새 목적을 입력해요 (최대 50자)"
              aria-label="새 목적 입력"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.trim()) {
                  setGoal(draft, "manual");
                  setEditing(false);
                  setDraft("");
                }
                if (e.key === "Escape") setEditing(false);
              }}
              className={inputBase}
            />
            <div className="mt-2 flex justify-end gap-1.5">
              <button
                type="button"
                className={`${btnGhost} py-1.5 text-[12px]`}
                onClick={() => {
                  setEditing(false);
                  setDraft("");
                }}
              >
                취소
              </button>
              <button
                type="button"
                className={`${btnGoal} py-1.5 text-[12px]`}
                disabled={!draft.trim()}
                onClick={() => {
                  setGoal(draft, "manual");
                  setEditing(false);
                  setDraft("");
                }}
              >
                저장
              </button>
            </div>
          </div>
        )}

        {/* 세션 카드 */}
        <section aria-label="이 세션" className="rounded-[14px] border border-line bg-white p-3.5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-bold text-ink-soft">이 세션</h2>
            <span className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
              {phase === "idle" ? "대기" : goal ? (goal.source === "manual" ? "직접 입력" : "자동 설정") : "목적 없음"}
            </span>
          </div>
          {goal !== null ? (
            <div className="mt-2 flex items-end justify-between">
              <div>
                <p className="tabular-nums text-[22px] font-bold leading-none">{fmtElapsed(active ? stats.watchMs : 0)}</p>
                <p className="mt-1 text-[11px] text-ink-soft">
                  이탈 {stats.driftCount}회 · 복귀 {stats.returnedCount}회
                </p>
              </div>
              <div className="text-right">
                <p className="tabular-nums text-[22px] font-bold leading-none text-ongoal-deep">{fmtPercent(ratio)}</p>
                <p className="mt-1 text-[11px] text-ink-soft">
                  부합 {fmtDuration(stats.onGoalMs)}
                </p>
              </div>
            </div>
          ) : (
            // 목적 없음(세션 전) — 0%·00:00 대신 시작 안내를 보인다
            <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">목적을 설정하면 세션이 시작돼요</p>
          )}
          <BandStackBar split={estimateSessionBands(stats.watchMs, stats.onGoalMs, today)} height={6} className="mt-2.5" />
        </section>

        {/* 빠른 조작 */}
        <section aria-label="빠른 조작">
          <h2 className="text-[12px] font-bold text-ink-soft">빠른 조작</h2>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            <button
              type="button"
              className={`${btnGhost} flex-col gap-0.5 py-2 text-[12px]`}
              onClick={() => (paused ? resume() : pause10min())}
            >
              {paused ? "재개" : "10분 일시정지"}
            </button>
            <button
              type="button"
              className={`${btnGhost} flex-col gap-0.5 py-2 text-[12px]`}
              disabled={!active}
              onClick={() => {
                endSessionNow();
                setEditing(false);
              }}
            >
              세션 종료
            </button>
            <button type="button" className={`${btnGhost} flex-col gap-0.5 py-2 text-[12px]`} onClick={() => setEditing((v) => !v)}>
              목적 변경
            </button>
          </div>
        </section>

        {/* 오늘의 요약 */}
        <section aria-label="오늘의 요약" className="rounded-[14px] border border-line bg-white p-3.5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-bold text-ink-soft">오늘의 요약</h2>
            <span className="text-[11px] text-ink-soft">
              총 {fmtDuration(todaySplit.onGoalMs + todaySplit.borderlineMs + todaySplit.driftMs)}
            </span>
          </div>
          <BandStackBar split={todaySplit} className="mt-2" />
          <BandLegend split={todaySplit} className="mt-2" />
        </section>

        {/* 하단 내비게이션 */}
        <div className="flex gap-1.5 pt-0.5">
          <button type="button" className={`${btnGhost} flex-1`} onClick={() => openOptionsPage("report")}>
            상세 리포트
          </button>
          <button type="button" className={`${btnGhost} flex-1`} onClick={() => openOptionsPage("settings")}>
            설정
          </button>
        </div>
      </div>
    </div>
  );
}
