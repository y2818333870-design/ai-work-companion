import { useEffect, useRef, useState } from "react";
import { File as FileIcon, Folder, Paperclip, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { BoundFile } from "@/types";
import { invoke } from "@/lib/tauri-commands";
import { cn, fromNow } from "@/lib/utils";
import { toast } from "sonner";

interface FileBinderProps {
  taskId: string;
  files: BoundFile[];
  onBound?: (file: BoundFile) => void;
  onRemoved?: (fileId: string) => void;
  className?: string;
}

const FILE_ICON: Record<string, string> = {
  folder: "📁",
  md: "📝",
  ts: "📘",
  tsx: "📘",
  js: "📘",
  jsx: "📘",
  json: "🗂️",
  pdf: "📄",
  png: "🖼️",
  jpg: "🖼️",
  jpeg: "🖼️",
};

function fileEmoji(file: BoundFile): string {
  if (file.isFolder) return "📁";
  return FILE_ICON[file.fileType] ?? "📄";
}

/**
 * 文件绑定区域：展示已绑定文件列表 + 绑定文件/文件夹按钮。
 * 使用浏览器原生 file input 模拟 Tauri Dialog API 的文件选择。
 */
export function FileBinder({
  taskId,
  files,
  onBound,
  onRemoved,
  className,
}: FileBinderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  // 通过 setAttribute 设置非标准 webkitdirectory，避免 TS 类型报错
  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      el.setAttribute("webkitdirectory", "");
      el.setAttribute("directory", "");
    }
  }, []);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      // 模拟绝对路径（浏览器无法获取真实路径）
      const filePath = `D:/UserFiles/${file.name}`;
      const bound = await invoke<BoundFile>("bind_file", {
        taskId,
        filePath,
        isFolder: false,
      });
      onBound?.(bound);
    } finally {
      setBusy(false);
    }
  };

  const handleFolderPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      // webkitRelativePath 形如 "projectName/src/..."
      const folderName = file.webkitRelativePath?.split("/")[0] ?? "folder";
      const folderPath = `D:/Projects/${folderName}`;
      const bound = await invoke<BoundFile>("bind_folder", {
        taskId,
        folderPath,
      });
      onBound?.(bound);
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (fileId: string) => {
    setBusy(true);
    try {
      await invoke("unbind_file", { taskId, fileId });
      onRemoved?.(fileId);
    } catch (e) {
      toast.error("解绑文件失败", { description: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Paperclip className="h-3.5 w-3.5" />
          绑定文件
          {files.length > 0 && (
            <Badge variant="muted" className="ml-1">
              {files.length}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={handleFilePick}
            aria-hidden
          />
          <input
            ref={folderInputRef}
            type="file"
            className="hidden"
            onChange={handleFolderPick}
            multiple
            aria-hidden
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileIcon className="h-3.5 w-3.5" />
            )}
            文件
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => folderInputRef.current?.click()}
          >
            <Folder className="h-3.5 w-3.5" />
            文件夹
          </Button>
        </div>
      </div>

      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f) => (
            <li
              key={f.id}
              className="group flex items-center gap-2 rounded-md border border-border bg-muted-bg/40 px-2.5 py-1.5"
            >
              <span className="text-base leading-none">{fileEmoji(f)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground">
                  {f.fileName}
                </p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {f.filePath}
                </p>
              </div>
              <span className="shrink-0 text-[11px] text-muted-foreground">
                {fromNow(f.syncedAt)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                onClick={() => handleRemove(f.id)}
                aria-label={`移除 ${f.fileName}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
