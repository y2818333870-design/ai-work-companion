import { useState, useEffect, useMemo } from "react";
import {
  Trash2,
  Paperclip,
  File as FileIcon,
  FileText,
  FileCode,
  Folder,
  Loader2,
  Pencil,
  ClipboardList,
  Plus,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeferBadge } from "./DeferBadge";
import { TaskForm } from "./TaskForm";
import { QuickTaskModal } from "./QuickTaskModal";

import { AIFileTaskModal } from "./AIFileTaskModal";
import { useTaskStore, selectFilteredTasks } from "@/stores/taskStore";
import { useChatStore } from "@/stores/chatStore";
import { useReportStore } from "@/stores/reportStore";
import type { Task, CreateTaskInput, BoundFile, TaskFilter } from "@/types";
import { invoke } from "@/lib/tauri-commands";
import { cn, fromNow, PRIORITY_LABEL, PRIORITY_WEIGHT } from "@/lib/utils";
import dayjs from "dayjs";
import { toast } from "sonner";
import { DailyPlanPanel } from "./DailyPlanPanel";
import { ReportView } from "./ReportView";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** 代码文件扩展名 */
const CODE_EXTS = [
  "js", "ts", "jsx", "tsx", "py", "rs", "go", "java", "c", "cpp", "h", "hpp",
  "cs", "rb", "php", "swift", "kt", "scala", "sh", "bash", "vue", "svelte",
];
/** 文本文件扩展名 */
const TEXT_EXTS = [
  "md", "txt", "json", "yaml", "yml", "toml", "ini", "cfg", "log", "csv",
  "html", "css",
];

/** 根据绑定文件类型返回图标与颜色 */
function getFileIcon(file: BoundFile): { icon: LucideIcon; className: string } {
  if (file.isFolder) {
    return { icon: Folder, className: "text-warning" };
  }
  const ext = file.fileType.toLowerCase();
  if (CODE_EXTS.includes(ext)) return { icon: FileCode, className: "text-accent2" };
  if (TEXT_EXTS.includes(ext)) return { icon: FileText, className: "text-accent" };
  return { icon: FileText, className: "text-muted" };
}

