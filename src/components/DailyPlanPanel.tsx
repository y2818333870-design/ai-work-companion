import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { Sparkles, Lightbulb, Loader2 } from "lucide-react";
import { useReportStore } from "@/stores/reportStore";
import { useTaskStore } from "@/stores/taskStore";
import { ProgressBar } from "./ProgressBar";
import { AIPlanDialog } from "./AIPlanDialog";
import { cn, PRIORITY_LABEL } from "@/lib/utils";
import type { Task } from "@/types";

/** 每日规划面板 */
export function DailyPlanPanel() {
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const tasks = useTaskStore((s) => s.tasks);
  const completedTasks = useTaskStore((s) => s.completedTasks);
  const completeTask = useTaskStore((s) => s.completeTask);
  const { planLoading } = useReportStore();

  const todayStr = dayjs().format("YYYY-MM-DD");

  // 今日规划任务：来源为 ai_plan 且规划日期为今天，或今日创建且 source 为 ai_plan
  const planTasks = useMemo(() => {
    const all = [...tasks, ...completedTasks];
    return all.filter(
      (t) =>
        t.source === "ai_plan" &&
        (t.plannedDate === todayStr || t.date === todayStr),
    );
  }, [tasks, completedTasks, todayStr]);

  const doneCount = planTasks.filter((t) => t.status === "completed").length;

  const aiTip =
    planTasks.length > 0
      ? `今天共有 ${planTasks.length} 个规划任务，已完成 ${doneCount} 个。${
          doneCount === planTasks.length
            ? "太棒了，今日目标全部达成！"
            : "继续加油，优先处理高优先级任务。"
        }`
      : "还没有今日规划任务，点击下方的 AI 规划按钮，让 AI 帮你拆解今日目标。";

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 头部 */}
      <div className="flex items-center justify-between border-b border-rule px-4 py-3">
        <div>
          <h3 className="text-base font-bold text-ink">今日规划</h3>
          <p className="text-xs text-muted">
            {dayjs().format("YYYY年M月D日 dddd")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPlanDialogOpen(true)}
          disabled={planLoading}
          className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent/90 disabled:opacity-60"
        >
          {planLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          AI 规划
        </button>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto p-4">
        {/* AI 建议 */}
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-accent/20 bg-accent-dim p-3">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="text-sm leading-relaxed text-ink">{aiTip}</p>
        </div>

        {/* 进度条 */}
        {planTasks.length > 0 && (
          <ProgressBar
            current={doneCount}
            total={planTasks.length}
            className="mb-4"
          />
        )}

        {/* 任务列表 */}
        {planTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-dim">
              <Sparkles className="h-7 w-7 text-accent" />
            </div>
            <div>
              <p className="text-sm font-medium text-ink">开始规划今日目标</p>
              <p className="mt-1 text-xs text-muted">
                点击右上角「AI 规划」生成今日任务
              </p>
            </div>
          </div>
        ) : (
          <ul className="space-y-2 animate-fade-in">
            {planTasks.map((task) => (
              <PlanTaskItem
                key={task.id}
                task={task}
                onToggle={() => completeTask(task.id)}
              />
            ))}
          </ul>
        )}
      </div>

      <AIPlanDialog open={planDialogOpen} onOpenChange={setPlanDialogOpen} />
    </div>
  );
}

interface PlanTaskItemProps {
  task: Task;
  onToggle: () => void;
}

/** 规划任务项 */
function PlanTaskItem({ task, onToggle }: PlanTaskItemProps) {
  const isCompleted = task.status === "completed";
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl border border-rule bg-card p-3 transition-colors",
        isCompleted && "bg-bg2",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={isCompleted}
        disabled={isCompleted}
        onClick={onToggle}
        className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors",
          isCompleted
            ? "border-accent bg-accent text-white"
            : "border-rule hover:border-accent",
        )}
      >
        {isCompleted && (
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
            <path
              d="M2.5 6L5 8.5L9.5 3.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "truncate text-sm font-medium",
            isCompleted ? "text-muted line-through" : "text-ink",
          )}
        >
          {task.title}
        </p>
        {task.estimatedMinutes > 0 && (
          <p className="text-[10px] text-muted">
            预估 {task.estimatedMinutes} 分钟
          </p>
        )}
      </div>

      <span
        className={cn(
          "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
          task.priority === "high" && "bg-danger-dim text-danger",
          task.priority === "medium" && "bg-warn-dim text-warn",
          task.priority === "low" && "bg-success-dim text-success",
        )}
      >
        {PRIORITY_LABEL[task.priority]}
      </span>
    </li>
  );
}
