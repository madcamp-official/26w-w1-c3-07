import { describe, expect, it } from "vitest";
import { findYouTubeSearchInput, focusYouTubeSearch } from "./searchInput";

/** 가짜 문서 — 셀렉터 → 요소 매핑과 가시성(width)·포커스 상태만 흉내 낸다 (vitest environment=node) */
function makeDoc(mapping: Record<string, Element[]>, button: Element | null = null) {
  const holder = { active: null as Element | null };
  const doc = {
    get activeElement() {
      return holder.active;
    },
    querySelectorAll: (selector: string) => mapping[selector] ?? [],
    querySelector: (selector: string) => (selector.includes("search-icon") ? button : null),
  };
  const input = (width: number): HTMLInputElement => {
    const el = {
      getBoundingClientRect: () => ({ width, height: 20, top: 0, left: 0, right: width, bottom: 20 }),
      focus: () => {
        holder.active = el as unknown as Element;
      },
    };
    return el as unknown as HTMLInputElement;
  };
  return { doc: doc as unknown as Document, input, holder };
}

describe("유튜브 검색창 input 다중 폴백 (v0.1.5 E2E V8 — 신형 yt-searchbox 마크업)", () => {
  it("레거시 ytd-searchbox가 없으면 신형 yt-searchbox input을 찾는다", () => {
    const mapping: Record<string, Element[]> = {};
    const { doc, input } = makeDoc(mapping);
    const modern = input(400);
    mapping["yt-searchbox input[name='search_query']"] = [];
    mapping["yt-searchbox input[type='text']"] = [];
    mapping["yt-searchbox input"] = [modern];
    expect(findYouTubeSearchInput(doc)).toBe(modern);
  });

  it("숨은(폭 0) 후보는 건너뛰고 보이는 다음 세대 셀렉터로 폴백한다", () => {
    const mapping: Record<string, Element[]> = {};
    const { doc, input } = makeDoc(mapping);
    const hidden = input(0);
    const visible = input(200);
    mapping["ytd-searchbox input[name='search_query']"] = [hidden];
    mapping["input#search"] = [visible];
    expect(findYouTubeSearchInput(doc)).toBe(visible);
  });

  it("focusYouTubeSearch — input 포커스 성공 true / 후보 없으면 검색 버튼 클릭 폴백 / 둘 다 없으면 false", () => {
    const mapping: Record<string, Element[]> = {};
    const { doc, input, holder } = makeDoc(mapping);
    const field = input(300);
    mapping["ytd-searchbox input[name='search_query']"] = [field];
    expect(focusYouTubeSearch(doc)).toBe(true);
    expect(holder.active).toBe(field);

    let clicked = 0;
    const button = {
      getBoundingClientRect: () => ({ width: 40, height: 40, top: 0, left: 0, right: 40, bottom: 40 }),
      click: () => {
        clicked += 1;
      },
    } as unknown as HTMLElement;
    const empty = makeDoc({}, button);
    expect(focusYouTubeSearch(empty.doc)).toBe(true);
    expect(clicked).toBe(1);

    expect(focusYouTubeSearch(makeDoc({}).doc)).toBe(false);
  });
});
