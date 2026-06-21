import { useState } from "react";
import { X, Sparkles, Loader2, Check } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useReportStore } from "@/stores/reportStore";
import { useTaskStore } from "@/stores/taskStore";
import { cn, PRIORITY_LABEL } from "@/lib/utils";

interface AIPlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** AI 规划输入弹窗 */
export function AIPlanDialog({ open, onOpenChange }: AIPlanDialogProps) {
  const [goal, setGoal] = useState("");
  const [added, setAdded] = useState(false);
  const { planTasks, planLoading, generatePlan } = useReportStore();
  const { createTask } = useTaskStore();

  const handleClose = () => {
    if (planLoading) return;
    setGoal("");
    setAdded(false);
    onOpenChange(false);
  };

  const handleGenerate = async () => {
    if (!goal.trim() || planLoading) return;
    setAdded(false);
    await generatePlan(goal.trim());
  };

  const handleAdd = async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    for (const t of planTasks) {
      await createTask({
        title: t.title,
        priority: t.priority,
        source: "ai_plan",
        estimatedMinutes: t.estimatedMinutes,
        plannedDate: todayStr,
        date: todayStr,
      });
    }
    setAdded(true);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        className="gap-0 border-rule bg-card p-0"
        style={{ width: 460, maxWidth: "90vw", borderRadius: 16 }}
        hideClose
      >
        <DialogHeader className="px-5 pt-5 pb-3">
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-1.5 text-base font-semibold">
              <Sparkles className="h-4 w-4 text-accent" />
              AI 生成今日规划
            </DialogTitle>
            <button
              type="button"
              onClick={handleClose}
              disabled={planLoading}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg2 hover:text-ink disabled:opacity-50"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </DialogHeader>

        <div className="px-5 pb-5">
          <Textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="例如：今天完成项目前端文档和三个客户跟进"
            autoFocus
            rows={3}
            className="resize-none border-rule bg-bg text-sm placeholder:text-muted"
            style={{ borderRadius: 10 }}
          />

          <Button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!goal.trim() || planLoading}
            className="mt-3 h-10 w-full gap-1 bg-accent text-sm font-semibold hover:bg-accent/90"
            style={{ borderRadius: 10 }}
          >
            {planLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            生成规划
          </Button>

          {planTasks.length > 0 && (
            <div className="mt-4 space-y-2">
              <p className="text-xs text-muted">AI 建议的今日任务：</p>
              {planTasks.map((t, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-lg border border-rule bg-bg px-3 py-2"
                >
                  <span className="flex-1 text-sm text-ink">{t.title}</span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                      t.priority === "high" && "bg-danger-dim text-danger",
                      t.priority === "medium" && "bg-warn-dim text-warn",
                      t.priority === "low" && "bg-success-dim text-success",
                    )}
                  >
                    {PRIORITY_LABEL[t.priority]}
                  </span>
                  <span className="text-[10px] text-muted">
                    {t.estimatedMinutes}分钟
                  </span>
                </div>
              ))}
              <Button
                type="button"
                onClick={() => void handleAdd()}
                disabled={added}
                className="h-10 w-full gap-1 bg-accent text-sm font-semibold hover:bg-accent/90"
                style={{ borderRadius: 10 }}
              >
                {added ? (
                  <>
                    <Check className="h-4 w-4" /> 已添加
                  </>
                ) : (
                  "添加到今日任务"
                )}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
