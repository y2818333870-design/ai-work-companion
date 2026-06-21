import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { Loader2, X } from "lucide-react";
import { useReportStore } from "@/stores/reportStore";
import { useTaskStore } from "@/stores/taskStore";
import { StatCards } from "./StatCards";
import { ReportCharts } from "./ReportCharts";
import { AICommentCard } from "./AICommentCard";
import { cn } from "@/lib/utils";

/** 报告视图：周报 / 月报 */
export function ReportView() {
  const {
    reportRange,
    reportStats,
    reportLoading,
    aiComment,
    commentLoading,
    setReportRange,
    fetchReport,
  } = useReportStore();
  const tasks = useTaskStore((s) => s.tasks);
  const completedTasks = useTaskStore((s) => s.completedTasks);
  const [showOverdue, setShowOverdue] = useState(false);

  const todayStr = dayjs().format("YYYY-MM-DD");
  const overdueTasks = useMemo(() => {
    return [...tasks, ...completedTasks].filter(
      (t) =>
        t.status !== "completed" &&
        t.dueDate &&
        t.dueDate.split("T")[0] < todayStr,
    );
  }, [tasks, completedTasks, todayStr]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const end = dayjs();
  const start =
    reportRange === "week"
      ? end.startOf("week").add(1, "day")
      : end.startOf("month");
  const rangeText = `${start.format("M月D日")} - ${end.format("M月D日")}`;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 范围切换 */}
      <div className="flex items-center justify-between border-b border-rule px-4 py-3">
        <h3 className="text-base font-bold text-ink">
          {reportRange === "week" ? "本周概览" : "本月概览"}
          <span className="ml-2 text-xs font-normal text-muted">
            {rangeText}
          </span>
        </h3>
        <div className="flex rounded-lg border border-rule bg-bg p-0.5">
          {(["week", "month"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReportRange(r)}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                reportRange === r
                  ? "bg-accent text-white"
                  : "text-muted hover:text-ink",
              )}
            >
              {r === "week" ? "周报" : "月报"}
            </button>
          ))}
        </div>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto p-4">
        {reportLoading && !reportStats ? (
          <div className="flex h-40 items-center justify-center gap-2 text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-sm">加载报告中...</span>
          </div>
        ) : reportStats ? (
          <div className="space-y-3 animate-fade-in">
            <StatCards
              stats={reportStats}
              onRateClick={() =>
                setReportRange(reportRange === "week" ? "month" : "week")
              }
              onOverdueClick={() => setShowOverdue((v) => !v)}
            />
            {showOverdue && (
              <div className="rounded-xl border border-rule bg-bg p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h5 className="text-xs font-semibold text-muted">
                    逾期任务列表
                    <span className="ml-1.5 rounded-full bg-danger/10 px-1.5 py-0.5 text-[10px] text-danger">
                      {overdueTasks.length}
                    </span>
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowOverdue(false)}
                    className="flex h-5 w-5 items-center justify-center rounded text-muted hover:bg-bg2 hover:text-ink"
                    aria-label="关闭"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                {overdueTasks.length === 0 ? (
                  <p className="text-xs text-muted">暂无逾期任务</p>
                ) : (
                  <ul className="space-y-1.5">
                    {overdueTasks.map((t) => (
                      <li
                        key={t.id}
                        className="flex items-center justify-between rounded-lg bg-bg2 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate text-ink">{t.title}</span>
                        <span className="shrink-0 text-[10px] text-danger">
                          截止 {t.dueDate?.split("T")[0] ?? "未设"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <ReportCharts stats={reportStats} />
            <AICommentCard comment={aiComment} loading={commentLoading} />
          </div>
        ) : (
          <div className="flex h-40 items-center justify-center text-sm text-muted">
            暂无报告数据
          </div>
        )}
      </div>
    </div>
  );
}
