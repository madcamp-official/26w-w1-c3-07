/**
 * 유튜브 검색창 input 찾기 — 마크업 세대별 다중 폴백 (헌장 P4).
 * 홈은 신형 <yt-searchbox>, watch·results는 ytd-searchbox/#search-form을 쓰는 등 세대가 섞여 있어
 * 단일 셀렉터는 깨진다(v0.1.5 E2E 검증 V8 — [검색으로 정하기] 클릭 후 activeElement가 BODY로 남음).
 * '보이는' 첫 번째 후보를 돌려준다. 모두 실패하면 null — 호출자는 조용히 포기한다(fail-open).
 */
export const SEARCH_INPUT_SELECTORS = [
  "ytd-searchbox input[name='search_query']",
  "form#search-form input[name='search_query']",
  "#search-form input[name='search_query']",
  "yt-searchbox input[name='search_query']",
  "yt-searchbox input[type='text']",
  "yt-searchbox input",
  "#search-input",
  "input#search",
] as const;

/** 검색 버튼 폴백 — input 직접 포커스가 막히면 버튼 클릭으로 검색창을 연다 */
const SEARCH_BUTTON_SELECTORS = [
  "#search-icon-legacy",
  "ytd-searchbox #search-button button",
  "yt-searchbox button[aria-label*='검색']",
] as const;

export function findYouTubeSearchInput(doc: Document): HTMLInputElement | null {
  for (const selector of SEARCH_INPUT_SELECTORS) {
    for (const el of doc.querySelectorAll<HTMLInputElement>(selector)) {
      if (el.getBoundingClientRect().width > 0) return el;
    }
  }
  return null;
}

/** 검색창으로 포커스 — 성공 여부를 돌려준다 (실패해도 호출 흐름은 그대로 둔다) */
export function focusYouTubeSearch(doc: Document): boolean {
  const input = findYouTubeSearchInput(doc);
  if (input !== null) {
    input.focus();
    if (doc.activeElement === input) return true;
  }
  for (const selector of SEARCH_BUTTON_SELECTORS) {
    const button = doc.querySelector<HTMLElement>(selector);
    if (button !== null && button.getBoundingClientRect().width > 0) {
      button.click();
      return true;
    }
  }
  return false;
}