/** 左侧任务面板：极简任务交互 */
export function LeftTaskPanel() {
  const tasks = useTaskStore((s) => s.tasks);
  const completedTasks = useTaskStore((s) => s.completedTasks);
  const createTask = useTaskStore((s) => s.createTask);
  const updateTask = useTaskStore((s) => s.updateTask);
  const completeTask = useTaskStore((s) => s.completeTask);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const selectedTaskId = useTaskStore((s) => s.selectedTaskId);
  const selectTask = useTaskStore((s) => s.selectTask);
  const filter = useTaskStore((s) => s.filter);
  const setFilter = useTaskStore((s) => s.setFilter);
  const projects = useTaskStore((s) => s.projects);
  const setContextTask = useChatStore((s) => s.setContextTask);
  const setCurrentFileContext = useChatStore((s) => s.setCurrentFileContext);

  const activeView = useReportStore((s) => s.activeView);
  const setActiveView = useReportStore((s) => s.setActiveView);

  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [aiTask, setAiTask] = useState<Task | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");

  const activeDate = useTaskStore((s) => s.activeDate);
  const fetchTasks = useTaskStore((s) => s.fetchTasks);

  const now = dayjs(activeDate);

  // 应用筛选条件
  const filteredTasks = useMemo(() => {
    const state = { tasks, filter } as { tasks: Task[]; filter: TaskFilter };
    return selectFilteredTasks(state);
  }, [tasks, filter]);

  const filteredCompleted = useMemo(() => {
    return completedTasks.filter((t) => {
      if (filter.priority !== "all" && t.priority !== filter.priority) return false;
      if (filter.projectId && filter.projectId !== "all" && t.projectId !== filter.projectId) return false;
      if (filter.status !== "all" && filter.status !== "completed") return false;
      if (filter.keyword && filter.keyword.trim()) {
        const kw = filter.keyword.trim().toLowerCase();
        const hay = `${t.title} ${t.description ?? ""} ${t.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [completedTasks, filter]);

  // 合并待处理与已完成任务，按优先级排序，同优先级未完成的在前
  const allTasks = useMemo(() => {
    const list = [...filteredTasks, ...filteredCompleted];
    return [...list].sort((a, b) => {
      const pa = PRIORITY_WEIGHT[a.priority];
      const pb = PRIORITY_WEIGHT[b.priority];
      if (pa !== pb) return pb - pa;
      if (a.status === "completed" && b.status !== "completed") return 1;
      if (a.status !== "completed" && b.status === "completed") return -1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [filteredTasks, filteredCompleted]);

  // 全局快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Ctrl/Cmd + N 打开快速新建弹窗
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setQuickOpen(true);
        return;
      }

      // 忽略表单元素内的快捷键
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      // Delete 删除当前选中任务
      if (e.key === "Delete" && selectedTaskId) {
        e.preventDefault();
        deleteTask(selectedTaskId);
        return;
      }

      // Esc 取消任务选择
      if (e.key === "Escape" && selectedTaskId) {
        e.preventDefault();
        selectTask(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedTaskId, deleteTask, selectTask]);

  const handleSelectTask = (task: Task) => {
    selectTask(task.id);
    setContextTask(task.id);

    const previewableFiles = task.boundFiles.filter((f) => !f.isFolder);
    setCurrentFileContext({
      taskId: task.id,
      filePaths: previewableFiles.map((f) => f.filePath),
      activeFilePath: previewableFiles[0]?.filePath ?? null,
    });
  };

  const handleEditTask = (task: Task) => {
    setEditingTask(task);
    setFormOpen(true);
  };

  const handleFormSubmit = (input: CreateTaskInput & { id?: string }) => {
    if (input.id) {
      void updateTask(input.id, {
        title: input.title,
        description: input.description,
        priority: input.priority,
        dueDate: input.dueDate,
        tags: input.tags,
        projectId: input.projectId,
      });
    } else {
      void createTask(input);
    }
  };

  const handleQuickAdd = () => {
    const title = quickTitle.trim();
    if (!title) return;
    void createTask({ title, priority: "medium" });
    setQuickTitle("");
  };

  return (
    <aside
      className="relative flex h-full flex-col bg-bg2 border-r border-rule"
      style={{ width: "35%", minWidth: 320, maxWidth: 420 }}
      aria-label="任务面板"
    >
      {/* ===== 日期栏 ===== */}
      <div className="px-4 py-3 border-b border-rule flex items-center gap-3 select-none">
        <button
          type="button"
          onClick={() => fetchTasks(dayjs(activeDate).subtract(1, "day").format("YYYY-MM-DD"))}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg3 hover:text-ink"
          aria-label="前一天"
          title="前一天"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="flex flex-1 items-baseline gap-3">
          <div className="text-[2.2rem] font-bold text-ink leading-none">
            {now.format("D")}
          </div>
          <div className="flex flex-col">
            <div className="text-sm font-bold text-accent">{now.format("dddd")}</div>
            <div className="text-xs text-muted">{now.format("YYYY年M月")}</div>
          </div>
        </div>

        <input
          type="date"
          value={activeDate}
          onChange={(e) => {
            if (e.target.value) fetchTasks(e.target.value);
          }}
          className="h-7 w-7 cursor-pointer border-0 bg-transparent p-0 text-transparent [color-scheme:light] dark:[color-scheme:dark]"
          title="选择日期"
        />

        <button
          type="button"
          onClick={() => fetchTasks(dayjs(activeDate).add(1, "day").format("YYYY-MM-DD"))}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg3 hover:text-ink"
          aria-label="后一天"
          title="后一天"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* ===== 视图切换标签 ===== */}
      <div className="flex border-b border-rule bg-bg2 px-3 py-2 gap-1">
        {([
          { key: "tasks", label: "任务" },
          { key: "plan", label: "今日规划" },
          { key: "report", label: "报告" },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveView(tab.key)}
            className={cn(
              "flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors",
              activeView === tab.key
                ? "bg-card text-accent shadow-sm"
                : "text-muted hover:text-ink hover:bg-bg3",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ===== AI 文件助手入口（即将推出） ===== */}
      {activeView === "tasks" && (
        <button
          type="button"
          disabled
          onClick={() =>
            toast.info("该功能正在开发中", {
              description: "AI 文件助手将在后续版本上线",
            })
          }
          className="mx-4 mb-2 rounded-lg border border-dashed border-rule bg-bg px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-bg3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          AI 文件助手（即将推出）
        </button>
      )}

      {/* ===== 内容区 ===== */}
      <div className="flex-1 overflow-hidden">
        {activeView === "tasks" && (
          <div className="flex h-full flex-col">
            {/* 筛选栏 */}
            <div className="shrink-0 space-y-2 border-b border-rule bg-bg2 px-3 py-2">
              <div className="flex items-center gap-2">
                <Input
                  value={filter.keyword}
                  onChange={(e) => setFilter({ keyword: e.target.value })}
                  placeholder="搜索任务…"
                  className="h-8 flex-1 text-xs"
                />
                <Select
                  value={filter.projectId}
                  onValueChange={(v) => setFilter({ projectId: v })}
                >
                  <SelectTrigger className="h-8 w-[110px] text-xs">
                    <SelectValue placeholder="项目" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部项目</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-1">
                {(["all", "high", "medium", "low"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setFilter({ priority: p })}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-semibold transition-colors",
                      filter.priority === p
                        ? "bg-accent text-white"
                        : "bg-bg3 text-muted hover:text-ink",
                    )}
                  >
                    {p === "all" ? "全部" : PRIORITY_LABEL[p]}
                  </button>
                ))}
                <div className="ml-auto flex items-center gap-1">
                  {(["all", "pending", "completed"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setFilter({ status: s })}
                      className={cn(
                        "rounded-md px-2 py-1 text-[11px] font-semibold transition-colors",
                        filter.status === s
                          ? "bg-card text-accent shadow-sm"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {s === "all" ? "全部" : s === "pending" ? "待办" : "已完成"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3">
              {/* 内联快速添加 */}
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-rule bg-card px-3 py-2 shadow-sm">
                <Plus className="h-4 w-4 shrink-0 text-muted" />
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleQuickAdd();
                    }
                  }}
                  placeholder="快速添加任务，按 Enter 创建"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </div>

              {allTasks.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-dim">
                    <ClipboardList className="h-7 w-7 text-accent" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-ink">开始规划你的一天</p>
                    <p className="mt-1 text-xs text-muted">点击左下角按钮创建第一个任务</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <ul className="space-y-2">
                    {filteredTasks.map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        selected={selectedTaskId === task.id}
                        onSelect={handleSelectTask}
                        onEdit={handleEditTask}
                        onAi={() => {
                          setAiTask(task);
                          setAiModalOpen(true);
                        }}
                        onComplete={completeTask}
                        onDelete={deleteTask}
                      />
                    ))}
                  </ul>

                  {filteredCompleted.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowCompleted((v) => !v)}
                        className="flex w-full items-center justify-between rounded-lg border border-rule bg-bg px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-bg3 hover:text-ink"
                      >
                        <span>
                          已完成任务
                          <span className="ml-1.5 rounded-full bg-muted-bg px-1.5 py-0.5 text-[10px] text-muted-strong">
                            {filteredCompleted.length}
                          </span>
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-transform",
                            showCompleted && "rotate-180",
                          )}
                        />
                      </button>
                      {showCompleted && (
                        <ul className="mt-2 space-y-2">
                          {filteredCompleted.map((task) => (
                            <TaskItem
                              key={task.id}
                              task={task}
                              selected={selectedTaskId === task.id}
                              onSelect={handleSelectTask}
                              onEdit={handleEditTask}
                              onAi={() => {
                                setAiTask(task);
                                setAiModalOpen(true);
                              }}
                              onComplete={completeTask}
                              onDelete={deleteTask}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {activeView === "plan" && <DailyPlanPanel />}
        {activeView === "report" && <ReportView />}
      </div>

      {/* ===== 悬浮新建按钮 ===== */}
      {activeView === "tasks" && (
        <button
          type="button"
          onClick={() => setQuickOpen(true)}
          className="fab group"
          aria-label="新建任务"
          title="新建任务 (Ctrl+N)"
        >
          <Plus className="h-6 w-6 transition-transform group-active:scale-90" />
        </button>
      )}

      {/* 编辑弹窗 */}
      <TaskForm
        open={formOpen}
        onOpenChange={setFormOpen}
        task={editingTask}
        onSubmit={handleFormSubmit}
      />

      {/* 极简新建弹窗 */}
      <QuickTaskModal
        open={quickOpen}
        onOpenChange={setQuickOpen}
        onSubmit={(input) => void createTask(input)}
      />

      {/* AI 文件任务弹窗 */}
      <AIFileTaskModal
        open={aiModalOpen}
        onOpenChange={setAiModalOpen}
        taskId={aiTask?.id}
        taskTitle={aiTask?.title}
        filePaths={aiTask?.boundFiles.map((f) => f.filePath)}
      />
    </aside>
  );
}

/* ============================================================
 * 单个任务项（极简卡片：虚线边框 + 悬停浮起 + 完成动画）
 * ========================================================== */
interface TaskItemProps {
  task: Task;
  selected: boolean;
  onSelect: (task: Task) => void;
  onEdit: (task: Task) => void;
  onAi: (task: Task) => void;
  onComplete: (id: string) => void;
  onDelete: (id: string) => void;
}

function TaskItem({
  task,
  selected,
  onSelect,
  onEdit,
  onAi,
  onComplete,
  onDelete,
}: TaskItemProps) {
  const [expanded, setExpanded] = useState(false);
  const isCompleted = task.status === "completed";
  const hasFiles = task.boundFiles.length > 0;

  // 构建副标题
  const subtitleParts: string[] = [];
  if (task.dueDate) {
    const due = dayjs(task.dueDate);
    const today = dayjs().startOf("day");
    const diffDays = due.diff(today, "day");
    if (diffDays === 0) {
      subtitleParts.push("今天 " + due.format("HH:mm"));
    } else if (diffDays === 1) {
      subtitleParts.push("明天 " + due.format("HH:mm"));
    } else if (diffDays < 0) {
      subtitleParts.push(`${Math.abs(diffDays)} 天前 · 已逾期`);
    } else {
      subtitleParts.push(due.format("M月D日"));
    }
  }
  if (hasFiles) {
    subtitleParts.push(`关联 ${task.boundFiles.length} 个文件`);
  }
  const subtitle = subtitleParts.join(" · ");

  return (
    <li className="relative">
      <div
        className={cn(
          "task-card group",
          task.priority,
          isCompleted && "completed",
          selected && "selected",
        )}
      >
        {/* 完成动画划掉线 */}
        <div className="strike-line" aria-hidden="true" />

        {/* 左侧复选框 */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isCompleted}
          aria-label={`标记完成：${task.title}`}
          disabled={isCompleted}
          onClick={(e) => {
            e.stopPropagation();
            if (!isCompleted) onComplete(task.id);
          }}
          className={cn("task-checkbox", isCompleted && "checked")}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
            <path
              d="M2.5 6L5 8.5L9.5 3.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {/* 标题与副信息 */}
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => onSelect(task)}
        >
          <p className="task-title">{task.title}</p>
          <div className="mt-0.5 flex items-center gap-2">
            {subtitle && <span className="task-meta">{subtitle}</span>}
            {task.deferredCount > 0 && <DeferBadge count={task.deferredCount} />}
          </div>
        </button>

        {/* 右侧优先级标签 + 操作区 */}
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={cn("task-priority-tag", task.priority)}>
            {PRIORITY_LABEL[task.priority]}
          </span>

          {/* 文件绑定按钮 */}
          {hasFiles && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((v) => !v);
              }}
              className={cn(
                "task-action-btn text-muted hover:text-accent",
                expanded && "text-accent opacity-100",
              )}
              aria-label={`展开绑定文件（${task.boundFiles.length} 个）`}
              aria-expanded={expanded}
              title="绑定文件"
            >
              <Paperclip className="h-3 w-3" />
            </button>
          )}

          {/* 编辑按钮 */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(task);
            }}
            className="task-action-btn text-muted hover:text-accent2"
            aria-label="编辑任务"
            title="编辑"
          >
            <Pencil className="h-3 w-3" />
          </button>

          {/* 删除按钮 */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(task.id);
            }}
            className="task-action-btn text-muted hover:text-danger"
            aria-label="删除任务"
            title="删除"
          >
            <Trash2 className="h-3 w-3" />
          </button>

          {/* 让 AI 处理按钮 */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAi(task);
            }}
            className="task-action-btn bg-accent/10 text-accent hover:bg-accent hover:text-white"
            aria-label="让 AI 处理"
            title="让 AI 处理"
          >
            <Sparkles className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 展开文件绑定区 */}
      {expanded && hasFiles && (
        <div className="ml-6 mr-2 mb-1 animate-slide-down overflow-hidden rounded-md border border-rule bg-card p-2">
          <FileBindSection task={task} />
        </div>
      )}
    </li>
  );
}

/* ============================================================
 * 文件绑定区（任务项展开内容）
 * ========================================================== */
function FileBindSection({ task }: { task: Task }) {
  const updateTask = useTaskStore((s) => s.updateTask);
  const [busy, setBusy] = useState(false);

  const handleBindFile = async () => {
    setBusy(true);
    try {
      const isTauri =
        typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
      let filePath = "";
      if (isTauri) {
        try {
          const { open } = await import("@tauri-apps/plugin-dialog");
          const selected = await open({ multiple: false });
          if (typeof selected === "string") filePath = selected;
        } catch (e) {
          console.error("dialog error", e);
        }
      } else {
        filePath = window.prompt("输入文件路径（mock）", "D:/docs/note.md") ?? "";
      }
      if (!filePath) return;
      const bound = await invoke<BoundFile>("bind_file", {
        taskId: task.id,
        filePath,
        isFolder: false,
      });
      updateTask(task.id, { boundFiles: [...task.boundFiles, bound] });
    } finally {
      setBusy(false);
    }
  };

  const handleBindFolder = async () => {
    setBusy(true);
    try {
      const isTauri =
        typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
      let folderPath = "";
      if (isTauri) {
        try {
          const { open } = await import("@tauri-apps/plugin-dialog");
          const selected = await open({ directory: true });
          if (typeof selected === "string") folderPath = selected;
        } catch (e) {
          console.error("dialog error", e);
        }
      } else {
        folderPath = window.prompt("输入文件夹路径（mock）", "D:/Projects/demo") ?? "";
      }
      if (!folderPath) return;
      const bound = await invoke<BoundFile>("bind_folder", {
        taskId: task.id,
        folderPath,
      });
      updateTask(task.id, { boundFiles: [...task.boundFiles, bound] });
    } finally {
      setBusy(false);
    }
  };

  const handleUnbind = async (fileId: string) => {
    try {
      await invoke("unbind_file", { taskId: task.id, fileId });
      updateTask(task.id, {
        boundFiles: task.boundFiles.filter((f) => f.id !== fileId),
      });
    } catch (e) {
      toast.error("解绑文件失败", { description: String(e) });
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={handleBindFile}
          className="h-7 px-2 text-xs"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <FileIcon className="h-3 w-3" />
          )}
          绑定文件
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={handleBindFolder}
          className="h-7 px-2 text-xs"
        >
          <Folder className="h-3 w-3" />
          绑定文件夹
        </Button>
      </div>

      {task.boundFiles.length === 0 ? (
        <div className="rounded-md border border-dashed border-rule px-2 py-3 text-center text-[11px] text-muted">
          拖拽文件到此处或点击上方按钮
        </div>
      ) : (
        <ul className="space-y-0.5">
          {task.boundFiles.map((f) => {
            const { icon: FileIcon, className: iconCls } = getFileIcon(f);
            return (
              <li
                key={f.id}
                className="group flex items-center gap-1.5 rounded-xs bg-bg2 px-1.5 py-1"
              >
                <FileIcon className={cn("h-3.5 w-3.5 shrink-0", iconCls)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-medium text-ink">
                    {f.fileName}
                  </p>
                  <p className="truncate font-mono text-[10px] text-muted">
                    {f.filePath}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] text-muted">
                  {fromNow(f.syncedAt)}
                </span>
                <button
                  type="button"
                  onClick={() => handleUnbind(f.id)}
                  className="shrink-0 rounded-xs p-0.5 text-muted opacity-0 hover:text-destructive group-hover:opacity-100"
                  aria-label={`移除 ${f.fileName}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
