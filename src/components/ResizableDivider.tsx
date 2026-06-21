import { useCallback, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface ResizableDividerProps {
  /** 拖拽时回调，传入像素偏移量（正数=向下，负数=向上） */
  onResize: (deltaPx: number) => void;
  /** 拖拽开始回调 */
  onResizeStart?: () => void;
  /** 拖拽结束回调 */
  onResizeEnd?: () => void;
  className?: string;
}

/**
 * 可拖拽水平分割线
 * 实时跟随鼠标，无动画延迟（依据方案B 第7章 动画约束）
 */
export function ResizableDivider({
  onResize,
  onResizeStart,
  onResizeEnd,
  className,
}: ResizableDividerProps) {
  const draggingRef = useRef(false);
  const lastYRef = useRef(0);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = e.clientY - lastYRef.current;
      lastYRef.current = e.clientY;
      onResize(delta);
    },
    [onResize],
  );

  const handleMouseUp = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    onResizeEnd?.();
  }, [onResizeEnd]);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    lastYRef.current = e.clientY;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    onResizeStart?.();
  };

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="拖拽调整区域大小"
      onMouseDown={handleMouseDown}
      className={cn(
        "group relative h-1.5 shrink-0 cursor-row-resize bg-rule/60",
        "transition-colors hover:bg-accent",
        className,
      )}
    >
      {/* 加大的可点击区域 */}
      <div className="absolute inset-x-0 -top-1 -bottom-1" />
      {/* 中间拖拽指示条 */}
      <div
        className={cn(
          "absolute left-1/2 top-1/2 h-0.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full",
          "bg-rule transition-colors group-hover:bg-accent",
        )}
      />
    </div>
  );
}
