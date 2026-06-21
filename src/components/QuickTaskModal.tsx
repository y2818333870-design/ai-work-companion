import { useState } from "react";
import { X, ChevronDown, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import type { Priority, CreateTaskInput } from "@/types";
import { cn } from "@/lib/utils";

interface QuickTaskModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: CreateTaskInput) => void;
}

const PRIORITIES: { value: Priority; label: string; color: string }[] = [
  { value: "high", label: "高", color: "text-danger border-danger bg-danger/10" },
  { value: "medium", label: "中", color: "text-warning border-warning bg-warning/10" },
  { value: "low", label: "低", color: "text-success border-success bg-success/10" },
];

/** 极简新建任务弹窗：标题 + 优先级，更多选项可折叠 */
export function QuickTaskModal({ open, onOpenChange, onSubmit }: QuickTaskModalProps) {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [showMore, setShowMore] = useState(false);
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      // 关闭时重置
      setTitle("");
      setPriority("medium");
      setShowMore(false);
      setDescription("");
      setDueDate("");
    }
    onOpenChange(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSubmit({
      title: title.trim(),
      priority,
      description: description.trim() || undefined,
      dueDate: dueDate || undefined,
    });
    handleOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="gap-0 overflow-hidden border-rule bg-card p-0 shadow-2xl"
        style={{ width: 380, maxWidth: "90vw", borderRadius: 16 }}
        hideClose
      >
        <DialogHeader className="px-5 pt-5 pb-3">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-base font-semibold">新建任务</DialogTitle>
            <button
              type="button"
              onClick={() => handleOpenChange(false)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-bg2 hover:text-ink"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="px-5 pb-5">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="想做什么？"
            autoFocus
            className="h-11 border-rule bg-bg text-base placeholder:text-muted"
            style={{ borderRadius: 10 }}
          />

          <div className="mt-3 flex gap-2">
            {PRIORITIES.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPriority(p.value)}
                className={cn(
                  "flex-1 rounded-lg border py-2 text-sm font-semibold transition-all",
                  priority === p.value
                    ? p.color
                    : "border-rule bg-bg text-muted hover:text-ink",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="mt-3 flex items-center gap-1 text-xs text-muted underline-offset-2 hover:text-ink hover:underline"
          >
            更多选项（截止日期、描述...）
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform",
                showMore && "rotate-180",
              )}
            />
          </button>

          {showMore && (
            <div className="mt-3 space-y-3 animate-slide-down">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted">截止日期</Label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-9 border-rule bg-bg text-sm"
                  style={{ borderRadius: 10 }}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted">描述</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="补充任务细节…"
                  rows={3}
                  className="resize-none border-rule bg-bg text-sm"
                  style={{ borderRadius: 10 }}
                />
              </div>
            </div>
          )}

          <div className="mt-5 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              className="flex-1 h-10 border-rule bg-bg2 text-sm font-semibold"
              style={{ borderRadius: 10 }}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={!title.trim()}
              className="flex-1 h-10 gap-1 bg-accent text-sm font-semibold hover:bg-accent/90"
              style={{ borderRadius: 10 }}
            >
              <Plus className="h-4 w-4" />
              创建
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
