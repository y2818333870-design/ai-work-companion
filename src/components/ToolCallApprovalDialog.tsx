import { useEffect, useState } from "react";
import type { ToolCall } from "@/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { Bot, FileSpreadsheet, FileText, Pencil } from "lucide-react";

interface ToolCallApprovalDialogProps {
  toolCall: ToolCall | null;
  onApprove: (editedArguments?: Record<string, unknown>) => void;
  onReject: () => void;
  open: boolean;
}

const TOOL_NAME_MAP: Record<string, string> = {
  create_excel_file: "创建 Excel 文件",
  edit_excel_cell: "编辑 Excel 单元格",
  read_file_content: "读取文件内容",
  write_file_content: "写入文件内容",
};

function getToolDisplayName(name: string): string {
  return TOOL_NAME_MAP[name] ?? name;
}

function ToolIcon({ name }: { name: string }) {
  if (name.includes("excel")) {
    return <FileSpreadsheet className="h-4 w-4 text-accent" />;
  }
  if (name.includes("file")) {
    return <FileText className="h-4 w-4 text-accent2" />;
  }
  if (name.includes("edit")) {
    return <Pencil className="h-4 w-4 text-accent" />;
  }
  return <Bot className="h-4 w-4 text-accent2" />;
}

function isEditableEmptyValue(value: unknown): value is string {
  return typeof value === "string" && value.length === 0;
}

function formatValue(value: unknown): string {
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

export function ToolCallApprovalDialog({
  toolCall,
  onApprove,
  onReject,
  open,
}: ToolCallApprovalDialogProps) {
  const rawArgs = toolCall?.arguments;
  const args =
    rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : null;
  const argEntries = args ? Object.entries(args) : [];
  const hasArgs = argEntries.length > 0;

  const [editedArgs, setEditedArgs] = useState<Record<string, string>>({});

  // 弹窗打开时初始化可编辑字段
  useEffect(() => {
    if (open && args) {
      const initial: Record<string, string> = {};
      for (const [key, value] of Object.entries(args)) {
        if (isEditableEmptyValue(value)) {
          initial[key] = "";
        }
      }
      setEditedArgs(initial);
    } else {
      setEditedArgs({});
    }
  }, [open, rawArgs]);

  const hasEditableFields = Object.keys(editedArgs).length > 0;

  const handleApprove = () => {
    if (!args || !hasEditableFields) {
      onApprove();
      return;
    }
    const merged: Record<string, unknown> = { ...args };
    for (const [key, value] of Object.entries(editedArgs)) {
      if (value.trim().length > 0) {
        merged[key] = value.trim();
      }
    }
    onApprove(merged);
  };

  return (
    <AlertDialog open={open}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base">
            <ToolIcon name={toolCall?.name ?? ""} />
            AI 请求执行操作
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 pt-1">
              <p className="text-sm text-ink">
                AI 想要调用：
                <span className="ml-1 font-medium text-accent">
                  {getToolDisplayName(toolCall?.name ?? "")}
                </span>
              </p>

              <div className="rounded-md border border-rule bg-bg p-3 text-xs">
                <p className="mb-1.5 text-[11px] font-medium text-muted">
                  参数
                </p>
                {hasArgs ? (
                  <ul className="space-y-2">
                    {argEntries.map(([key, value]) => {
                      const editable = isEditableEmptyValue(value);
                      return (
                        <li key={key} className="flex flex-col gap-1">
                          <div className="flex gap-2">
                            <span className="shrink-0 text-muted">{key}:</span>
                            {editable ? (
                              <input
                                type="text"
                                value={editedArgs[key] ?? ""}
                                onChange={(e) =>
                                  setEditedArgs((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                placeholder={`请输入 ${key}`}
                                className="min-w-0 flex-1 rounded border border-rule bg-bg2 px-1.5 py-0.5 font-mono text-ink outline-none focus:border-accent"
                                autoFocus={key === "folder_path"}
                              />
                            ) : (
                              <span
                                className={cn(
                                  "min-w-0 break-all font-mono text-ink",
                                  value === "" && "text-muted",
                                )}
                              >
                                {formatValue(value)}
                              </span>
                            )}
                          </div>
                          {editable && (
                            <p className="pl-1 text-[10px] text-accent2">
                              该参数为空，可在上方补充
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="font-mono text-[11px] text-muted">
                    {rawArgs === undefined || rawArgs === null
                      ? "（无参数）"
                      : typeof rawArgs === "string"
                        ? rawArgs || "（空字符串）"
                        : JSON.stringify(rawArgs)}
                  </p>
                )}
              </div>

              <p className="text-xs text-muted">
                允许后，AI 将在本地执行该操作。请确认来源可信。
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onReject}>拒绝</AlertDialogCancel>
          <AlertDialogAction variant="success" onClick={handleApprove}>
            允许执行
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export { getToolDisplayName, ToolIcon };
