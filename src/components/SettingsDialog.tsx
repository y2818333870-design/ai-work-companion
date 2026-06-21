import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  X,
  Plus,
  Trash2,
  Pencil,
  Loader2,
  CheckCircle2,
  XCircle,
  Bell,
  Volume2,
  Power,
  Sun,
  Moon,
  Monitor,
  Info,
  Download,
  Upload,
  Folder,
  FolderPlus,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSettingsStore } from "@/stores/settingsStore";
import { useTaskStore } from "@/stores/taskStore";
import type { ModelConfig, ModelProvider, Theme, Project } from "@/types";
import { cn, uuid } from "@/lib/utils";
import { invoke } from "@/lib/tauri-commands";

const PROVIDERS: { value: ModelProvider; label: string }[] = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "custom", label: "自定义" },
];

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 设置弹窗：模型配置 + 通知偏好 */
export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const {
    apiConfigs,
    activeModelId,
    notifications,
    theme,
    saveApiConfig,
    removeApiConfig,
    setActiveModel,
    setNotifications,
    setTheme,
    testConnection,
    testingId,
  } = useSettingsStore();
  const {
    projects,
    createProject,
    updateProject,
    deleteProject,
    fetchTasks,
  } = useTaskStore();
  const [showAbout, setShowAbout] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // 表单状态
  const [formLabel, setFormLabel] = useState("");
  const [formProvider, setFormProvider] = useState<ModelProvider>("openai");
  const [formModel, setFormModel] = useState("");
  const [formApiKey, setFormApiKey] = useState("");
  const [formBaseUrl, setFormBaseUrl] = useState("");
  const [formTemperature, setFormTemperature] = useState<number>(0.7);

  // 项目表单
  const [projectName, setProjectName] = useState("");
  const [projectColor, setProjectColor] = useState("");
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);

  const startEdit = (config: ModelConfig) => {
    setEditingId(config.id);
    setShowAddForm(false);
    setFormLabel(config.label);
    setFormProvider(config.provider);
    setFormModel(config.model);
    setFormApiKey(config.apiKey);
    setFormBaseUrl(config.baseUrl ?? "");
    setFormTemperature(config.temperature ?? 0.7);
  };

  const startAdd = () => {
    setEditingId(null);
    setShowAddForm(true);
    setFormLabel("");
    setFormProvider("openai");
    setFormModel("");
    setFormApiKey("");
    setFormBaseUrl("");
    setFormTemperature(0.7);
  };

  const cancelForm = () => {
    setEditingId(null);
    setShowAddForm(false);
  };

  const handleSave = async () => {
    if (!formLabel.trim() || !formModel.trim()) return;
    const config: ModelConfig = {
      id: editingId ?? uuid(),
      label: formLabel.trim(),
      provider: formProvider,
      model: formModel.trim(),
      apiKey: formApiKey.trim(),
      baseUrl: formBaseUrl.trim() || undefined,
      temperature: formProvider === "deepseek" ? formTemperature : undefined,
    };
    await saveApiConfig(config);
    cancelForm();
  };

  const handleTest = async (config: ModelConfig) => {
    const result = await testConnection(config);
    return result.success;
  };

  const handleExport = async () => {
    try {
      const json = await invoke<string>("export_data");
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `awc-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("数据已导出");
    } catch (e) {
      toast.error("导出失败", { description: String(e) });
    }
  };

  const handleImport = async () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await invoke("import_data", { snapshotJson: text });
        await fetchTasks();
        toast.success("数据已导入");
      } catch (e) {
        toast.error("导入失败", { description: String(e) });
      }
    };
    input.click();
  };

  const resetProjectForm = () => {
    setProjectName("");
    setProjectColor("");
    setEditingProjectId(null);
  };

  const startEditProject = (project: Project) => {
    setEditingProjectId(project.id);
    setProjectName(project.name);
    setProjectColor(project.color ?? "");
  };

  const handleSaveProject = async () => {
    const name = projectName.trim();
    if (!name) return;
    const color = projectColor.trim() || undefined;
    if (editingProjectId) {
      await updateProject(editingProjectId, name, color);
    } else {
      await createProject(name, color);
    }
    resetProjectForm();
  };

  const handleDeleteProject = async (id: string) => {
    if (confirm("确定删除该项目？关联任务将变为未归属。")) {
      await deleteProject(id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="p-0 max-h-[80vh] overflow-hidden flex flex-col"
        style={{ width: 560, maxWidth: "90vw", borderRadius: 12 }}
        hideClose
      >
        {/* 头部 */}
        <DialogHeader className="px-5 py-4 border-b border-rule shrink-0">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-base">设置</DialogTitle>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg2 hover:text-ink"
              aria-label="关闭设置"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </DialogHeader>

        {/* 内容区（可滚动） */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* ===== AI 模型配置 ===== */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-ink">AI 模型配置</h3>
              {!showAddForm && !editingId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={startAdd}
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加模型
                </Button>
              )}
            </div>

            {/* 模型列表 */}
            <div className="space-y-2">
              {apiConfigs.length === 0 && !showAddForm && (
                <p className="rounded-md border border-dashed border-rule px-3 py-6 text-center text-xs text-muted">
                  暂无模型配置，点击「添加模型」开始
                </p>
              )}

              {apiConfigs.map((config) => (
                <ModelCard
                  key={config.id}
                  config={config}
                  isActive={config.id === activeModelId}
                  testing={testingId === config.id}
                  onActivate={() => setActiveModel(config.id)}
                  onEdit={() => startEdit(config)}
                  onDelete={() => removeApiConfig(config.id)}
                  onTest={() => handleTest(config)}
                />
              ))}
            </div>

            {/* 添加/编辑表单 */}
            {(showAddForm || editingId) && (
              <div className="mt-3 rounded-md border border-rule bg-bg2 p-3 space-y-3 animate-slide-down">
                <h4 className="text-xs font-semibold text-ink">
                  {editingId ? "编辑模型" : "添加新模型"}
                </h4>

                <div className="space-y-1.5">
                  <Label htmlFor="model-label" className="text-xs">
                    模型名称
                  </Label>
                  <Input
                    id="model-label"
                    value={formLabel}
                    onChange={(e) => setFormLabel(e.target.value)}
                    placeholder="如 GPT-4o、DeepSeek-V3"
                    className="h-8 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">供应商</Label>
                    <Select
                      value={formProvider}
                      onValueChange={(v) => setFormProvider(v as ModelProvider)}
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PROVIDERS.map((p) => (
                          <SelectItem key={p.value} value={p.value}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="model-model" className="text-xs">
                      模型 ID
                    </Label>
                    <Input
                      id="model-model"
                      value={formModel}
                      onChange={(e) => setFormModel(e.target.value)}
                      placeholder="如 gpt-4o-mini"
                      className="h-8 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="model-key" className="text-xs">
                    API Key
                  </Label>
                  <Input
                    id="model-key"
                    type="password"
                    value={formApiKey}
                    onChange={(e) => setFormApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="h-8 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="model-baseurl" className="text-xs">
                    API 地址（选填）
                  </Label>
                  <Input
                    id="model-baseurl"
                    value={formBaseUrl}
                    onChange={(e) => setFormBaseUrl(e.target.value)}
                    placeholder="https://api.example.com/v1"
                    className="h-8 text-sm font-mono"
                  />
                </div>

                {formProvider === "deepseek" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="model-temperature" className="text-xs">
                        采样温度（DeepSeek 专属）
                      </Label>
                      <span className="text-[11px] font-mono text-muted">
                        {formTemperature.toFixed(1)}
                      </span>
                    </div>
                    <input
                      id="model-temperature"
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      value={formTemperature}
                      onChange={(e) => setFormTemperature(parseFloat(e.target.value))}
                      className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-bg3 accent-accent"
                    />
                    <p className="text-[10px] text-muted">
                      越低越稳定，越高越创造性。建议文档处理用 0.3，创意生成用 1.0+
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={cancelForm}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    disabled={!formLabel.trim() || !formModel.trim()}
                  >
                    {editingId ? "保存" : "添加"}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* ===== 外观 ===== */}
          <section>
            <h3 className="text-sm font-semibold text-ink mb-3">外观</h3>
            <div className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-bg2 transition-colors">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 shrink-0 text-muted" />
              ) : theme === "light" ? (
                <Sun className="h-4 w-4 shrink-0 text-muted" />
              ) : (
                <Monitor className="h-4 w-4 shrink-0 text-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">主题</p>
                <p className="text-[11px] text-muted">切换应用浅色 / 深色 / 跟随系统</p>
              </div>
              <Select
                value={theme}
                onValueChange={(v) => setTheme(v as Theme)}
              >
                <SelectTrigger className="h-8 w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">浅色</SelectItem>
                  <SelectItem value="dark">深色</SelectItem>
                  <SelectItem value="system">跟随系统</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </section>

          {/* ===== 数据备份 ===== */}
          <section>
            <h3 className="text-sm font-semibold text-ink mb-3">数据备份</h3>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExport}
              >
                <Download className="h-3.5 w-3.5 mr-1" />
                导出数据
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleImport}
              >
                <Upload className="h-3.5 w-3.5 mr-1" />
                导入数据
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted">
              导出将下载包含所有任务与对话的 JSON 备份文件。
            </p>
          </section>

          {/* ===== 项目管理 ===== */}
          <section>
            <h3 className="text-sm font-semibold text-ink mb-3">项目</h3>
            <div className="space-y-2">
              {projects.length === 0 && (
                <p className="text-xs text-muted">暂无项目</p>
              )}
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-rule bg-card px-2 py-1.5"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Folder
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: p.color || "currentColor" }}
                    />
                    <span className="truncate text-sm text-ink">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => startEditProject(p)}
                      className="h-7 px-1.5 text-xs"
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteProject(p.id)}
                      className="h-7 px-1.5 text-xs text-muted hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 flex-1">
                  <Input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder={editingProjectId ? "编辑项目名称" : "新项目名称"}
                    className="h-8 text-sm flex-1"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveProject();
                    }}
                  />
                  <Input
                    value={projectColor}
                    onChange={(e) => setProjectColor(e.target.value)}
                    placeholder="颜色 hex"
                    className="h-8 text-sm w-28"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveProject();
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!projectName.trim()}
                  onClick={handleSaveProject}
                  className="h-8 px-2"
                >
                  {editingProjectId ? "保存" : <FolderPlus className="h-3.5 w-3.5" />}
                </Button>
                {editingProjectId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetProjectForm}
                    className="h-8 px-2"
                  >
                    取消
                  </Button>
                )}
              </div>
            </div>
          </section>

          {/* ===== 通知与启动 ===== */}
          <section>
            <h3 className="text-sm font-semibold text-ink mb-3">通知与启动</h3>
            <div className="space-y-1">
              <ToggleRow
                icon={Bell}
                label="弹窗通知"
                description="任务提醒与重要事件弹窗"
                checked={notifications.popup}
                onChange={(v) => setNotifications({ popup: v })}
              />
              <ToggleRow
                icon={Volume2}
                label="提示音"
                description="操作反馈与通知提示音"
                checked={notifications.sound}
                onChange={(v) => setNotifications({ sound: v })}
              />
              <ToggleRow
                icon={Power}
                label="开机自启动"
                description="系统开机时自动启动应用"
                checked={notifications.autoStart}
                onChange={(v) => setNotifications({ autoStart: v })}
              />
            </div>
          </section>
        </div>

        {/* 底部 */}
        <div className="shrink-0 border-t border-rule px-5 py-2.5 flex items-center justify-between">
          <span className="text-[11px] text-muted">AI 工作伴侣 v0.1.0</span>
          <button
            type="button"
            className="text-[11px] text-accent hover:underline"
            onClick={() => setShowAbout(true)}
          >
            关于
          </button>
        </div>
      </DialogContent>

      {/* 关于弹窗 */}
      <Dialog open={showAbout} onOpenChange={setShowAbout}>
        <DialogContent
          className="p-0 max-w-sm"
          style={{ borderRadius: 12 }}
          hideClose
        >
          <DialogHeader className="px-5 py-4 border-b border-rule">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-base flex items-center gap-2">
                <Info className="h-4 w-4 text-accent" />
                关于 AI 工作伴侣
              </DialogTitle>
              <button
                type="button"
                onClick={() => setShowAbout(false)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg2 hover:text-ink"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </DialogHeader>
          <div className="px-5 py-4 space-y-3 text-sm text-ink">
            <p>
              <span className="text-muted">版本：</span>v0.1.0
            </p>
            <p>
              <span className="text-muted">作者：</span>AIWorkCompanion
            </p>
            <p>
              <span className="text-muted">技术栈：</span>Tauri 2.0 + React + Rust + SQLite
            </p>
            <p className="text-xs text-muted leading-relaxed">
              基于本地 SQLite 存储任务与对话数据，支持 OpenAI / DeepSeek / 通义千问等
              OpenAI 兼容接口。所有 API Key 均经 AES-256-GCM 加密后保存。
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

/* ============================================================
 * 模型配置卡片
 * ========================================================== */
interface ModelCardProps {
  config: ModelConfig;
  isActive: boolean;
  testing: boolean;
  onActivate: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onTest: () => Promise<boolean>;
}

function ModelCard({
  config,
  isActive,
  testing,
  onActivate,
  onEdit,
  onDelete,
  onTest,
}: ModelCardProps) {
  const [testResult, setTestResult] = useState<"success" | "fail" | null>(null);

  // 测试完成后显示结果 3 秒
  useEffect(() => {
    if (testing) {
      setTestResult(null);
    }
  }, [testing]);

  const handleTest = async () => {
    const success = await onTest();
    setTestResult(success ? "success" : "fail");
  };

  const maskedKey = config.apiKey
    ? `${config.apiKey.slice(0, 6)}${"•".repeat(Math.max(0, config.apiKey.length - 10))}${config.apiKey.slice(-4)}`
    : "未配置";

  return (
    <div
      className={cn(
        "rounded-md border bg-card p-3 transition-colors",
        isActive ? "border-accent bg-accent-dim" : "border-rule",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-ink">
              {config.label}
            </p>
            {isActive && (
              <span className="shrink-0 rounded-xs bg-accent px-1.5 py-0.5 text-[10px] text-white">
                当前
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            {PROVIDERS.find((p) => p.value === config.provider)?.label} · {config.model}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-muted">
            {maskedKey}
          </p>
        </div>
      </div>

      {/* 操作按钮 */}
      <div className="mt-2 flex items-center gap-1">
        {!isActive && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onActivate}
            className="h-7 px-2 text-xs"
          >
            启用
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleTest}
          disabled={testing}
          className="h-7 px-2 text-xs"
        >
          {testing ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : testResult === "success" ? (
            <CheckCircle2 className="h-3 w-3 text-success" />
          ) : testResult === "fail" ? (
            <XCircle className="h-3 w-3 text-danger" />
          ) : null}
          测试
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onEdit}
          className="h-7 px-2 text-xs"
        >
          <Pencil className="h-3 w-3" />
          编辑
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="h-7 px-2 text-xs text-muted hover:text-danger"
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
}

/* ============================================================
 * 通知开关行
 * ========================================================== */
interface ToggleRowProps {
  icon: typeof Bell;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}

function ToggleRow({
  icon: Icon,
  label,
  description,
  checked,
  onChange,
}: ToggleRowProps) {
  return (
    <div className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-bg2 transition-colors">
      <Icon className="h-4 w-4 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="text-[11px] text-muted">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
