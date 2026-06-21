import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Sparkles,
  Send,
  Square,
  Plus,
  Unlink,
  MessageSquare,
  AlertCircle,
  FileText,
  Check,
  Wand2,
  X,
  CheckCircle2,
  XCircle,
  Wrench,
  Lightbulb,
  FileSpreadsheet,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useChatStore } from "@/stores/chatStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useTaskStore } from "@/stores/taskStore";
import { AIFileProgress } from "./AIFileProgress";
import { ToolCallApprovalDialog, getToolDisplayName } from "./ToolCallApprovalDialog";
import type { ChatMessage as ChatMessageType, ToolResult } from "@/types";
import { cn, formatTime, basename } from "@/lib/utils";
import { invoke } from "@/lib/tauri-commands";
import { toast } from "sonner";

interface AIChatAreaProps {
  /** 区域高度（px），未指定时使用 flex-1 占满剩余空间 */
  height?: number;
  /** 点击跳转设置回调（未配置API时） */
  onOpenSettings: () => void;
}

const QUICK_PROMPTS = [
  { label: "总结这份文件", text: "请总结这份文件的核心内容" },
  { label: "找出错误并修正", text: "请检查这份文件中的错误并给出修正版本" },
  { label: "续写/补充内容", text: "请为这份文件续写或补充内容" },
  { label: "生成表格数据", text: "请根据需求生成表格数据" },
  { label: "优化表达方式", text: "请优化这份文件的表达方式" },
];

