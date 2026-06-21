import { Check, Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAiFileAgentStore, type AiFileStage } from "@/stores/aiFileAgentStore";

const STAGES: AiFileStage[] = [
  "parsing",
  "reading",
  "planning",
  "executing",
  "verifying",
];

const STAGE_LABEL: Record<AiFileStage, string> = {
  idle: "等待中",
  parsing: "解析用户指令",
  reading: "读取文件内容",
  planning: "生成操作计划",
  executing: "执行文件修改",
  verifying: "验证修改结果",
  done: "完成",
  error: "执行出错",
};

/** AI 文件任务执行进度条 */
export function AIFileProgress() {
  const { processing, progress } = useAiFileAgentStore();

  if (!processing && progress.stage === "idle") return null;

  const currentIndex = STAGES.indexOf(progress.stage);
  const isError = progress.stage === "error";
  const isDone = progress.stage === "done";

  return (
    <div className="shrink-0 border-t border-rule bg-card px-4 py-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold">
        {isError ? (
          <AlertCircle className="h-3.5 w-3.5 text-danger" />
        ) : isDone ? (
          <Check className="h-3.5 w-3.5 text-success" />
        ) : (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
        )}
        <span className={cn(isError && "text-danger", isDone && "text-success")}>
          {STAGE_LABEL[progress.stage]}
        </span>
        <span className="ml-auto truncate text-[11px] text-muted">
          {progress.message}
        </span>
      </div>

      <div className="flex gap-1">
        {STAGES.map((stage, idx) => {
          const done = currentIndex > idx || isDone;
          const active = currentIndex === idx && !isDone && !isError;
          return (
            <div
              key={stage}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors",
                done && "bg-success",
                active && "bg-accent",
                !done && !active && "bg-bg3",
              )}
            />
          );
        })}
      </div>
    </div>
  );
}
