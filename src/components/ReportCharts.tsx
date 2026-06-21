import type { ReportStats } from "@/stores/reportStore";
import { PRIORITY_LABEL } from "@/lib/utils";
import { cn } from "@/lib/utils";

interface ReportChartsProps {
  stats: ReportStats;
}

/** 报告图表：完成率环形图、优先级柱状图、每日趋势图 */
export function ReportCharts({ stats }: ReportChartsProps) {
  const rate = Math.round(stats.completionRate);
  const donutStyle = {
    background: `conic-gradient(var(--accent) 0% ${rate}%, var(--bg3) ${rate}% 100%)`,
  };

  const priorityOrder = ["high", "medium", "low"] as const;
  const priorityColor: Record<string, string> = {
    high: "bg-danger",
    medium: "bg-warn",
    low: "bg-success",
  };

  const maxCompleted = Math.max(
    1,
    ...stats.dailyTrend.map((d) => d.completed),
  );

  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        {/* 完成率环形图 */}
        <div className="flex w-[40%] flex-col rounded-xl border border-rule bg-bg p-3">
          <h5 className="mb-3 text-xs font-semibold text-muted">完成率</h5>
          <div className="flex flex-1 items-center justify-center">
            <div
              className="relative h-20 w-20 rounded-full"
              style={donutStyle}
            >
              <div className="absolute inset-3 flex items-center justify-center rounded-full bg-bg text-sm font-bold text-accent">
                {rate}%
              </div>
            </div>
          </div>
        </div>

        {/* 优先级分布柱状图 */}
        <div className="flex w-[60%] flex-col rounded-xl border border-rule bg-bg p-3">
          <h5 className="mb-3 text-xs font-semibold text-muted">优先级分布</h5>
          <div className="flex flex-1 items-end gap-3 px-1">
            {priorityOrder.map((p) => {
              const item = stats.byPriority[p];
              const max = Math.max(1, item.total);
              return (
                <div key={p} className="flex flex-1 flex-col items-center gap-1">
                  <div className="flex w-full items-end justify-center gap-1 h-20">
                    <div
                      className={cn(
                        "w-4 rounded-t-sm transition-all",
                        priorityColor[p],
                      )}
                      style={{
                        height: `${Math.max(4, (item.total / max) * 100)}%`,
                        opacity: 0.85,
                      }}
                    />
                    <div
                      className="w-4 rounded-t-sm bg-accent"
                      style={{
                        height: `${Math.max(4, (item.completed / max) * 100)}%`,
                        opacity: 0.5,
                      }}
                    />
                  </div>
                  <span className="text-[10px] text-muted">
                    {PRIORITY_LABEL[p]} {item.total}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 每日完成趋势 */}
      <div className="rounded-xl border border-rule bg-bg p-3">
        <h5 className="mb-3 text-xs font-semibold text-muted">每日完成趋势</h5>
        <div className="overflow-x-auto pb-1">
          <div className="flex items-end gap-2 h-24 px-1 min-w-full">
            {stats.dailyTrend.map((d) => (
              <div
                key={d.date}
                className="flex flex-1 flex-col items-center gap-1 min-w-[24px]"
              >
                <div
                  className="w-full rounded-t-sm bg-accent transition-all"
                  style={{
                    height: `${Math.max(4, (d.completed / maxCompleted) * 100)}%`,
                  }}
                />
                <span className="text-[10px] text-muted whitespace-nowrap">
                  {d.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
