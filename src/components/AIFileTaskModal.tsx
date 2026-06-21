import { useState } from "react";
import { X, Loader2, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAiFileAgentStore } from "@/stores/aiFileAgentStore";

interface AIFileTaskModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskId?: string;
  taskTitle?: string;
  filePaths?: string[];
}

/** 让 AI 处理任务：自然语言指令输入弹窗 */
export function AIFileTaskModal({
  open,
  onOpenChange,
  taskId,
  taskTitle,
  filePaths,
}: AIFileTaskModalProps) {
  const [instruction, setInstruction] = useState("");
  const { folderPath, processing, executeTask, resetProgress } =
    useAiFileAgentStore();

  const handleClose = () => {
    if (processing) return;
    setInstruction("");
    resetProgress();
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim() || processing) return;
    await executeTask({
      taskId,
      instruction: instruction.trim(),
      folderPath: folderPath ?? undefined,
      filePaths,
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        className="gap-0 border-rule bg-card p-0 shadow-2xl"
        style={{ width: 460, maxWidth: "90vw", borderRadius: 16 }}
        hideClose
      >
        <DialogHeader className="px-5 pt-5 pb-3">
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-1.5 text-base font-semibold">
              <Sparkles className="h-4 w-4 text-accent" />
              让 AI 处理这个任务
            </DialogTitle>
            <button
              type="button"
              onClick={handleClose}
              disabled={processing}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-bg2 hover:text-ink disabled:opacity-50"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {taskTitle && (
            <p className="mt-1 truncate text-xs text-muted">
              任务：{taskTitle}
            </p>
          )}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="px-5 pb-5">
          <Textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="例如：帮我把客户名单补充到 report.xlsx 的第一页"
            autoFocus
            rows={4}
            className="resize-none border-rule bg-bg text-sm placeholder:text-muted"
            style={{ borderRadius: 10 }}
          />

          <p className="mt-2 text-[11px] text-muted">
            AI 会读取绑定的文件或文件夹，生成操作指令并在本地执行。
          </p>

          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={processing}
              onClick={handleClose}
              className="flex-1 h-10 border-rule bg-bg2 text-sm font-semibold"
              style={{ borderRadius: 10 }}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={!instruction.trim() || processing}
              className="flex-1 h-10 gap-1 bg-accent text-sm font-semibold hover:bg-accent/90"
              style={{ borderRadius: 10 }}
            >
              {processing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              开始执行
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
