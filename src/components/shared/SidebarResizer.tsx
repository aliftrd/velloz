import { useEffect, useRef } from "react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

interface SidebarResizerProps {
  ariaLabel?: string;
}

export function SidebarResizer({ ariaLabel = "Resize sidebar" }: SidebarResizerProps) {
  const setSidebarWidth = useWorkbenchStore((s) => s.setSidebarWidth);
  const draggingRef = useRef(false);
  const originXRef = useRef(0);
  const startWidthRef = useRef(270);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = e.clientX - originXRef.current;
      setSidebarWidth(startWidthRef.current + delta);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [setSidebarWidth]);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      title="Drag to resize sidebar"
      onMouseDown={(e) => {
        draggingRef.current = true;
        originXRef.current = e.clientX;
        startWidthRef.current = useWorkbenchStore.getState().sidebarWidth;
        e.preventDefault();
      }}
      className="group relative hidden w-1 shrink-0 cursor-col-resize select-none items-center justify-center before:absolute before:-inset-x-1 before:inset-y-0 lg:flex"
    >
      <div className="h-10 w-0.5 rounded-full bg-transparent transition-colors duration-150 group-hover:bg-[var(--vz-primary-brand)]" />
    </div>
  );
}
