/**
 * 콘텐츠 오버레이 마운트 — Shadow DOM 안에서 S1~S3, S5-A 오버레이를 띄운다.
 *
 * 통합 가이드 (content/index.ts에서):
 *   const host = document.createElement("div");
 *   host.id = "ttokbaro-host";
 *   document.body.appendChild(host);            // host 조상에 transform/filter 있으면 fixed가 깨짐 — body 직계 권장
 *   const shadow = host.attachShadow({ mode: "open" });
 *   const store = createTtokbaroStore(dataSource); // mock 또는 chrome 실구현
 *   const mounted = mountOverlays(shadow, store);
 *
 * 플레이어 겹침 자동 축소를 켜려면 유튜브 플레이어 rect를 스토어에 흘려준다:
 *   store.getState().setPlayerRect(player.getBoundingClientRect());
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import overlayCss from "../../ui/styles.css?inline";
import { OverlayRoot } from "../../ui/injection/OverlayRoot";
import type { TtokbaroStore } from "../../ui/store";

export interface MountedOverlays {
  /** 언마운트 + 주입한 스타일/컨테이너 제거 (SPA 네비게이션·HMR용) */
  unmount(): void;
}

/**
 * 주어진 ShadowRoot에 오버레이를 마운트한다.
 * - 스타일 격리: 컴파일된 CSS를 shadow root <style>로 주입 (다크 유튜브와 스타일 분리)
 * - 컨테이너: position:fixed inset:0, pointer-events:none — 카드만 클릭을 받는다
 * - z-index 규칙은 OverlayRoot.tsx의 OVERLAY_Z(온보딩 > L3 > L2 > 위젯 > 배너 > 토스트)
 */
/**
 * Tailwind v4의 shadow/ring 유틸은 @property 등록(초기값)에 의존하는데,
 * Shadow DOM <style> 안의 @property는 Chrome이 무시한다(v0.1.3 QA — box-shadow 전멸).
 * @property 블록만 light DOM(document.head)에 주입해 등록시키면 섀도우 트리에도 적용된다.
 */
function injectTailwindPropertyRegistrations(css: string): void {
  const blocks = css.match(/@property[^{]+\{[^}]*\}/g) ?? [];
  if (blocks.length === 0) return;
  const id = "ttokbaro-tailwind-properties";
  if (document.getElementById(id) !== null) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = blocks.join("\n");
  document.head.appendChild(style);
}

export function mountOverlays(shadowRoot: ShadowRoot, store: TtokbaroStore): MountedOverlays {
  injectTailwindPropertyRegistrations(overlayCss);
  const style = document.createElement("style");
  style.textContent = overlayCss;
  shadowRoot.appendChild(style);

  const container = document.createElement("div");
  container.dataset.ttokbaroOverlays = "";
  container.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  shadowRoot.appendChild(container);

  const root: Root = createRoot(container);
  root.render(/* @__PURE__ */ createElement(OverlayRoot, { store }));

  return {
    unmount() {
      root.unmount();
      container.remove();
      style.remove();
    },
  };
}
