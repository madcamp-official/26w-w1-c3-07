/**
 * 똑바로 — 관련도 판정 엔진 (FR-003, 로컬 휴리스틱 v1 · 네트워크 없음)
 *
 * 점수 산출 ("자카드 개조" — 오버랩 계수 계열):
 *   커버리지(부분) = |목적 토큰 ∩ 신호 토큰| / |목적 토큰|
 *   기본 점수 = 100 × (제목 0.5 × 커버리지 + 채널 0.2 × 커버리지 + 태그 0.3 × 커버리지)
 *
 * 가중치 합이 1이므로 단일 신호(제목만) 완전 일치는 50점(경계)이 된다 —
 * 보수적 설계로, 부합(55+)은 2차 신호(채널·태그) 또는 '검색 직후' 보정이 있을 때 나온다.
 * 경계(35~54)는 FR-003 기준 무경고 구간이므로 오탐 위험이 없다.
 *
 * 행동 보정: 추천 체인 2회 이상 -20 / 자동재생 -10 / 검색 직후 +10
 * fail-open (NFR-05): 목적·영상 신호 토큰이 모두 비면 판정 불가 → 부합 취급(점수 100).
 * 오탐보다 미탐이 안전하다는 명세 원칙에 따른다.
 */
import { RELEVANCE_THRESHOLDS } from "./types";
import type { DriftAssessment, Goal, VideoSignal } from "./types";
import { tokenize } from "./tokenize";

/** 신호원별 가중치 (합 = 1) */
export const SIGNAL_WEIGHTS = { title: 0.5, channel: 0.2, tags: 0.3 } as const;

/** 행동 신호 보정값 (FR-003: 체인 2회↑ -20 / 자동재생 -10 / 검색 직후 +10) */
export const ACTION_ADJUST = {
  recommendChainFrom: 2,
  recommendChain: -20,
  autoplay: -10,
  freshSearch: 10,
} as const;

/** content가 수집한 행동 신호 (타입 계약상 video-changed에 미포함 — background가 보완) */
export interface ActionSignals {
  recommendChain: number;
  autoplay: boolean;
  freshSearch: boolean;
}

/** 채널 비교용 정규화 — "@" 핸들 접두 제거·소문자·공백 정리 (허용 채널·면제 채널 공용).
 *  쇼츠 채널 바는 "@3blue1brown" 핸들 표기를 내보낸다: 접두를 남기면 허용 채널·[계속 보기] 면제가
 *  같은 채널에도 맞지 않아 부합 영상에 이탈 경고가 떴다(v0.1.5, feedback-4 재현 B'). */
