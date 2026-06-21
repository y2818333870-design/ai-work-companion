import { useState, useEffect, useMemo } from "react";
import {
  FileText,
  FileCode,
  File as FileIcon,
  Folder,
  Loader2,
  X,
  FileSearch,
  Wand2,
  Image as ImageIcon,
  Table as TableIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTaskStore } from "@/stores/taskStore";
import { useChatStore } from "@/stores/chatStore";
import type { BoundFile } from "@/types";
import { invoke } from "@/lib/tauri-commands";
import { cn, fromNow } from "@/lib/utils";
import { toast } from "sonner";

/** 支持预览的文本文件扩展名 */
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "json", "yaml", "yml", "toml", "env",
  "ini", "conf", "log", "xml",
]);
/** 支持代码高亮的扩展名 */
const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "c", "cpp", "h",
  "css", "scss", "less", "html", "vue", "svelte", "rb", "php", "sh", "bat",
]);
/** 表格文件扩展名（仅 CSV，xlsx/xls 为二进制） */
const TABLE_EXTENSIONS = new Set(["csv"]);
/** 图片文件扩展名 */
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp"]);

/** 文件类型 */
type FileKind = "text" | "code" | "table" | "image" | "binary";

function getFileKind(file: BoundFile): FileKind {
  if (file.isFolder) return "binary";
  const ext = file.fileType.toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  if (CODE_EXTENSIONS.has(ext)) return "code";
  if (TABLE_EXTENSIONS.has(ext)) return "table";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  return "binary";
}

/** 文件类型图标与颜色 */
function getFileIcon(file: BoundFile): {
  Icon: typeof FileIcon;
  color: string;
} {
  if (file.isFolder) return { Icon: Folder, color: "text-warning" };
  const kind = getFileKind(file);
  if (kind === "image") return { Icon: ImageIcon, color: "text-accent2" };
  if (kind === "table") return { Icon: TableIcon, color: "text-success" };
  if (kind === "code") return { Icon: FileCode, color: "text-accent2" };
  if (kind === "text") return { Icon: FileText, color: "text-accent" };
  return { Icon: FileIcon, color: "text-muted" };
}

/** 是否可预览 */
function isPreviewable(file: BoundFile): boolean {
  const kind = getFileKind(file);
  return kind !== "binary";
}

/** 格式化文件大小 */
function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FilePreviewAreaProps {
  /** 区域高度（px），用于布局 */
  height: number;
}

