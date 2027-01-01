/**
 * UI 공용 포맷/유틸 — 시간·비율 표기, 상태 라벨, 상태 색 클래스를 한 곳에 모은다.
 * 상태 색은 styles.css @theme 토큰(ongoal/borderline/drift/goal/action)과 대비 보정 토큰만 사용한다.
 */
import { RELEVANCE_THRESHOLDS } from "../core/types";
import type { DriftEvent, GoalSource, WidgetPosition } from "../core/types";
import type { DailyBands } from "./store";

/** 관련도 밴드 — DriftAssessment.band와 동일한 어휘 */
export type Band = "on-goal" | "borderline" | "drift";

export type WidgetCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** 당일 0시 (local) epoch ms */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayLabel(ms: number): string {
  return DAY_LABELS[new Date(ms).getDay()];
}

/** "42초" / "23분" / "1시간 5분" */
export function fmtDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}초`;
  const min = Math.floor(totalSec / 60);
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
}

/** 세션 경과용 "23:41" (1시간 이상 "1:03:41") */
export function fmtElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** ratio(0~1) → "83%" */
export function fmtPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return "0%";
  return `${Math.round(ratio * 100)}%`;
}

/** "14:02" (24시간제) */
export function fmtClock(ts: number): string {
  return new Date(ts).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** pill 등 요약 표시용 절단 */
export function shortGoal(text: string, max = 12): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 한국어 조사 선택 — 받침 유무로 와/과, 로/으로 등을 고른다 */
export function koreanParticle(word: string, noFinal: string, final: string): string {
  const trimmed = word.trim();
  const last = trimmed.charAt(trimmed.length - 1);
  if (!last) return noFinal;
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return noFinal; // 한글 밖 → 기본형
  return (code - 0xac00) % 28 === 0 ? noFinal : final;
}

/** 점수 → 밴드 판정 (FR-003 임계와 동일 기준) */
export function bandOfScore(score: number): Band {
  if (score >= RELEVANCE_THRESHOLDS.onGoal) return "on-goal";
  if (score >= RELEVANCE_THRESHOLDS.borderline) return "borderline";
  return "drift";
}

export const bandLabel: Record<Band, string> = {
  "on-goal": "부합",
  borderline: "경계",
  drift: "이탈",
};

export const bandBgClass: Record<Band, string> = {
  "on-goal": "bg-ongoal",
  borderline: "bg-borderline",
  drift: "bg-drift",
};

/** 밝은 배경 위 작은 텍스트용 대비 보정 색 (AA) */
export const bandTextClass: Record<Band, string> = {
  "on-goal": "text-ongoal-deep",
  borderline: "text-borderline-deep",
  drift: "text-drift-deep",
};

export const outcomeLabel: Record<DriftEvent["outcome"], string> = {
  returned: "복귀",
  "kept-watching": "유지",
  "goal-changed": "목적 변경",
  open: "기록 중",
};

export const outcomeChipClass: Record<DriftEvent["outcome"], string> = {
  returned: "bg-ongoal/10 text-ongoal-deep",
  "kept-watching": "bg-borderline/15 text-borderline-deep",
  "goal-changed": "bg-action/10 text-action-deep",
  open: "bg-black/5 text-ink-soft",
};

/** 위젯 카드 출처 배지 (짧은 표기) */
export const sourceBadge: Record<GoalSource, string> = {
  "auto-search-llm": "자동 · LLM 정제",
  "auto-search-raw": "자동 · 원문",
  manual: "직접 입력",
};

/** 카드/옵션용 출처 상세 문구 */
export const sourceLabel: Record<GoalSource, string> = {
  "auto-search-llm": "검색어에서 자동 설정 (LLM 정제)",
  "auto-search-raw": "검색어에서 자동 설정 (원문)",
  manual: "직접 입력",
};

/** 오늘(해당 날짜)의 일간 3색 집계 */
export function todayBandsOf(daily: DailyBands[], now = Date.now()): DailyBands | null {
  const dayStart = startOfDay(now);
  return daily.find((d) => d.dayStart === dayStart) ?? null;
}

/**
 * 세션 게이지의 3색 분배 — RuntimeState는 부합 시간만 알므로,
 * 나머지(미판정) 구간은 오늘의 경계:이탈 비율로 추정해 그린다 (표시 전용).
 *
 * v0.1.3 — 오늘 판정된 경계·이탈이 없으면 미판정 구간을 색으로 추정하지 않는다:
 * 근거 없는 주황/빨강(구 폴백 60:40) 대신 판정된 부합 시간만 그린다(합계 0이면 회색 바).
 * 목적 직후·판정 대기 구간이 무색(무근거 색)으로 표시되던 혼란을 없앤다.
 */
export function estimateSessionBands(
  watchMs: number,
  onGoalMs: number,
  today: DailyBands | null,
): { onGoalMs: number; borderlineMs: number; driftMs: number } {
  const rest = Math.max(0, watchMs - onGoalMs);
  const b = Math.max(0, today?.borderlineMs ?? 0);
  const d = Math.max(0, today?.driftMs ?? 0);
  if (b + d <= 0) {
    return { onGoalMs: onGoalMs, borderlineMs: 0, driftMs: 0 };
  }
  const bRatio = b / (b + d);
  return { onGoalMs: onGoalMs, borderlineMs: rest * bRatio, driftMs: rest * (1 - bRatio) };
}

/** CSV 파일 다운로드 (popup/options에서만 호출) */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 옵션 페이지의 리포트/설정 뷰를 해시로 연다 (S4 하단 → S5-B/S6).
 * v0.1.3 픽스 — 콘텐츠 스크립트에는 chrome.tabs가 없고 웹페이지의
 * window.open(chrome-extension://…)는 Chrome이 차단한다("차단됨" 에러).
 * background에 탭 생성을 위임해 모든 컨텍스트에서 연다.
 */
export function openOptionsPage(hash: "report" | "settings"): void {
  try {
    if (typeof chrome !== "undefined" && chrome.runtime?.id) {
      void chrome.runtime.sendMessage({ type: "open-options", hash }, () => void chrome.runtime.lastError);
      return;
    }
  } catch {
    // 확장 컨텍스트 무효 — 개발 프리뷰 폴백
  }
  window.open(`/src/options/index.html#${hash}`, "_blank");
}

// ---------- 위젯 자유 위치 (FR-012) ----------
/**
 * 위젯 위치를 뷰포트 안으로 clamp한다 (FR-012).
 * 순수 함수 — 컴포넌트는 window.innerWidth/innerHeight를 넘겨 호출한다.
 */
export function clampWidgetPosition(
  pos: WidgetPosition,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 16,
): WidgetPosition {
  const maxX = Math.max(margin, viewportWidth - width - margin);
  const maxY = Math.max(margin, viewportHeight - height - margin);
  return {
    x: Math.round(Math.min(Math.max(pos.x, margin), maxX)),
    y: Math.round(Math.min(Math.max(pos.y, margin), maxY)),
  };
}
