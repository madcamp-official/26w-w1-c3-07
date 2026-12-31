import { createRoot } from "react-dom/client";
import "../ui/styles.css";
import { createMockDataSource } from "../ui/mockDataSource";
import { createRealDataSource } from "../ui/realDataSource";
import { createTtokbaroStore, type TtokbaroDataSource } from "../ui/store";
import { PopupDashboard } from "../ui/pages/PopupDashboard";

/**
 * 프로덕션: chrome.runtime/chrome.storage 실데이터(realDataSource).
 * 개발(dev server): 타이머로 흐르는 mock 스토어 — 콘솔 데모 훅 window.__ttokbaroDemo.
 * import.meta.env.DEV는 빌드 시 치환되므로 mock은 프로덕션 번들에서 잘려나간다.
 */
let dataSource: TtokbaroDataSource;
if (import.meta.env.DEV) {
  const mock = createMockDataSource();
  window.__ttokbaroDemo = mock.demo; // 데모 콘솔 (DEV 전용)
  dataSource = mock;
} else {
  dataSource = createRealDataSource();
}

createRoot(document.getElementById("root")!).render(
  <PopupDashboard store={createTtokbaroStore(dataSource)} />,
);
