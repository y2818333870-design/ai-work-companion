import { cn } from "@/lib/utils";

interface ProgressBarProps {
  current: number;
  total: number;
  className?: string;
}

/** 进度条 */
export function ProgressBar({ current, total, className }: ProgressBarProps) {
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">今日完成进度</span>
        <span className="font-medium text-ink">
          {current} / {total}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-bg3">
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent to-teal-300 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
