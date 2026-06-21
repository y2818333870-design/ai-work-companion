import { useState, useRef, useEffect } from "react";
import { Settings, Check, ChevronDown, Loader2, Wand2 } from "lucide-react";
import { useSettingsStore } from "@/stores/settingsStore";
import { useChatStore } from "@/stores/chatStore";
import type { ModelConfig, ModelProvider } from "@/types";
import { cn, basename } from "@/lib/utils";

const PROVIDER_LABEL: Record<ModelProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  custom: "自定义",
};

/** API 状态灯类型 */
type ApiStatus = "connected" | "disconnected" | "testing";

interface RightToolbarProps {
  onOpenSettings: () => void;
}

/** 右侧顶部工具栏：模型选择器 + API状态灯 + 设置按钮 */
export function RightToolbar({ onOpenSettings }: RightToolbarProps) {
  const apiConfigs = useSettingsStore((s) => s.apiConfigs);
  const activeModelId = useSettingsStore((s) => s.activeModelId);
  const setActiveModel = useSettingsStore((s) => s.setActiveModel);
  const testingId = useSettingsStore((s) => s.testingId);
  const activeFilePath = useChatStore(
    (s) => s.currentFileContext?.activeFilePath,
  );

  const activeModel = apiConfigs.find((m) => m.id === activeModelId) ?? null;

  // API 状态：测试中=黄，已配置且有Key=绿，否则=红
  const apiStatus: ApiStatus = testingId
    ? "testing"
    : activeModel && activeModel.apiKey && activeModel.apiKey.trim().length >= 6
      ? "connected"
      : "disconnected";

  const statusColor = {
    connected: "bg-success",
    disconnected: "bg-danger",
    testing: "bg-warning",
  }[apiStatus];

  const statusText = {
    connected: "已连接",
    disconnected: "未配置或连接失败",
    testing: "正在测试",
  }[apiStatus];

  const handleAiProcessFile = () => {
    if (!activeFilePath) return;
    window.dispatchEvent(
      new CustomEvent("awc:ai-process-file", {
        detail: {
          filePath: activeFilePath,
          fileName: basename(activeFilePath),
        },
      }),
    );
  };

  return (
    <header
      className="flex h-[52px] shrink-0 items-center gap-4 border-b border-rule bg-card px-4"
      aria-label="工具栏"
    >
      {/* 模型选择器 */}
      <ModelDropdown
        models={apiConfigs}
        activeModelId={activeModelId}
        onChange={setActiveModel}
      />

      {/* API 状态灯 */}
      <div className="flex items-center gap-1.5" title={statusText}>
        <span
          className={cn(
            "h-2.5 w-2.5 rounded-full",
            statusColor,
            apiStatus === "testing" && "animate-pulse",
          )}
          role="status"
          aria-label={`API 状态：${statusText}`}
        />
        {testingId && (
          <Loader2 className="h-3 w-3 animate-spin text-warning" />
        )}
      </div>

      {/* AI 处理当前文件按钮 */}
      {activeFilePath && (
        <button
          type="button"
          onClick={handleAiProcessFile}
          className="flex items-center gap-1.5 rounded-md bg-accent-dim px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/10"
          title={`AI 处理：${basename(activeFilePath)}`}
        >
          <Wand2 className="h-3.5 w-3.5" />
          <span className="max-w-[120px] truncate">
            AI 处理 {basename(activeFilePath)}
          </span>
        </button>
      )}

      {/* 右侧设置按钮 */}
      <div className="ml-auto">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-bg2 hover:text-ink"
          aria-label="打开设置"
          title="设置"
        >
          <Settings className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

/* ============================================================
 * 模型下拉选择器（自定义实现，宽度 200px）
 * ========================================================== */
interface ModelDropdownProps {
  models: ModelConfig[];
  activeModelId: string | null;
  onChange: (id: string) => void;
}

function ModelDropdown({
  models,
  activeModelId,
  onChange,
}: ModelDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const active = models.find((m) => m.id === activeModelId) ?? null;

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={ref} className="relative" style={{ width: 200 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={models.length === 0}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-rule bg-card px-3 text-sm transition-colors",
          "hover:border-accent focus:outline-none focus:ring-2 focus:ring-ring",
          "disabled:cursor-not-allowed disabled:opacity-60",
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="选择 AI 模型"
      >
        <span className={cn("truncate", active ? "text-ink" : "text-muted")}>
          {active ? active.label : "暂无模型配置"}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-rule bg-card py-1 shadow-lg animate-scale-in"
        >
          {models.map((m) => (
            <li key={m.id} role="option" aria-selected={m.id === activeModelId}>
              <button
                type="button"
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-bg2",
                  m.id === activeModelId && "bg-accent-dim",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">
                    {m.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted">
                    {PROVIDER_LABEL[m.provider]} · {m.model}
                  </span>
                </span>
                {m.id === activeModelId && (
                  <Check className="h-4 w-4 shrink-0 text-accent" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
