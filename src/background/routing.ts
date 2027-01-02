/**
 * 똑바로 — runtime.sendMessage 라우팅 판정 (v0.1.4, feedback-3 검증 D2)
 *
 * popup/options(확장 페이지)와 콘텐츠 스크립트(유튜브 탭)가 같은
 * chrome.runtime.onMessage 채널을 공유한다. 두 계약(PageMessage·ContentMessage)의
 * 타입이 겹치는 get-state·session-end는 발신자 origin으로 구분하고,
 * 나머지는 구조 판정(asPageMessage·asContentMessage) 그대로 라우팅한다.
 *
 * 배경: pagehide 폴백의 session-end(by:"tab-close")가 페이지 우선 판정에 걸려
 * endSession("user")로 처리되면 모든 새로고침·탭 닫힘에서 목적·위젯 위치가 삭제되어
 * 목적 복원 TTL(FR-002, feedback-2)이 죽는다. 반대로 콘텐츠가 보내는
 * settings-update·llm-ping(위젯 드래그 위치 저장·온보딩 연결 테스트)은
 * PageMessage 경로를 유지해야 드롭되지 않는다.
 */
import { asContentMessage } from "./session";
import type { ContentMessage, PageMessage } from "../core/types";

/** PageMessage 가드 (content 폴백 메시지와 겹치는 get-state/session-end는 page 우선 판정 후 발신자로 재판단) */
export function asPageMessage(raw: unknown): PageMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  if (
    type !== "get-state" &&
    type !== "session-end" &&
    type !== "pause-10min" &&
    type !== "settings-update" &&
    type !== "reset-stats" &&
    type !== "export-csv" &&
    type !== "llm-ping" &&
    type !== "open-options" &&
    type !== "reshow-onboarding"
  ) {
    return null;
  }
  return raw as PageMessage;
}

/** 발신자 URL — chrome-extension:// origin이면 확장 페이지(확장 컨텍스트)다 */
export function isExtensionPageUrl(senderUrl: string | undefined): boolean {
  return typeof senderUrl === "string" && senderUrl.startsWith("chrome-extension://");
}

/**
 * 라우팅 판정: "page" | "content" | null(무시).
 * 겹치는 타입은 확장 페이지면 page, 아니면 content로 판정한다.
 */
export function routeRuntimeMessage(
  raw: unknown,
  senderUrl: string | undefined,
): "page" | "content" | null {
  const pageCandidate = asPageMessage(raw);
  const contentCandidate = asContentMessage(raw) as ContentMessage | null;
  const ambiguous = pageCandidate !== null && contentCandidate !== null;
  if (pageCandidate !== null && (!ambiguous || isExtensionPageUrl(senderUrl))) return "page";
  if (contentCandidate !== null) return "content";
  return null;
}
