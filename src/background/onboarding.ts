/**
 * 설정 [온보딩 다시 보기] — 온보딩을 다시 띄울 유튜브 탭 고르기 (v0.1.5, feedback-4).
 *
 * chrome.tabs.query({ url })는 youtube.com 호스트 권한이 런타임에 철회돼 있으면(사이트 접근 '클릭 시')
 * 빈 결과를 돌려줘 유튜브 탭이 있어도 매번 새 홈 탭을 열었다(E2E 검증 V7 신규 버그 ②).
 * 콘텐츠 포트의 sender.tab은 권한과 무관하게 id·windowId를 주므로, 살아 있는 콘텐츠 연결 중
 * 가장 최근에 연결된 탭을 대상으로 삼는다. 없으면 null → 호출자가 홈 탭을 연다.
 */
export interface SenderTabRef {
  id?: number;
  windowId?: number;
}

export function pickOnboardingTargetTab(
  senderTabs: ReadonlyArray<SenderTabRef | undefined>,
): { id: number; windowId: number } | null {
  for (let index = senderTabs.length - 1; index >= 0; index -= 1) {
    const tab = senderTabs[index];
    if (tab !== undefined && typeof tab.id === "number" && typeof tab.windowId === "number") {
      return { id: tab.id, windowId: tab.windowId };
    }
  }
  return null;
}
