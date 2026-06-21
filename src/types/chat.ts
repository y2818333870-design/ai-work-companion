// AI 对话相关类型定义（依据前端开发说明文档 4.3）

/** 消息角色 */
export type ChatRole = "user" | "assistant" | "system";

/** AI 主动发起的工具调用 */
export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** 工具调用执行结果 */
export interface ToolResult {
  toolCallId: string;
  name: string;
  content: string;
  success: boolean;
}

/** 单条对话消息 */
export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  /** 创建时间（ISO） */
  createdAt: string;
  /** 是否正在流式生成中 */
  streaming?: boolean;
  /** 生成出错时的错误信息 */
  error?: string;
  /** AI 主动发起的工具调用 */
  toolCalls?: ToolCall[];
  /** 工具调用执行结果 */
  toolResults?: ToolResult[];
}

/** 一次对话会话 */
export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  /** 关联的任务ID（可选） */
  contextTaskId?: string | null;
  /** 创建时间（ISO） */
  createdAt: string;
  /** 最后更新时间（ISO） */
  updatedAt: string;
}

/** 流式事件 payload */
export interface ChatChunkPayload {
  conversationId: string;
  delta: string;
}

export interface ChatDonePayload {
  conversationId: string;
  error?: string;
}
