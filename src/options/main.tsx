import { createRoot } from "react-dom/client";
import "../ui/styles.css";

function OptionsStub() {
  return (
    <div className="mx-auto max-w-[960px] p-6 font-sans text-sm text-ink">
      <p className="font-bold">똑바로 · 설정/리포트</p>
      <p className="mt-1 text-gray-500">옵션 페이지는 통합 단계에서 연결됩니다.</p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<OptionsStub />);
