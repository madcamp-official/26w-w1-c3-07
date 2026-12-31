import { createRoot } from "react-dom/client";
import "../ui/styles.css";

function PopupStub() {
  return (
    <div className="w-[360px] p-4 font-sans text-sm text-ink">
      <p className="font-bold">똑바로</p>
      <p className="mt-1 text-gray-500">대시보드는 통합 단계에서 연결됩니다.</p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<PopupStub />);
