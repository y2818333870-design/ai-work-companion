import type { ReportStats } from "@/stores/reportStore";
import { cn } from "@/lib/utils";

interface StatCardsProps {
  stats: ReportStats;
  onRateClick?: () => void;
  onOverdueClick?: () => void;
}

/** 统计卡片：总任务 / 已完成 / 完成率 / 逾期数 */
export function StatCards({ stats, onRateClick, onOverdueClick }: StatCardsProps) {
  const rate = Math.round(stats.completionRate);
  const items = [
    { label: "总任务", value: stats.total, color: "text-ink" },
    { label: "已完成", value: stats.completed, color: "text-accent" },
    { label: "完成率", value: `${rate}%`, color: "text-accent", onClick: onRateClick },
    { label: "逾期", value: stats.overdue, color: "text-danger", onClick: onOverdueClick },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          disabled={!item.onClick}
          onClick={item.onClick}
          className={cn(
            "rounded-xl border border-rule bg-bg p-3 text-center text-left transition-colors",
            item.onClick && "hover:border-accent hover:bg-accent-dim cursor-pointer",
            !item.onClick && "cursor-default",
          )}
        >
          <div className={`text-2xl font-bold ${item.color}`}>{item.value}</div>
          <div className="mt-0.5 text-[11px] font-medium text-muted">
            {item.label}
          </div>
        </button>
      ))}
    </div>
  );
}
