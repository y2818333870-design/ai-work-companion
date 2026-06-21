import { create } from "zustand";
import { toast } from "sonner";
import type { Conversation, ChatMessage, ToolCall, ToolResult } from "@/types";
import { invoke, listen } from "@/lib/tauri-commands";
import { uuid } from "@/lib/utils";
import type { UnlistenFn } from "@/lib/tauri-commands";

/** 当前文件上下文 */
export interface CurrentFileContext {
  taskId: string;
  filePaths: string[];
  activeFilePath: string | null;
}

/** 待应用的 AI 文件修改 */
export interface PendingEdit {
  filePath: string;
  originalContent: string;
  newContent: string;
}

interface ChatStore {
  conversations: Conversation[];
  activeConversationId: string | null;
  contextTaskId: string | null;
  isStreaming: boolean;
  isOpen: boolean;
  initialized: boolean;
  /** 当前文件上下文 */
  currentFileContext: CurrentFileContext | null;
  /** 待应用的文件修改 */
  pendingEdit: PendingEdit | null;
  /** 待审批的工具调用 */
  pendingToolApproval: ToolCall | null;
  /** 待审批工具调用所属的会话 ID（避免切换会话后使用错误的 ID） */
  pendingToolApprovalConversationId: string | null;
  /** 工具调用历史记录 */
  toolCallHistory: ToolResult[];

  init: () => Promise<void>;
  dispose: () => void;
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  newConversation: () => void;
  setActiveConversation: (id: string) => void;
  setContextTask: (taskId: string | null) => void;
  setCurrentFileContext: (ctx: CurrentFileContext | null) => void;
  setActiveFilePath: (path: string | null) => void;
  clearCurrentFileContext: () => void;
  setPendingEdit: (edit: PendingEdit | null) => void;
  applyPendingEdit: () => Promise<boolean>;
  sendMessage: (content: string) => Promise<void>;
  stopStreaming: () => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  getActive: () => Conversation | null;
  approveToolCall: (editedArguments?: Record<string, unknown>) => Promise<void>;
  rejectToolCall: () => Promise<void>;
}

let unlistenChunk: UnlistenFn | null = null;
let unlistenDone: UnlistenFn | null = null;
let unlistenToolCall: UnlistenFn | null = null;
let unlistenToolResult: UnlistenFn | null = null;

function cleanupToolListeners() {
  if (unlistenToolCall) {
    unlistenToolCall();
    unlistenToolCall = null;
  }
  if (unlistenToolResult) {
    unlistenToolResult();
    unlistenToolResult = null;
  }
}

function persist(conversations: Conversation[]) {
  void invoke("save_conversations", { conversations }).catch((e) => {
    console.error("保存对话失败", e);
    toast.error("保存对话失败", { description: String(e) });
  });
}

function newConv(): Conversation {
  const now = new Date().toISOString();
  return {
    id: uuid(),
    title: "新对话",
    messages: [],
    contextTaskId: null,
    createdAt: now,
    updatedAt: now,
  };
}