/** 右下 AI 对话区 */
export function AIChatArea({ height, onOpenSettings }: AIChatAreaProps) {
  const {
    conversations,
    activeConversationId,
    isStreaming,
    sendMessage,
    stopStreaming,
    newConversation,
    setContextTask,
    contextTaskId,
    currentFileContext,
    pendingEdit,
    setPendingEdit,
    applyPendingEdit,
    pendingToolApproval,
    approveToolCall,
    rejectToolCall,
  } = useChatStore();

  const { apiConfigs, activeModelId } = useSettingsStore();
  const tasks = useTaskStore((s) => s.tasks);
  const completedTasks = useTaskStore((s) => s.completedTasks);
  const selectedTaskId = useTaskStore((s) => s.selectedTaskId);

  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const active = conversations.find((c) => c.id === activeConversationId) ?? null;
  const messages = useMemo(() => active?.messages ?? [], [active?.messages]);

  // 上下文任务：优先取对话自身的 contextTaskId，回退到全局选中的任务
  const contextTaskIdResolved = active?.contextTaskId ?? contextTaskId ?? selectedTaskId;
  const contextTask =
    [...tasks, ...completedTasks].find((t) => t.id === contextTaskIdResolved) ?? null;

  const hasActiveModel = Boolean(activeModelId);
  const activeModel = apiConfigs.find((m) => m.id === activeModelId);
  const apiReady = Boolean(
    activeModel && activeModel.apiKey && activeModel.apiKey.trim().length >= 6,
  );
  const lastMessageContent = messages[messages.length - 1]?.content;

  // 新消息自动滚到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, lastMessageContent]);

  // 监听文件 AI 处理事件（由 FilePreviewArea 触发）
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { filePath: string; fileName: string };
      if (!detail) return;
      const prompt = `请处理文件「${detail.fileName}」，基于当前任务上下文给出处理后的内容。`;
      setInput(prompt);
    };
    window.addEventListener("awc:ai-process-file", handler);
    return () => window.removeEventListener("awc:ai-process-file", handler);
  }, []);

  const generatePendingEdit = useCallback(
    async (aiContent: string) => {
      if (!currentFileContext?.activeFilePath) return;
      try {
        const original = await invoke<{ content: string; isBinary: boolean }>(
          "read_file_content",
          {
            filePath: currentFileContext.activeFilePath,
          },
        );
        if (original.isBinary) return;
        let newContent = aiContent;
        // 尝试提取代码块内容
        const codeBlock = /^```(?:\w+)?\n([\s\S]*?)```$/.exec(aiContent);
        if (codeBlock) {
          newContent = codeBlock[1].trim();
        }
        setPendingEdit({
          filePath: currentFileContext.activeFilePath,
          originalContent: original.content,
          newContent,
        });
      } catch (e) {
        console.error("生成待应用修改失败", e);
        toast.error("无法生成文件修改", {
          description: String(e),
        });
      }
    },
    [currentFileContext?.activeFilePath, setPendingEdit],
  );

  // 监听 AI 回复，尝试识别可直接写入文件的内容并生成 pendingEdit
  useEffect(() => {
    if (isStreaming || messages.length === 0) return;
    const lastAssistant = messages[messages.length - 1];
    if (lastAssistant?.role !== "assistant" || lastAssistant.error) return;
    if (pendingEdit) return;
    if (!currentFileContext?.activeFilePath) return;

    const content = lastAssistant.content.trim();
    // 简单启发式：仅当被代码块完整包裹时，才视为可应用修改
    const looksLikeFileContent = /^```[\s\S]*?```$/.test(content);

    if (looksLikeFileContent) {
      void generatePendingEdit(content);
    }
  }, [
    isStreaming,
    messages,
    lastMessageContent,
    pendingEdit,
    currentFileContext?.activeFilePath,
    generatePendingEdit,
  ]);

  const handleSend = () => {
    const text = input.trim();
    if (!text || isStreaming) return;
    if (!apiReady) {
      onOpenSettings();
      return;
    }
    setInput("");
    void sendMessage(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // 自适应输入框高度
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }
  };

  const handleQuickPrompt = (text: string) => {
    if (!apiReady) {
      onOpenSettings();
      return;
    }
    void sendMessage(text);
  };

  const contextFileCount = currentFileContext?.filePaths.length ?? 0;

  return (
    <section
      className={cn("flex flex-col bg-bg overflow-hidden", height === undefined && "flex-1")}
      style={height !== undefined ? { height } : undefined}
      aria-label="AI 对话区"
    >
      {/* 对话头部 */}
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-rule bg-card px-3">
        <div className="flex h-5 w-5 items-center justify-center rounded-full bg-accent2-dim text-accent2">
          <Sparkles className="h-3 w-3" />
        </div>
        <div className="min-w-0 flex-1">
          {contextTask ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-muted">当前关联任务：</span>
              <span className="truncate text-xs font-medium text-ink">
                {contextTask.title}
              </span>
              <span className="ml-1 shrink-0 text-[10px] text-muted">
                （{contextTask.boundFiles.length} 个绑定文件）
              </span>
              <button
                type="button"
                onClick={() => setContextTask(null)}
                className="flex h-4 w-4 items-center justify-center rounded text-muted hover:text-destructive"
                aria-label="取消关联任务"
                title="取消关联"
              >
                <Unlink className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-muted">
              未关联任务（在左侧选择任务以关联上下文）
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={newConversation}
          className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-bg2 hover:text-ink"
          aria-label="新建对话"
          title="新建对话"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 文件上下文提示条 */}
      {contextFileCount > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-rule bg-accent-dim px-3">
          <FileText className="h-3 w-3 text-accent" />
          <span className="truncate text-[11px] text-ink">
            当前上下文：任务《{contextTask?.title ?? "未命名"}》+ {contextFileCount} 个关联文件
            {currentFileContext?.activeFilePath && (
              <span className="ml-1 text-muted">
                · 激活：{basename(currentFileContext.activeFilePath)}
              </span>
            )}
          </span>
        </div>
      )}

      {/* 快捷指令 */}
      {contextFileCount > 0 && !isStreaming && (
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-rule bg-bg2 px-2 py-1.5">
          {QUICK_PROMPTS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => handleQuickPrompt(p.text)}
              className="shrink-0 rounded-full border border-rule bg-card px-2.5 py-1 text-[10px] text-muted transition-colors hover:border-accent hover:text-accent"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center px-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent2-dim text-accent2">
              <MessageSquare className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-ink">开始与 AI 对话</p>
              <p className="mt-1 text-xs text-muted">
                {apiReady
                  ? "输入你的问题，AI 会基于任务上下文给出建议"
                  : "请先在设置中配置 API 密钥"}
              </p>
            </div>
            {apiReady && (
              <div className="w-full max-w-sm rounded-lg border border-rule bg-card p-4 text-left shadow-sm">
                <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-ink">
                  <Wrench className="h-3.5 w-3.5 text-accent" />
                  AI 可以帮你做这些
                </div>
                <ul className="space-y-2 text-xs text-muted">
                  <li className="flex items-center gap-2">
                    <FileText className="h-3.5 w-3.5 text-accent2" />
                    读取文件内容
                  </li>
                  <li className="flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-accent2" />
                    创建 Excel 文件
                  </li>
                  <li className="flex items-center gap-2">
                    <Pencil className="h-3.5 w-3.5 text-accent2" />
                    修改 Excel 单元格
                  </li>
                  <li className="flex items-center gap-2">
                    <FileText className="h-3.5 w-3.5 text-accent2" />
                    写入/修改文本文件
                  </li>
                  <li className="flex items-center gap-2">
                    <Lightbulb className="h-3.5 w-3.5 text-accent2" />
                    分析关联文件并生成摘要
                  </li>
                </ul>
                <p className="mt-3 border-t border-rule pt-2.5 text-[11px] text-muted">
                  直接告诉 AI 你想做什么，它会帮你执行。
                </p>
              </div>
            )}
          </div>
        ) : (
          <ul className="space-y-3">
            {messages.map((m) => (
              <li key={m.id}>
                <ChatBubble message={m} />
              </li>
            ))}
            <div ref={messagesEndRef} />
          </ul>
        )}
      </div>

      {/* 待应用修改提示条 */}
      {pendingEdit && (
        <div className="shrink-0 border-t border-rule bg-accent-dim px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-ink">
                <Wand2 className="inline h-3 w-3 mr-1 text-accent" />
                AI 已生成可写入{basename(pendingEdit.filePath)}的修改
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => void applyPendingEdit()}
              >
                <Check className="h-3 w-3 mr-1" />
                应用修改
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-1.5 text-xs"
                onClick={() => setPendingEdit(null)}
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* AI 文件任务执行进度 */}
      <AIFileProgress />

      {/* 工具调用审批弹窗 */}
      <ToolCallApprovalDialog
        toolCall={pendingToolApproval}
        open={pendingToolApproval !== null}
        onApprove={(args) => void approveToolCall(args)}
        onReject={() => void rejectToolCall()}
      />

      {/* 输入区 */}
      <div className="shrink-0 border-t border-rule bg-card p-2.5">
        {apiReady && !isStreaming && (
          <p className="mb-1.5 px-1 text-[11px] text-muted">
            AI 可以帮你创建文件、修改 Excel、读取文档。直接用自然语言描述需求即可。
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={
              !hasActiveModel
                ? "请先在设置中配置 API 密钥"
                : isStreaming
                  ? "AI 正在思考..."
                  : "输入问题，按 Enter 发送..."
            }
            rows={1}
            className="min-h-[48px] max-h-[120px] resize-none text-sm"
            disabled={!hasActiveModel || isStreaming}
            onClick={() => !apiReady && hasActiveModel && onOpenSettings()}
          />
          {isStreaming ? (
            <Button
              variant="destructive"
              size="icon"
              onClick={() => stopStreaming()}
              aria-label="停止生成"
              title="停止生成"
              className="h-9 w-9 shrink-0 rounded-md"
            >
              <Square className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              onClick={handleSend}
              disabled={!hasActiveModel || !input.trim()}
              aria-label="发送"
              title="发送"
              className="h-9 w-9 shrink-0 rounded-full"
            >
              <Send className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * 消息气泡
 * ========================================================== */
function ChatBubble({ message }: { message: ChatMessageType }) {
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";
  const hasToolContent =
    (message.toolCalls && message.toolCalls.length > 0) ||
    (message.toolResults && message.toolResults.length > 0);

  return (
    <div
      className={cn(
        "flex w-full gap-2 animate-chat-in",
        isUser ? "flex-row-reverse" : "flex-row",
      )}
    >
      {/* 头像：仅 AI 显示 */}
      {isAssistant && (
        <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent2-dim text-accent2">
          <Sparkles className="h-2.5 w-2.5" />
        </div>
      )}

      {/* 气泡 */}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-1.5",
          isUser ? "items-end" : "items-start",
        )}
        style={{ maxWidth: isUser ? "70%" : "85%" }}
      >
        <div
          className={cn(
            "whitespace-pre-wrap break-words px-3 py-2 text-sm leading-relaxed",
            isUser ? "bg-accent text-white" : "bg-bg2 text-ink",
          )}
          style={{
            borderRadius: isUser
              ? "12px 12px 2px 12px"
              : "12px 12px 12px 2px",
          }}
        >
          {message.content}
          {isAssistant && message.streaming && (
            <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 animate-blink bg-accent2 align-middle" />
          )}
          {message.error && (
            <span className="mt-1 flex items-center gap-1 text-xs text-destructive">
              <AlertCircle className="h-3 w-3" />
              {message.error}
            </span>
          )}
        </div>

        {isAssistant && hasToolContent && (
          <div className="flex w-full min-w-0 flex-col gap-1.5">
            {message.toolCalls?.map((tc) => (
              <ToolCallCard key={tc.id} toolCall={tc} />
            ))}
            {message.toolResults?.map((tr) => (
              <ToolResultCard key={tr.toolCallId} toolResult={tr} />
            ))}
          </div>
        )}

        <span
          className={cn(
            "px-1 text-[10px] text-muted",
            isUser ? "text-right" : "text-left",
          )}
        >
          {formatTime(message.createdAt)}
        </span>
      </div>
    </div>
  );
}

function ToolCallCard({ toolCall }: { toolCall: { id: string; name: string; arguments: Record<string, unknown> | string | unknown } }) {
  const rawArgs = toolCall.arguments;
  const args =
    rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : null;
  const argEntries = args ? Object.entries(args) : [];

  return (
    <div className="relative overflow-hidden rounded-lg border border-rule bg-card p-3 shadow-sm">
      <div className="absolute left-0 top-0 bottom-0 w-1 bg-accent2" />
      <div className="flex items-center gap-2 pl-2">
        <Wrench className="h-3.5 w-3.5 text-accent2" />
        <span className="text-xs font-medium text-ink">
          AI 想要调用：{getToolDisplayName(toolCall.name)}
        </span>
      </div>
      <div className="mt-2 pl-2 text-[11px] text-muted">
        {argEntries.length > 0 ? (
          <ul className="space-y-0.5">
            {argEntries.map(([key, value]) => (
              <li key={key} className="flex gap-1.5">
                <span className="shrink-0">{key}:</span>
                <span className="min-w-0 break-all font-mono text-ink">
                  {typeof value === "object"
                    ? JSON.stringify(value)
                    : String(value)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="font-mono">
            {rawArgs === undefined || rawArgs === null
              ? "（无参数）"
              : typeof rawArgs === "string"
                ? rawArgs || "（空字符串）"
                : JSON.stringify(rawArgs)}
          </p>
        )}
      </div>
    </div>
  );
}

function ToolResultCard({ toolResult }: { toolResult: ToolResult }) {
  const isSuccess = toolResult.success;
  return (
    <div className="relative overflow-hidden rounded-lg border border-rule bg-card p-3 shadow-sm">
      <div
        className={cn(
          "absolute left-0 top-0 bottom-0 w-1",
          isSuccess ? "bg-success" : "bg-destructive",
        )}
      />
      <div className="flex items-start gap-2 pl-2">
        {isSuccess ? (
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
        ) : (
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-ink">
            {getToolDisplayName(toolResult.name)}
            {isSuccess ? " 执行成功" : " 执行失败"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {toolResult.content}
          </p>
        </div>
      </div>
    </div>
  );
}
