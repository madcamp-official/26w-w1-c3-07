/**
 * S2 목적 위젯 — pill/카드/편집 3상태 (FR-001).
 * - 자유 위치 드래그 — 위치는 settings.widget.position에 저장 (FR-012)
 * - 플레이어 겹침 자동 축소 (playerRect prop + settings.widget.autoCollapse)
 * - x 버튼 10분 숨김, 일시정지 중 반투명 + [재개], 목적 갱신 하이라이트
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from "react";
import { useStore } from "zustand";
import { BandStackBar } from "../components/Bars";
import { LogoMark } from "../components/Owl";
import { btnGhost, btnGoal, btnGhostDanger, inputBase } from "../components/controls";
import {
  clampWidgetPosition,
  estimateSessionBands,
  fmtDuration,
  fmtElapsed,
  fmtPercent,
  shortGoal,
  sourceBadge,
  sourceLabel,
  todayBandsOf,
  type WidgetCorner,
} from "../format";
import { GOAL_MAX_LEN, type WidgetPosition } from "../../core/types";
import { selectPaused } from "../store";
import type { GoalSource, Settings } from "../../core/types";
import type { BandSplit } from "../components/Bars";
import type { PlayerRect, TtokbaroStore, WidgetMode } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

const MARGIN = 16;

const cornerStyle: Record<WidgetCorner, CSSProperties> = {
  "bottom-right": { right: MARGIN, bottom: MARGIN },
  "bottom-left": { left: MARGIN, bottom: MARGIN },
  "top-right": { right: MARGIN, top: MARGIN },
  "top-left": { left: MARGIN, top: MARGIN },
};

/** 포인터가 이 이상 움직여야 드래그로 확정한다 (U-6 클릭 보호) */
const DRAG_THRESHOLD_PX = 4;

/**
 * 포인터 드래그 → 자유 위치 이동 (FR-012).
 * 이동이 있었으면(임계값 통과) 클릭을 무시하고, 놓을 때 뷰포트 clamp 후 commit한다.
 * 드래그 중에는 로컬 state로 구동(설정 저장 라운드트립 지연 없음), 리사이즈 시 clamp 보정.
 */
