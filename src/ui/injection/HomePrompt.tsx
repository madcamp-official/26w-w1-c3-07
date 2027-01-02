/**
 * U-18 홈 목적 물음 — 유튜브 홈("/")에서 목적이 없을 때 "이번엔 무엇을 보러 왔나요?"를 묻는 pill.
 * - [검색으로 정하기]는 유튜브 검색창으로 포커스(첫 검색이 곧 목적 설정), [직접 입력]은 작은 카드로 확장
 * - 닫음은 이번 홈 방문에만 유효(메모리 상태) — 홈을 벗어났다 돌아오면 다시 물어본다
 * - 표시 조건 계산은 src/ui/homePrompt.ts(순수 헬퍼)가 소유한다
 * - SearchHint가 홈에서는 뜨지 않으므로(SearchHint가 홈을 양보), 홈 우하단은 이 컴포넌트가 책임진다
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { btnGhost, btnGoal, inputBase } from "../components/controls";
import { GOAL_MAX_LEN } from "../../core/types";
import { HOME_PATHNAME, shouldShowHomePrompt } from "../homePrompt";
import { focusYouTubeSearch } from "./searchInput";
import type { TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

/**
 * 유튜브 SPA 경로 추적 — yt-navigate-finish 이벤트 + 1초 폴링 폴백
 * (content/index.ts의 URL 감지와 같은 다중 폴백 체계, P4).
 */
export function useYouTubePathname(): string {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    document.addEventListener("yt-navigate-finish", sync);
    const id = window.setInterval(sync, 1000);
    return () => {
      document.removeEventListener("yt-navigate-finish", sync);
      window.clearInterval(id);
    };
  }, []);
  return pathname;
}

export function HomePrompt({ store }: { store: TtokbaroStore }) {
  const phase = useStore(store, (s) => s.snapshot.state.phase);
  const hasGoal = useStore(store, (s) => s.snapshot.state.goal !== null);
  const onboardingStep = useStore(store, (s) => s.onboardingStep);
  const warningLevel = useStore(store, (s) => s.warning?.payload.level ?? 0);
  const paused = useStore(store, (s) => s.snapshot.pausedUntil > Date.now());
  const widgetCorner = useStore(store, (s) => s.snapshot.settings.widget.corner);
  const widgetPosition = useStore(store, (s) => s.snapshot.settings.widget.position);
  const widgetHiddenUntil = useStore(store, (s) => s.widgetHiddenUntil);

  const pathname = useYouTubePathname();

  // 닫음·확장은 이번 홈 방문에만 유효 — 홈을 벗어났다 돌아오면 리셋한다
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const wasHomeRef = useRef(pathname === HOME_PATHNAME);
  useEffect(() => {
    const onHome = pathname === HOME_PATHNAME;
    if (onHome && !wasHomeRef.current) {
      setDismissed(false);
      setExpanded(false);
      setDraft("");
    }
    wasHomeRef.current = onHome;
  }, [pathname]);

  const visible = shouldShowHomePrompt({ pathname, phase, hasGoal, onboardingStep, warningLevel, paused, dismissed });
  if (!visible) return null;

  // 세션 전 목적 위젯 pill이 우하단 코너(기본 위치)를 쓰고 있으면 한 칸 위로 피해 쌓인다
  const widgetAtCorner =
    phase !== "idle" &&
    widgetHiddenUntil <= Date.now() &&
    widgetCorner === "bottom-right" &&
    !widgetPosition;

  const dismiss = () => {
    setDismissed(true);
    setExpanded(false);
  };

  // 검색창으로 포커스 — 첫 검색이 곧 목적 설정 (searchInput.ts의 세대별 다중 폴백 + 버튼 클릭 폴백)
  const focusSearch = () => {
    focusYouTubeSearch(document);
    dismiss();
  };

  const save = () => {
    const value = draft.trim().slice(0, GOAL_MAX_LEN);
    if (!value) return;
    store.getState().setGoal(value, "manual");
    dismiss();
  };

  return (
    <div
      className={`anim-slide-up pointer-events-auto absolute right-4 ${widgetAtCorner ? "bottom-16" : "bottom-4"}`}
      style={{ zIndex: OVERLAY_Z.widget }}
    >
      {expanded ? (
        <div className="w-[272px] rounded-[14px] bg-white/95 p-3 shadow-card backdrop-blur">
          <div className="flex items-center gap-1.5">
            <span aria-hidden className="text-[13px]">🦉</span>
            <span className="text-[11px] font-bold tracking-wide text-ink-soft">이번 세션의 목적</span>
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
                save();
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                setExpanded(false);
              }
            }}
            className={`${inputBase} mt-2`}
          />
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              className={`${btnGoal} flex-1 py-1.5 text-[12px]`}
              disabled={!draft.trim()}
              onClick={save}
            >
              저장
            </button>
            <button
              type="button"
              className={`${btnGhost} flex-1 py-1.5 text-[12px]`}
              onClick={() => setExpanded(false)}
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1 rounded-full bg-white/95 py-1.5 pl-2 pr-1.5 shadow-card backdrop-blur">
          <span className="flex items-center gap-1.5 whitespace-nowrap pl-0.5 pr-1">
            <span aria-hidden className="text-[13px]">🦉</span>
            <span className="text-[12px] font-semibold text-ink">이번엔 무엇을 보러 왔나요?</span>
          </span>
          <button
            type="button"
            onClick={focusSearch}
            aria-label="검색창으로 이동해 목적 정하기"
            className="shrink-0 rounded-full bg-goal/20 px-2 py-0.5 text-[11px] font-semibold text-ink hover:bg-goal/30"
          >
            검색으로 정하기
          </button>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="목적 직접 입력"
            className="shrink-0 rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-ink hover:bg-black/10"
          >
            직접 입력
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="이 안내 닫기 (이번 홈 방문에서는 숨김)"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-black/10"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
