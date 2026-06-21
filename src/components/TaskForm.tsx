import { useEffect, useState } from "react";
import { X, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FileBinder } from "./FileBinder";
import type { Task, Priority, CreateTaskInput } from "@/types";
import { useTaskStore } from "@/stores/taskStore";
import { PRIORITY_LABEL } from "@/lib/utils";
import { Folder } from "lucide-react";
import { cn } from "@/lib/utils";

interface TaskFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: Task | null;
  onSubmit: (input: CreateTaskInput & { id?: string }) => void;
}

const PRIORITIES: Priority[] = ["high", "medium", "low"];

export function TaskForm({ open, onOpenChange, task, onSubmit }: TaskFormProps) {
  const isEdit = Boolean(task);
  const updateTask = useTaskStore((s) => s.updateTask);
  const projects = useTaskStore((s) => s.projects);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [projectId, setProjectId] = useState<string | "none">("none");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");

  // 同步表单状态
  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? "");
    setDescription(task?.description ?? "");
    setPriority(task?.priority ?? "medium");
    setDueDate(task?.dueDate ?? "");
    setProjectId(task?.projectId ?? "none");
    setTags(task?.tags ?? []);
    setTagInput("");
  }, [open, task]);

  const addTag = () => {
    const v = tagInput.trim();
    if (v && !tags.includes(v)) {
      setTags([...tags, v]);
    }
    setTagInput("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSubmit({
      id: task?.id,
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
      dueDate: dueDate || undefined,
      projectId: projectId === "none" ? undefined : projectId,
      tags,
    });
    onOpenChange(false);
  };

  const handleBound = (file: Task["boundFiles"][number]) => {
    if (task) {
      updateTask(task.id, {
        boundFiles: [...task.boundFiles, file],
      });
    }
  };

  const handleRemoved = (fileId: string) => {
    if (task) {
      updateTask(task.id, {
        boundFiles: task.boundFiles.filter((f) => f.id !== fileId),
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑任务" : "新建任务"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "修改任务信息并保存。" : "创建一个新的今日任务。"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 标题 */}
          <div className="space-y-1.5">
            <Label htmlFor="task-title">标题</Label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="任务标题"
              autoFocus
              required
            />
          </div>

          {/* 描述 */}
          <div className="space-y-1.5">
            <Label htmlFor="task-desc">描述（可选）</Label>
            <Textarea
              id="task-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="补充任务细节…"
              rows={3}
            />
          </div>

          {/* 优先级 + 截止日期 + 项目 */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>优先级</Label>
              <div className="flex rounded-lg border border-rule bg-bg p-0.5">
                {PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors",
                      priority === p
                        ? "bg-card text-accent shadow-sm"
                        : "text-muted hover:text-ink hover:bg-bg3",
                    )}
                  >
                    {PRIORITY_LABEL[p]}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-due">截止日期（可选）</Label>
              <Input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-project">项目（可选）</Label>
              <Select
                value={projectId}
                onValueChange={(v) => setProjectId(v)}
              >
                <SelectTrigger id="task-project">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">无</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className="flex items-center gap-1.5">
                        <Folder className="h-3 w-3" />
                        {p.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* 标签 */}
          <div className="space-y-1.5">
            <Label htmlFor="task-tag">标签</Label>
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-card px-2 py-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded bg-muted-bg px-1.5 py-0.5 text-xs"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => setTags(tags.filter((t) => t !== tag))}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={`移除标签 ${tag}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                id="task-tag"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTag();
                  } else if (e.key === "Backspace" && !tagInput && tags.length) {
                    setTags(tags.slice(0, -1));
                  }
                }}
                onBlur={addTag}
                placeholder={tags.length ? "" : "输入标签后回车"}
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground min-w-[80px]"
              />
            </div>
          </div>

          {/* 文件绑定（仅编辑模式） */}
          {isEdit && task && (
            <FileBinder
              taskId={task.id}
              files={task.boundFiles}
              onBound={handleBound}
              onRemoved={handleRemoved}
            />
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              <Plus className="h-4 w-4" />
              {isEdit ? "保存" : "创建"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
