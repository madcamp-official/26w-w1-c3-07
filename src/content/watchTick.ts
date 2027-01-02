/**
 * 똑바로 — watch-tick 대상 영상 id 결정 (v0.1.5, feedback-4 후속)
 *
 * 시청 시간 집계를 DOM 신호 수집 성공(currentVideoId)과 분리한다(A6): 재생 중인 영상의
 * id는 URL에서 직접 파싱하고, 파싱 실패 시에만 기존 수집값으로 폴백한다. 쇼츠처럼 제목·채널
 * 수집이 늦어 1초 루프가 currentVideoId를 기다리는 사이 시청 시간이 누락되던 문제(카드
 * 타이머가 영상 시작 후 몇 초 뒤에야 켜지는 현상)를 끊는다 — band는 판정
 * (drift-assessment-result) 도착 전까지 null이고 background의 pending/settle 로직이
 * 확정 band로 소급 귀속한다.
 */

/** watch·shorts URL에서 영상 id를 뽑는다 — 그 외 경로(홈·검색결과 등)는 null (content/index.ts에서 이동) */
export function parseVideoId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.pathname === "/watch") return u.searchParams.get("v");
    const shorts = u.pathname.match(/^\/shorts\/([\w-]+)/);
    return shorts?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * 이번 초의 watch-tick이 집계할 영상 id.
 * URL 파싱이 우선 — SPA 전환 직후 신호 수집이 아직 못 따라와도 URL 기준 영상부터 집계한다.
 * URL에 영상이 없으면(홈·검색결과 등) 기존 수집값으로 폴백하고, 둘 다 없으면 null(집계 없음).
 */
export function resolveWatchTickVideoId(href: string, currentVideoId: string | null): string | null {
  return parseVideoId(href) ?? currentVideoId;
}