function useFreeDrag(
  initial: WidgetPosition | null,
  commit: (pos: WidgetPosition) => void,
  getContainer: () => HTMLElement | null,
) {
  const [pos, setPos] = useState<WidgetPosition | null>(initial);
  const [dragging, setDragging] = useState(false);
  const draggedRef = useRef(false);
  const sizeRef = useRef({ width: 0, height: 0 });

  useEffect(() => {
    setPos(initial);
  }, [initial]);

  // 뷰포트 축소 등으로 저장 위치가 밖으로 나가면 시각적으로만 clamp 보정한다 (FR-012 예외)
  useEffect(() => {
    const onResize = () => {
      setPos((prev) =>
        prev === null || sizeRef.current.width === 0
          ? prev
          : clampWidgetPosition(
              prev,
              sizeRef.current.width,
              sizeRef.current.height,
              window.innerWidth,
              window.innerHeight,
            ),
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startDrag = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const container = getContainer();
    const rect = (container ?? el).getBoundingClientRect();
    sizeRef.current = { width: rect.width, height: rect.height };
    const grabOffsetX = e.clientX - rect.left;
    const grabOffsetY = e.clientY - rect.top;
    el.setPointerCapture(e.pointerId);
    draggedRef.current = false;
    setDragging(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const track = (ev: PointerEvent): WidgetPosition =>
      clampWidgetPosition(
        { x: ev.clientX - grabOffsetX, y: ev.clientY - grabOffsetY },
        sizeRef.current.width,
        sizeRef.current.height,
        window.innerWidth,
        window.innerHeight,
      );
    const move = (ev: PointerEvent) => {
      // U-6 — 클릭 판정을 위한 이동 임계값: 미세한 손떨림으로 드래그가 확정되어
      // x 버튼·클릭이 무시되는 실패를 막는다
      if (!draggedRef.current) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
        draggedRef.current = true;
      }
      setPos(track(ev));
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      setDragging(false);
      if (draggedRef.current) {
        const final = track(ev);
        setPos(final);
        commit(final);
      }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return { pos, dragging, startDrag, wasDragged: () => draggedRef.current };
}

// ---------- 프레젠테이션 ----------

export interface GoalWidgetViewProps {
  mode: WidgetMode;
  corner: WidgetCorner;
  /** 사용자가 저장한 자유 위치 — null이면 corner 기본 배치 (FR-012) */
  position: WidgetPosition | null;
  size: Settings["widget"]["size"];
  autoCollapse: boolean;
  paused: boolean;
  highlight: boolean;
  goalText: string | null;
  goalSource: GoalSource | null;
  elapsedMs: number;
  onGoalMs: number;
  driftCount: number;
  /** 부합률 0~1 — 목적이 없으면 null ("—"로 표시) */
  onGoalRatio: number | null;
  split: BandSplit;
  playerRect: PlayerRect | null;
  recentGoals: string[];
  onExpand(): void;
  onCollapse(): void;
  onHide(): void;
  onEditStart(): void;
  onEditCancel(): void;
  onEditSubmit(text: string): void;
  onEndSession(): void;
  onResume(): void;
  onPositionCommit(position: WidgetPosition): void;
}

export function GoalWidgetView(props: GoalWidgetViewProps) {
  const { pos, dragging, startDrag, wasDragged } = useFreeDrag(
    props.position,
    props.onPositionCommit,
    () => boxRef.current,
  );
  const boxRef = useRef<HTMLDivElement | null>(null);
  const collapsedByPlayer = useRef(false);
  /** 축소를 유발했던 playerRect — 같은 rect에서의 재판정 루프(card↕pill 플립플롭)를 막는다 (F-2) */
  const collapsedAtRect = useRef<PlayerRect | null>(null);

  // 플레이어 겹침 → pill 자동 축소, 벗어나면 복원 (설정 on일 때만)
  // v0.1.3 — position(드래그 결과)도 의존성에 추가: 위젯을 플레이어 위로 드래그한 직후에도
  // 겹침을 재판정한다 (쇼츠 QA F — rect 불변이라 재판정이 안 돼던 문제)
  useEffect(() => {
    if (!props.autoCollapse || !props.playerRect) return;
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const p = props.playerRect;
    const overlaps =
      !(r.right < p.left || r.left > p.right || r.bottom < p.top || r.top > p.bottom);
    if (overlaps && props.mode === "card") {
      collapsedByPlayer.current = true;
      collapsedAtRect.current = props.playerRect;
      props.onCollapse();
    } else if (
      !overlaps &&
      collapsedByPlayer.current &&
      props.mode === "pill" &&
      // F-2(React #185) — pill로 줄어든 뒤 같은 playerRect에서 겹침 판정이 뒤집혀
      // expand→collapse 동기 루프가 돌아 오버레이 전체가 언마운트된 바 있다.
      // 축소 시점과 같은 rect에서는 복원을 재시도하지 않는다.
      props.playerRect !== collapsedAtRect.current
    ) {
      collapsedByPlayer.current = false;
      props.onExpand();
    }
  }, [props.playerRect, props.mode, props.autoCollapse, props.position, props.onCollapse, props.onExpand]);

  const draggable = props.mode !== "edit" && !props.paused;
  const beginDrag = (e: ReactPointerEvent) => {
    if (draggable) startDrag(e);
  };
  const cardWidth = props.size === "small" ? "w-[240px]" : "w-[272px]";

  let body: ReactNode;
  if (props.mode === "pill") {
    body = (
      <div
        className={`flex items-center gap-1.5 rounded-full py-1.5 pl-2 pr-1.5 shadow-card backdrop-blur ${
          props.paused ? "bg-white/60" : "bg-white/95"
        } ${props.highlight ? "ring-2 ring-goal" : ""}`}
      >
        {props.paused ? (
          <button
            type="button"
            onClick={props.onResume}
            className="flex items-center gap-1.5 rounded-full px-0.5 text-left"
            aria-label="일시정지 해제"
          >
            <LogoMark size={22} />
            <span className="text-[12px] font-semibold text-ink">일시정지 중 — 재개</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onPointerDown={beginDrag}
              onClick={() => {
                if (wasDragged()) return;
                if (props.goalText) props.onExpand();
                else props.onEditStart();
              }}
              className="flex min-w-0 cursor-grab items-center gap-1.5 rounded-full pl-0.5 pr-1 text-left active:cursor-grabbing"
              aria-label={props.goalText ? `목적 펼치기: ${props.goalText}` : "목적 설정하기"}
            >
              <LogoMark size={22} />
              <span className="truncate text-[12px] font-semibold text-ink">
                {props.goalText ? shortGoal(props.goalText) : "목적 없음 — 눌러서 설정"}
              </span>
              <span aria-hidden className="text-[10px] text-ink-soft">
                ▾
              </span>
            </button>
            <button
              type="button"
              onClick={props.onHide}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              aria-label="위젯 10분간 숨기기"
              title="10분간 숨기기"
              className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-black/10"
            >
              <svg width="11" height="11" viewBox="0 0 10 10" aria-hidden>
                <path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </>
        )}
      </div>
    );
  } else if (props.mode === "edit") {
    body = <EditCard {...props} />;
  } else {
    body = (
      <div
        className={`relative rounded-[14px] bg-white/95 p-3.5 shadow-float backdrop-blur ${cardWidth} ${
          props.highlight ? "ring-2 ring-goal" : ""
        }`}
      >
        <div
          onPointerDown={beginDrag}
          title="드래그해서 원하는 위치로 옮길 수 있어요"
          className="-mx-1 -mt-1 mb-2 flex cursor-grab items-center gap-1.5 rounded-lg px-1 py-0.5 active:cursor-grabbing"
        >
          <LogoMark size={22} />
          <span className="text-[11px] font-bold tracking-wide text-ink-soft">지금의 목적</span>
          {/* 목적 없음(세션 전)에는 출처 배지를 숨긴다 */}
          {props.goalText !== null && props.goalSource !== null && (
            <span className="ml-auto rounded-full bg-goal/20 px-1.5 py-0.5 text-[10px] font-semibold text-borderline-deep">
              {sourceBadge[props.goalSource]}
            </span>
          )}
        </div>
        <p className="text-[14px] font-bold leading-snug text-ink" title={props.goalText ? `${props.goalText} — ${props.goalSource ? sourceLabel[props.goalSource] : ""}` : undefined}>
          {props.goalText ?? "목적 없음"}
        </p>
        {props.goalText === null ? (
          <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">목적을 설정하면 세션이 시작돼요</p>
        ) : (
          <dl className="mt-2.5 space-y-1 text-[12px]">
            <div className="flex justify-between">
              <dt className="text-ink-soft">세션 경과</dt>
              <dd className="font-semibold tabular-nums text-ink">{fmtElapsed(props.elapsedMs)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">목적 부합 · 이탈</dt>
              <dd className="font-semibold tabular-nums text-ongoal-deep">
                {fmtDuration(props.onGoalMs)} · {props.driftCount}회
              </dd>
            </div>
          </dl>
        )}
        <div className="mt-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="text-ink-soft">부합률 게이지</span>
            <span className="tabular-nums text-ink">
              {props.onGoalRatio === null ? "—" : fmtPercent(props.onGoalRatio)}
            </span>
          </div>
          <BandStackBar split={props.split} height={6} className="mt-1" />
        </div>
        <div className="mt-3 flex gap-1.5">
          {props.goalText === null ? (
            <button type="button" className={`${btnGoal} flex-1 py-1.5 text-[12px]`} onClick={props.onEditStart}>
              목적 설정하기
            </button>
          ) : (
            <>
              <button type="button" className={`${btnGhost} flex-1 py-1.5 text-[12px]`} onClick={props.onEditStart}>
                목적 변경
              </button>
              <button type="button" className={`${btnGhostDanger} flex-1 py-1.5 text-[12px]`} onClick={props.onEndSession}>
                세션 종료
              </button>
            </>
          )}
        </div>
        {props.paused && (
          <div className="absolute inset-0 flex items-center justify-center rounded-[14px] bg-white/70">
            <button type="button" className={`${btnGoal} px-4`} onClick={props.onResume}>
              재개
            </button>
          </div>
        )}
      </div>
    );
  }

  // v0.1.3 — 위젯 위 휠 이벤트는 유튜브로 전달한다(쇼츠 스와이프·페이지 스크롤 차단 방지).
  // 순간적으로 위젯을 숨겨 하단 요소를 찾은 뒤 복제 휠을 디스패치한다.
  const forwardWheel = (e: ReactWheelEvent): void => {
    const native = e.nativeEvent;
    const host = document.getElementById("ttokbaro-host");
    if (host === null) return;
    const prevDisplay = host.style.display;
    host.style.display = "none";
    const under = document.elementFromPoint(native.clientX, native.clientY);
    host.style.display = prevDisplay;
    if (under === null) return;
    under.dispatchEvent(
      new WheelEvent("wheel", {
        deltaX: native.deltaX,
        deltaY: native.deltaY,
        clientX: native.clientX,
        clientY: native.clientY,
        bubbles: true,
        cancelable: true,
      }),
    );
  };

  return (
    <div
      ref={boxRef}
      className="pointer-events-none absolute"
      style={{ ...(pos !== null ? { left: pos.x, top: pos.y } : cornerStyle[props.corner]), zIndex: OVERLAY_Z.widget }}
    >
      <div
        className={`pointer-events-auto ${dragging ? "" : "transition-[top,left,bottom,right] duration-200"}`}
        onWheel={forwardWheel}
      >
        {body}
      </div>
    </div>
  );
}

/** 편집 카드 — 50자 입력 + 최근 목적 칩 + 저장/취소 (FR-001 C) */
function EditCard(props: GoalWidgetViewProps) {
  const [draft, setDraft] = useState(props.goalText ?? "");
  const submit = () => {
    const v = draft.trim();
    if (v) props.onEditSubmit(v);
    else props.onEditCancel();
  };
  return (
    <div className={`rounded-[14px] bg-white p-3.5 shadow-float ${props.size === "small" ? "w-[240px]" : "w-[272px]"}`}>
      <div className="flex items-center gap-1.5">
        <LogoMark size={22} />
        <span className="text-[11px] font-bold tracking-wide text-ink-soft">목적 수정</span>
        <span className="ml-auto tabular-nums text-[11px] text-ink-soft">
          {draft.length}/{GOAL_MAX_LEN}
        </span>
      </div>
      <input
        autoFocus
        value={draft}
        maxLength={GOAL_MAX_LEN}
        placeholder="이번 세션의 목적을 입력해요"
        aria-label="목적 입력 (최대 50자)"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") props.onEditCancel();
        }}
        className={`${inputBase} mt-2.5`}
      />
      <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
        입력하지 않고 검색해도 다음 검색어로 자동 설정돼요
      </p>
      {props.recentGoals.length > 0 && (
        <div className="mt-2">
          <p className="text-[11px] font-semibold text-ink-soft">추천 목적 (최근)</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {props.recentGoals.map((g) => (
              <li key={g}>
                <button
                  type="button"
                  onClick={() => setDraft(g)}
                  className="rounded-full bg-goal/15 px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-goal/25"
                >
                  {g}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex gap-1.5">
        <button type="button" className={`${btnGoal} flex-1 py-1.5 text-[12px]`} disabled={!draft.trim()} onClick={submit}>
          저장
        </button>
        <button type="button" className={`${btnGhost} flex-1 py-1.5 text-[12px]`} onClick={props.onEditCancel}>
          취소
        </button>
      </div>
    </div>
  );
}

// ---------- 컨테이너 (스토어 바인딩) ----------

export function GoalWidget({ store }: { store: TtokbaroStore }) {
  const phase = useStore(store, (s) => s.snapshot.state.phase);
  const hiddenUntil = useStore(store, (s) => s.widgetHiddenUntil);
  const showWidget = useStore(store, (s) => s.showWidget);
  const [, forceTick] = useState(0);

  // 숨김 만료 타이머 (10분)
  useEffect(() => {
    if (hiddenUntil <= Date.now()) return;
    const id = window.setTimeout(() => {
      showWidget();
      forceTick((n) => n + 1);
    }, hiddenUntil - Date.now());
    return () => window.clearTimeout(id);
  }, [hiddenUntil, showWidget]);

  const goalCreatedAt = useStore(store, (s) => s.snapshot.state.goal?.createdAt ?? 0);
  // 목적 설정·갱신 감지 → 하이라이트 (U-2 — 첫 설정(0 → t)도 하이라이트 대상)
  const prevCreatedAt = useRef(0);
  useEffect(() => {
    if (goalCreatedAt === 0) {
      prevCreatedAt.current = 0;
      return;
    }
    if (goalCreatedAt !== prevCreatedAt.current) {
      store.getState().markGoalHighlight();
    }
    prevCreatedAt.current = goalCreatedAt;
  }, [goalCreatedAt, store]);

  const highlightUntil = useStore(store, (s) => s.goalHighlightUntil);
  const highlight = highlightUntil > Date.now();

  const mode = useStore(store, (s) => s.widgetMode);
  const settings = useStore(store, (s) => s.snapshot.settings);
  const paused = useStore(store, selectPaused);
  const goal = useStore(store, (s) => s.snapshot.state.goal);
  const stats = useStore(store, (s) => s.snapshot.state.stats);
  const daily = useStore(store, (s) => s.snapshot.daily);
  const recentGoals = useStore(store, (s) => s.recentGoals);
  const playerRect = useStore(store, (s) => s.playerRect);

  if (phase === "idle" || hiddenUntil > Date.now()) return null;

  return (
    <GoalWidgetView
      mode={mode}
      corner={settings.widget.corner}
      position={settings.widget.position ?? null}
      size={settings.widget.size}
      autoCollapse={settings.widget.autoCollapse}
      paused={paused}
      highlight={highlight}
      goalText={goal?.text ?? null}
      goalSource={goal?.source ?? null}
      elapsedMs={stats.watchMs}
      onGoalMs={stats.onGoalMs}
      driftCount={stats.driftCount}
      onGoalRatio={goal === null ? null : stats.watchMs > 0 ? stats.onGoalMs / stats.watchMs : 0}
      split={
        goal === null
          ? { onGoalMs: 0, borderlineMs: 0, driftMs: 0 } // 세션 전 — 합계 0 → 회색 게이지
          : estimateSessionBands(stats.watchMs, stats.onGoalMs, todayBandsOf(daily))
      }
      playerRect={playerRect}
      recentGoals={recentGoals}
      onExpand={() => store.getState().setWidgetMode("card")}
      onCollapse={() => store.getState().setWidgetMode("pill")}
      onHide={() => store.getState().hideWidget10min()}
      onEditStart={() => store.getState().setWidgetMode("edit")}
      onEditCancel={() => store.getState().setWidgetMode("pill")}
      onEditSubmit={(text) => {
        store.getState().setGoal(text, "manual");
        store.getState().setWidgetMode("card");
        store.getState().markGoalHighlight();
      }}
      onEndSession={() => store.getState().endSessionNow()}
      onResume={() => store.getState().resume()}
      onPositionCommit={(position) =>
        store.getState().updateSettings({ widget: { ...settings.widget, position } })
      }
    />
  );
}
