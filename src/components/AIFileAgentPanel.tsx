import { Folder, ChevronDown, ChevronRight, FileText } from "lucide-react";
import { useAiFileAgentStore } from "@/stores/aiFileAgentStore";
import { Button } from "@/components/ui/button";

/** 左侧 AI 文件助手折叠面板 */
export function AIFileAgentPanel() {
  const { folderPath, files, expanded, toggleExpanded, selectFolder } =
    useAiFileAgentStore();

  return (
    <div className="border-b border-rule bg-accent-dim/40">
      <button
        type="button"
        onClick={toggleExpanded}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-accent-dim/60"
      >
        <span className="text-sm font-semibold text-accent">AI 文件助手</span>
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-muted" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted" />
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-3 pt-1">
          <Button
            type="button"
            size="sm"
            onClick={() => void selectFolder()}
            className="w-full gap-1 bg-accent text-xs font-semibold hover:bg-accent/90"
          >
            <Folder className="h-3.5 w-3.5" />
            {folderPath ? "更换工作文件夹" : "选择工作文件夹"}
          </Button>

          {folderPath && (
            <div className="mt-2 space-y-1.5">
              <p className="truncate text-[11px] text-muted" title={folderPath}>
                {folderPath}
              </p>
              <div className="max-h-[120px] overflow-y-auto rounded-md border border-rule bg-card p-1.5">
                {files.length === 0 ? (
                  <p className="px-1 py-2 text-[11px] text-muted">文件夹为空</p>
                ) : (
                  <ul className="space-y-0.5">
                    {files.map((f) => (
                      <li
                        key={f}
                        className="flex items-center gap-1.5 rounded px-1 py-1 text-[11px] text-ink hover:bg-bg2"
                        title={f}
                      >
                        <FileText className="h-3 w-3 shrink-0 text-muted" />
                        <span className="truncate">{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