export const useChatStore = create<ChatStore>((set, get) => ({
  conversations: [],
  activeConversationId: null,
  contextTaskId: null,
  isStreaming: false,
  isOpen: false,
  initialized: false,
  currentFileContext: null,
  pendingEdit: null,
  pendingToolApproval: null,
  pendingToolApprovalConversationId: null,
  toolCallHistory: [],

  init: async () => {
    if (get().initialized) return;
    set({ initialized: true });

    // 加载历史会话（默认前 50 条，支持分页）
    try {
      const list = await invoke<Conversation[]>("get_conversations", {
        limit: 50,
        offset: 0,
      });
      set({ conversations: list });
    } catch (e) {
      console.error("加载对话历史失败", e);
    }

    // 监听流式 chunk
    unlistenChunk = await listen<{ conversationId: string; delta: string }>(
      "chat-chunk",
      (payload) => {
        set((s) => ({
          conversations: s.conversations.map((c) => {
            if (c.id !== payload.conversationId) return c;
            const messages = c.messages.map((m) =>
              m.streaming ? { ...m, content: m.content + payload.delta } : m,
            );
            return { ...c, messages, updatedAt: new Date().toISOString() };
          }),
        }));
      },
    );

    // 监听生成完成
    unlistenDone = await listen<{ conversationId: string; error?: string }>(
      "chat-done",
      (payload) => {
        set((s) => ({
          isStreaming: false,
          conversations: s.conversations.map((c) => {
            if (c.id !== payload.conversationId) return c;
            const messages = c.messages.map((m) =>
              m.streaming
                ? {
                    ...m,
                    streaming: false,
                    error: payload.error,
                  }
                : m,
            );
            return { ...c, messages };
          }),
        }));
        if (payload.error && payload.error !== "aborted") {
          toast.error("AI 回复中断", { description: payload.error });
        }
        persist(get().conversations);
      },
    );
  },

  setOpen: (open) => set({ isOpen: open }),
  toggleOpen: () => set((s) => ({ isOpen: !s.isOpen })),

  dispose: () => {
    if (unlistenChunk) {
      unlistenChunk();
      unlistenChunk = null;
    }
    if (unlistenDone) {
      unlistenDone();
      unlistenDone = null;
    }
    cleanupToolListeners();
  },

  newConversation: () => {
    const conv = newConv();
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
      isOpen: true,
    }));
    persist(get().conversations);
  },

  setActiveConversation: (id) => {
    if (get().activeConversationId !== id) {
      cleanupToolListeners();
    }
    set({ activeConversationId: id, isOpen: true });
  },

  setContextTask: (taskId) => {
    set({ contextTaskId: taskId });
    // 同步到当前会话
    const activeId = get().activeConversationId;
    if (activeId) {
      set((s) => ({
        conversations: s.conversations.map((c) =>
          c.id === activeId ? { ...c, contextTaskId: taskId } : c,
        ),
      }));
      persist(get().conversations);
    }
  },

  setCurrentFileContext: (ctx) => {
    set({ currentFileContext: ctx });
  },

  setActiveFilePath: (path) => {
    set((s) => ({
      currentFileContext: s.currentFileContext
        ? { ...s.currentFileContext, activeFilePath: path }
        : null,
    }));
  },

  clearCurrentFileContext: () => {
    set({ currentFileContext: null });
  },

  setPendingEdit: (edit) => {
    set({ pendingEdit: edit });
  },

  applyPendingEdit: async () => {
    const edit = get().pendingEdit;
    if (!edit) return false;
    try {
      await invoke("write_file_content", {
        filePath: edit.filePath,
        content: edit.newContent,
        createBackup: true,
      });
      set({ pendingEdit: null });
      toast.success("已应用修改", { description: edit.filePath });
      return true;
    } catch (e) {
      toast.error("应用修改失败", { description: String(e) });
      return false;
    }
  },

  approveToolCall: async (editedArguments?: Record<string, unknown>) => {
    const pending = get().pendingToolApproval;
    const conversationId = get().pendingToolApprovalConversationId;
    if (!pending || !conversationId) return;
    try {
      const payload: Record<string, unknown> = {
        toolCallId: pending.id,
        conversationId,
      };
      if (editedArguments) {
        payload.arguments = editedArguments;
      }
      const result = await invoke<{ success: boolean; message: string }>(
        "approve_tool_call",
        payload,
      );
      set({
        pendingToolApproval: null,
        pendingToolApprovalConversationId: null,
      });
      set((s) => ({
        toolCallHistory: [
          ...s.toolCallHistory,
          {
            toolCallId: pending.id,
            name: pending.name,
            content: result.message,
            success: result.success,
          },
        ],
      }));
    } catch (e) {
      toast.error("允许工具调用失败", { description: String(e) });
    }
  },

  rejectToolCall: async () => {
    const pending = get().pendingToolApproval;
    const conversationId = get().pendingToolApprovalConversationId;
    if (!pending || !conversationId) return;
    try {
      const result = await invoke<{ success: boolean; message: string }>(
        "reject_tool_call",
        { toolCallId: pending.id, conversationId },
      );
      set({
        pendingToolApproval: null,
        pendingToolApprovalConversationId: null,
      });
      set((s) => ({
        toolCallHistory: [
          ...s.toolCallHistory,
          {
            toolCallId: pending.id,
            name: pending.name,
            content: result.message,
            success: result.success,
          },
        ],
      }));
    } catch (e) {
      toast.error("拒绝工具调用失败", { description: String(e) });
    }
  },

  sendMessage: async (content) => {
    const text = content.trim();
    if (!text || get().isStreaming) return;

    // 确保有活跃会话
    let activeId = get().activeConversationId;
    if (!activeId) {
      const conv = newConv();
      activeId = conv.id;
      set((s) => ({
        conversations: [conv, ...s.conversations],
        activeConversationId: conv.id,
      }));
    }

    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: uuid(),
      role: "user",
      content: text,
      createdAt: now,
    };
    const assistantMsg: ChatMessage = {
      id: uuid(),
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
      streaming: true,
    };

    set((s) => ({
      isStreaming: true,
      conversations: s.conversations.map((c) => {
        if (c.id !== activeId) return c;
        const messages = [...c.messages, userMsg, assistantMsg];
        const title =
          c.messages.length === 0 ? text.slice(0, 24) : c.title;
        return {
          ...c,
          title,
          messages,
          contextTaskId: get().contextTaskId,
          updatedAt: now,
        };
      }),
    }));

    const active = get().conversations.find((c) => c.id === activeId);
    if (!active) return;

    const fileCtx = get().currentFileContext;

    // 切换会话或新流开始时，清理旧的工具调用监听
    cleanupToolListeners();

    // 监听当前会话的工具调用请求
    unlistenToolCall = await listen<ToolCall>(
      "chat_tool_call_" + active.id,
      (payload) => {
        set({
          pendingToolApproval: payload,
          pendingToolApprovalConversationId: active.id,
        });
        set((s) => ({
          conversations: s.conversations.map((c) => {
            if (c.id !== active.id) return c;
            const lastAssistantIndex = [...c.messages]
              .reverse()
              .findIndex((m) => m.role === "assistant");
            const targetIndex =
              lastAssistantIndex >= 0
                ? c.messages.length - 1 - lastAssistantIndex
                : -1;
            if (targetIndex < 0) return c;
            const messages = c.messages.map((m, idx) => {
              if (idx !== targetIndex) return m;
              return {
                ...m,
                toolCalls: [...(m.toolCalls ?? []), payload],
              };
            });
            return { ...c, messages };
          }),
        }));
      },
    );

    // 监听当前会话的工具调用结果
    unlistenToolResult = await listen<ToolResult>(
      "chat_tool_result_" + active.id,
      (payload) => {
        set((s) => ({
          toolCallHistory: [...s.toolCallHistory, payload],
          conversations: s.conversations.map((c) => {
            if (c.id !== active.id) return c;
            const lastAssistantIndex = [...c.messages]
              .reverse()
              .findIndex((m) => m.role === "assistant");
            const targetIndex =
              lastAssistantIndex >= 0
                ? c.messages.length - 1 - lastAssistantIndex
                : -1;
            if (targetIndex < 0) return c;
            const messages = c.messages.map((m, idx) => {
              if (idx !== targetIndex) return m;
              return {
                ...m,
                toolResults: [...(m.toolResults ?? []), payload],
              };
            });
            return { ...c, messages };
          }),
        }));
      },
    );

    try {
      await invoke("chat_stream", {
        conversationId: active.id,
        messages: active.messages.filter((m) => !m.streaming),
        contextTaskId: get().contextTaskId,
        filePaths: fileCtx?.filePaths ?? [],
        activeFilePath: fileCtx?.activeFilePath ?? null,
      });
    } catch (e) {
      set({ isStreaming: false });
      set((s) => ({
        conversations: s.conversations.map((c) => {
          if (c.id !== activeId) return c;
          return {
            ...c,
            messages: c.messages.map((m) =>
              m.streaming
                ? {
                    ...m,
                    streaming: false,
                    error: String(e),
                    content: m.content || "（请求失败，请重试）",
                  }
                : m,
            ),
          };
        }),
      }));
      toast.error("发送失败", { description: String(e) });
      cleanupToolListeners();
    }
  },

  stopStreaming: async () => {
    const activeId = get().activeConversationId;
    if (!activeId) return;
    try {
      await invoke("stop_chat", { conversationId: activeId });
    } catch (e) {
      console.error(e);
      // 停止失败时必须重置状态，避免 UI 永久卡住
      set({ isStreaming: false });
      toast.error("停止生成失败", { description: String(e) });
    }
  },

  deleteConversation: async (id) => {
    set((s) => {
      const conversations = s.conversations.filter((c) => c.id !== id);
      const activeConversationId =
        s.activeConversationId === id
          ? conversations[0]?.id ?? null
          : s.activeConversationId;
      return { conversations, activeConversationId };
    });
    persist(get().conversations);
    toast.success("已删除对话");
  },

  getActive: () => {
    const { conversations, activeConversationId } = get();
    return conversations.find((c) => c.id === activeConversationId) ?? null;
  },
}));
