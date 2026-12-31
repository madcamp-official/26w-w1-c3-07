/**
 * F-2 오버레이 에러 바운더리 — 오버레이 하나의 렌더 크래시가 React 루트 전체
 * 언마운트(위젯·경고 UI 통째로 소실)로 번지지 않게 한다.
 * 크래시 시 해당 오버레이만 숨기고 콘솔에 경고를 남긴다(위젯 등 나머지는 유지).
 */
import { Component, type ReactNode } from "react";

interface OverlayErrorBoundaryProps {
  /** 콘솔 로그 식별용 오버레이 이름 (예: "목적 위젯") */
  label: string;
  children: ReactNode;
}

interface OverlayErrorBoundaryState {
  crashed: boolean;
}

export class OverlayErrorBoundary extends Component<
  OverlayErrorBoundaryProps,
  OverlayErrorBoundaryState
> {
  override state: OverlayErrorBoundaryState = { crashed: false };

  static getDerivedStateFromError(): OverlayErrorBoundaryState {
    return { crashed: true };
  }

  override componentDidCatch(error: unknown, info: { componentStack?: string | null }): void {
    console.error(
      `[똑바로] ${this.props.label} 오버레이 렌더 오류 — 해당 오버레이만 숨깁니다`,
      error,
      info.componentStack,
    );
  }

  override render(): ReactNode {
    return this.state.crashed ? null : this.props.children;
  }
}