/** 右上文件预览区：多文件标签 + 分类预览 */
export function FilePreviewArea({ height }: FilePreviewAreaProps) {
  const selectedTaskId = useTaskStore((s) => s.selectedTaskId);
  const tasks = useTaskStore((s) => s.tasks);
  const completedTasks = useTaskStore((s) => s.completedTasks);
  const updateTask = useTaskStore((s) => s.updateTask);

  const currentFileContext = useChatStore((s) => s.currentFileContext);
  const setCurrentFileContext = useChatStore((s) => s.setCurrentFileContext);
  const setActiveFilePath = useChatStore((s) => s.setActiveFilePath);

  const selectedTask =
    [...tasks, ...completedTasks].find((t) => t.id === selectedTaskId) ?? null;

  const previewableFiles = useMemo(
    () => selectedTask?.boundFiles.filter((f) => !f.isFolder) ?? [],
    [selectedTask],
  );

  // 当前激活文件路径：优先使用 chatStore 上下文，否则回退到第一个可预览文件
  const activeFilePath =
    currentFileContext?.activeFilePath ?? previewableFiles[0]?.filePath ?? null;
  const activeFile = previewableFiles.find((f) => f.filePath === activeFilePath);

  const [previewContent, setPreviewContent] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewBinary, setPreviewBinary] = useState(false);
  const [aiProcessing, setAiProcessing] = useState(false);

  // 同步 chatStore 上下文：任务切换时更新文件列表
  useEffect(() => {
    if (!selectedTask) {
      setCurrentFileContext(null);
      setPreviewContent("");
      return;
    }
    const files = selectedTask.boundFiles.filter((f) => !f.isFolder);
    setCurrentFileContext({
      taskId: selectedTask.id,
      filePaths: files.map((f) => f.filePath),
      activeFilePath: files[0]?.filePath ?? null,
    });
    setPreviewContent("");
  }, [selectedTaskId, selectedTask, setCurrentFileContext]);

  // 激活文件变化时读取内容
  useEffect(() => {
    if (!activeFile || !isPreviewable(activeFile)) {
      setPreviewContent("");
      setPreviewBinary(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewBinary(false);
    invoke<{ content: string; isBinary: boolean }>("read_file_content", {
      filePath: activeFile.filePath,
      maxLines: 200,
    })
      .then((res) => {
        if (cancelled) return;
        if (res.isBinary) {
          setPreviewBinary(true);
          setPreviewContent("");
        } else {
          setPreviewBinary(false);
          setPreviewContent(res.content);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setPreviewBinary(false);
          setPreviewContent(`读取失败：${String(e)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeFile]);

  const handleSwitchFile = (file: BoundFile) => {
    setActiveFilePath(file.filePath);
  };

  const handleCloseTab = (e: React.MouseEvent, fileId: string) => {
    e.stopPropagation();
    if (!selectedTask) return;
    const file = selectedTask.boundFiles.find((f) => f.id === fileId);
    if (!file) return;
    // 关闭标签仅移除预览焦点，不解除绑定
    if (currentFileContext?.activeFilePath === file.filePath) {
      const remaining = previewableFiles.filter((f) => f.id !== fileId);
      setActiveFilePath(remaining[0]?.filePath ?? null);
    }
  };

  const handleBindFile = async () => {
    if (!selectedTask) return;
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
      taskId: selectedTask.id,
      filePath,
      isFolder: false,
    });
    updateTask(selectedTask.id, { boundFiles: [...selectedTask.boundFiles, bound] });
    setActiveFilePath(bound.filePath);
  };

  const handleBindFolder = async () => {
    if (!selectedTask) return;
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
      taskId: selectedTask.id,
      folderPath,
    });
    updateTask(selectedTask.id, { boundFiles: [...selectedTask.boundFiles, bound] });
  };

  const handleUnbind = async (fileId: string) => {
    if (!selectedTask) return;
    try {
      await invoke("unbind_file", { taskId: selectedTask.id, fileId });
      updateTask(selectedTask.id, {
        boundFiles: selectedTask.boundFiles.filter((f) => f.id !== fileId),
      });
    } catch (e) {
      toast.error("解绑文件失败", { description: String(e) });
    }
  };

  const handleAiProcess = () => {
    // 触发 AI 处理当前文件：由 AIChatArea 消费 activeFilePath
    if (!activeFile) return;
    setAiProcessing(true);
    // 通过事件通知 AIChatArea 发起处理
    window.dispatchEvent(
      new CustomEvent("awc:ai-process-file", {
        detail: { filePath: activeFile.filePath, fileName: activeFile.fileName },
      }),
    );
    // 3 秒后重置状态提示
    setTimeout(() => setAiProcessing(false), 3000);
  };

  /* ---------------- 空状态：未选中任务 ---------------- */
  if (!selectedTask) {
    return (
      <section
        className="flex flex-col bg-bg overflow-hidden"
        style={{ height }}
        aria-label="文件预览区"
      >
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-bg2 text-muted">
            <FileSearch className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-ink">未选中任务</p>
            <p className="mt-1 text-xs text-muted">
              在左侧选择一个任务以查看其关联文件
            </p>
          </div>
        </div>
      </section>
    );
  }

  /* ---------------- 无文件状态 ---------------- */
  if (previewableFiles.length === 0) {
    return (
      <section
        className="flex flex-col bg-bg overflow-hidden"
        style={{ height }}
        aria-label="文件预览区"
      >
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-rule bg-card px-3">
          <span className="text-xs font-semibold text-ink">关联文件</span>
          <span className="text-[11px] text-muted">· {selectedTask.title}</span>
        </div>
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-bg2 text-muted">
            <FileIcon className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-ink">该任务暂未绑定文件</p>
            <p className="mt-1 text-xs text-muted">点击下方按钮绑定文件或文件夹</p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleBindFile}>
              <FileIcon className="h-3.5 w-3.5" />
              绑定文件
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleBindFolder}>
              <Folder className="h-3.5 w-3.5" />
              绑定文件夹
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const activeKind = activeFile ? getFileKind(activeFile) : "binary";
  const activePreviewable = activeFile ? isPreviewable(activeFile) : false;

  return (
    <section
      className="flex flex-col bg-bg overflow-hidden"
      style={{ height }}
      aria-label="文件预览区"
    >
      {/* 顶部文件标签栏 */}
      <div className="flex h-9 shrink-0 items-center border-b border-rule bg-card">
        <div className="flex flex-1 items-center gap-0 overflow-x-auto px-1">
          {previewableFiles.map((file) => {
            const { Icon, color } = getFileIcon(file);
            const active = file.filePath === activeFilePath;
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => handleSwitchFile(file)}
                className={cn(
                  "group relative flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs transition-colors",
                  active
                    ? "font-medium text-ink after:absolute after:bottom-0 after:left-2 after:right-2 after:h-0.5 after:rounded-full after:bg-accent"
                    : "text-muted hover:text-ink hover:bg-bg2",
                )}
                title={file.filePath}
              >
                <Icon className={cn("h-3 w-3", color)} />
                <span className="max-w-[120px] truncate">{file.fileName}</span>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => handleCloseTab(e, file.id)}
                  className="ml-0.5 flex h-4 w-4 items-center justify-center rounded text-muted opacity-0 hover:text-ink group-hover:opacity-100"
                  aria-label={`关闭 ${file.fileName}`}
                >
                  <X className="h-2.5 w-2.5" />
                </span>
              </button>
            );
          })}
        </div>

        {/* 右侧操作 */}
        <div className="flex shrink-0 items-center gap-1 border-l border-rule px-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!activeFile || aiProcessing}
            onClick={handleAiProcess}
            className="h-7 gap-1 px-2 text-xs"
            title="AI 处理当前文件"
          >
            {aiProcessing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Wand2 className="h-3 w-3" />
            )}
            AI处理
          </Button>
        </div>
      </div>

      {/* 文件元信息栏 */}
      {activeFile && (
        <div className="flex h-7 shrink-0 items-center gap-3 border-b border-rule bg-bg2 px-3">
          <span className="truncate text-[11px] font-medium text-ink">
            {activeFile.fileName}
          </span>
          <span className="text-[10px] text-muted">{formatFileSize(activeFile.fileSize)}</span>
          <span className="ml-auto text-[10px] text-muted">
            {fromNow(activeFile.syncedAt)}
          </span>
          <button
            type="button"
            onClick={() => handleUnbind(activeFile.id)}
            className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-destructive"
            aria-label={`移除 ${activeFile.fileName}`}
            title="解除绑定"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* 内容区 */}
      <div className="flex-1 overflow-auto bg-card">
        {previewLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted" />
          </div>
        ) : !activeFile ? (
          <div className="flex h-full flex-col items-center justify-center text-xs text-muted">
            选择上方标签预览文件
          </div>
        ) : !activePreviewable || previewBinary ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted">
            <FileIcon className="h-8 w-8" />
            <p>{previewBinary ? "二进制文件，暂不支持文本预览" : "该文件类型暂不支持预览"}</p>
            <p className="text-[10px]">{activeFile.filePath}</p>
          </div>
        ) : activeKind === "image" ? (
          <ImagePreview file={activeFile} />
        ) : activeKind === "table" ? (
          <TablePreview content={previewContent} />
        ) : (
          <pre className="whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed text-ink">
            {previewContent}
          </pre>
        )}
      </div>

      {/* AI 处理进度条 */}
      {aiProcessing && (
        <div className="h-0.5 w-full bg-bg2">
          <div className="h-full w-1/3 animate-[shimmer_1s_infinite] bg-accent" />
        </div>
      )}
    </section>
  );
}

/** 图片预览 */
function ImagePreview({ file }: { file: BoundFile }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    import("@tauri-apps/api/core")
      .then(({ convertFileSrc }) => {
        if (cancelled) return;
        setSrc(convertFileSrc(file.filePath));
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.filePath]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted" />
      </div>
    );
  }
  if (error || !src) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted">
        <ImageIcon className="h-8 w-8" />
        <p>无法加载图片</p>
      </div>
    );
  }
  return (
    <div className="flex h-full items-center justify-center bg-bg2 p-4">
      <img
        src={src}
        alt={file.fileName}
        className="max-h-full max-w-full rounded-md object-contain shadow-sm"
      />
    </div>
  );
}

/** 表格预览：简单按 CSV 解析 */  
function TablePreview({ content }: { content: string }) {
  const rows = useMemo(() => {
    return content
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .slice(0, 51)
      .map((line) => line.split(",").map((cell) => cell.trim()));
  }, [content]);

  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted">
        空表格
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-3">
      <table className="w-full border-collapse text-xs">
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b border-rule">
              {row.map((cell, ci) => (
                <td
                  key={ci}
                  className="min-w-[80px] max-w-[240px] truncate border-r border-rule px-2 py-1 text-ink"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {content.split("\n").filter((l) => l.trim()).length > 50 && (
        <p className="mt-2 text-[10px] text-muted">仅显示前 50 行</p>
      )}
    </div>
  );
}