export function normalizeChannelName(channel: string): string {
  return channel.trim().replace(/^@+/, "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * 유튜브 DOM 수집에서 생기는 채널명 중복을 정리한다 (F-7).
 * 예: "코딩애플 코딩애플" → "코딩애플", "크랩 KLAB 크랩 KLAB" → "크랩 KLAB"
 * ① 전체 이름이 두 번 이어 붙은 형태(짝수 단어, 앞뒤 절반이 동일)를 한 번으로 줄이고
 * ② 그래도 남은 연속 단어 중복(“KLAB KLAB”)을 제거한다.
 */
export function dedupeChannelName(channel: string): string {
  const normalized = channel.replace(/\s+/g, " ").trim();
  if (normalized === "") return "";
  const words = normalized.split(" ");
  if (words.length % 2 === 0) {
    const half = words.length / 2;
    const first = words.slice(0, half).join(" ");
    const second = words.slice(half).join(" ");
    if (first === second) return first;
  }
  const deduped: string[] = [];
  for (const word of words) {
    if (deduped.length > 0 && deduped[deduped.length - 1] === word) continue;
    deduped.push(word);
  }
  return deduped.join(" ");
}

/** 임계(RELEVANCE_THRESHOLDS) 기준 밴드 판정 */
export function bandOf(score: number): DriftAssessment["band"] {
  if (score >= RELEVANCE_THRESHOLDS.onGoal) return "on-goal";
  if (score >= RELEVANCE_THRESHOLDS.borderline) return "borderline";
  return "drift";
}

/**
 * 현재 영상과 목적의 관련도를 0~100으로 판정한다.
 * @param allowedChannels 허용 채널(FR-006) — 일치 시 판정 없이 즉시 on-goal(100)
 */
export function assessRelevance(
  signal: VideoSignal,
  goal: Goal,
  action: ActionSignals,
  allowedChannels: readonly string[] = [],
): DriftAssessment {
  const reasons: string[] = [];
  const videoId = signal.videoId;

  // 허용 채널 → 항상 관련 취급 (FR-003 예외)
  const channelKey = normalizeChannelName(signal.channel);
  if (channelKey !== "" && allowedChannels.some((c) => normalizeChannelName(c) === channelKey)) {
    return {
      score: 100,
      band: "on-goal",
      reasons: [`허용 채널('${signal.channel}') — 항상 부합 취급`],
      videoId,
    };
  }

  const goalTokens = new Set(tokenize(goal.text));
  if (goalTokens.size === 0) {
    return {
      score: 100,
      band: "on-goal",
      reasons: ["목적에서 유효 토큰 없음 — 판정 보류(부합 취급)"],
      videoId,
    };
  }

  const parts: Array<{ label: string; weight: number; tokens: Set<string> }> = [
    {
      // FR-011 — 재생목록 제목 토큰을 제목 파트에 병합(가중치 구조는 유지)
      label: signal.playlist !== undefined && signal.playlist !== "" ? "제목·재생목록" : "제목",
      weight: SIGNAL_WEIGHTS.title,
      tokens: new Set([
        ...tokenize(signal.title),
        ...(signal.playlist !== undefined && signal.playlist !== "" ? tokenize(signal.playlist) : []),
      ]),
    },
    { label: "채널", weight: SIGNAL_WEIGHTS.channel, tokens: new Set(tokenize(signal.channel)) },
    {
      label: "태그",
      weight: SIGNAL_WEIGHTS.tags,
      tokens: new Set(signal.tags.flatMap((tag) => tokenize(tag))),
    },
  ];
  if (parts.every((part) => part.tokens.size === 0)) {
    return {
      score: 100,
      band: "on-goal",
      reasons: ["영상 신호 토큰 없음 — 판정 보류(부합 취급)"],
      videoId,
    };
  }

  let base = 0;
  for (const part of parts) {
    if (part.tokens.size === 0) {
      reasons.push(`${part.label} 신호 없음(기여 0)`);
      continue;
    }
    const matched = [...goalTokens].filter((token) => part.tokens.has(token));
    const coverage = matched.length / goalTokens.size;
    const contribution = part.weight * coverage * 100;
    base += contribution;
    const preview = matched.slice(0, 6).join(", ");
    reasons.push(
      `${part.label} 일치 ${matched.length}/${goalTokens.size}${preview === "" ? "" : ` (${preview})`} → +${contribution.toFixed(1)}`,
    );
  }

  let score = base;
  if (action.recommendChain >= ACTION_ADJUST.recommendChainFrom) {
    score += ACTION_ADJUST.recommendChain;
    reasons.push(`추천 체인 ${action.recommendChain}회 → ${ACTION_ADJUST.recommendChain}`);
  }
  if (action.autoplay) {
    score += ACTION_ADJUST.autoplay;
    reasons.push(`자동재생 유입 → ${ACTION_ADJUST.autoplay}`);
  }
  if (action.freshSearch) {
    score += ACTION_ADJUST.freshSearch;
    reasons.push(`검색 직후 유입 → +${ACTION_ADJUST.freshSearch}`);
  }

  const final = Math.round(Math.max(0, Math.min(100, score)));
  reasons.push(`기본 ${base.toFixed(1)} → 최종 ${final}`);
  return { score: final, band: bandOf(final), reasons, videoId };
}
