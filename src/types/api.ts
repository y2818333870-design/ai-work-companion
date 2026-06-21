// 设置与 API 配置相关类型定义（依据前端开发说明文档 4.4 / 7）

/** AI 模型供应商 */
export type ModelProvider = "openai" | "anthropic" | "deepseek" | "custom";

/** 单个模型配置 */
export interface ModelConfig {
  id: string;
  /** 供应商 */
  provider: ModelProvider;
  /** 模型名称（如 gpt-4o-mini） */
  model: string;
  /** 显示名称 */
  label: string;
  /** API Key（密码遮罩） */
  apiKey: string;
  /** 自定义 API Base URL（可选，支持代理/私有部署） */
  baseUrl?: string;
  /** 采样温度（DeepSeek 专属，默认 0.7） */
  temperature?: number;
}

/** 通知偏好 */
export interface NotificationPreferences {
  /** 弹窗通知 */
  popup: boolean;
  /** 提示音 */
  sound: boolean;
  /** 开机自启 */
  autoStart: boolean;
}

/** 主题 */
export type Theme = "light" | "dark" | "system";

/** 应用设置 */
export interface AppSettings {
    /** 已配置的模型列表 */
    apiConfigs: ModelConfig[];
    /** 当前启用的模型ID */
    activeModelId: string | null;
    /** 通知偏好 */
    notifications: NotificationPreferences;
    /** 主题 */
    theme: Theme;
}

/** API 连接测试结果 */
export interface ConnectionTestResult {
  success: boolean;
  message: string;
}

/** 默认通知偏好 */
export const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  popup: true,
  sound: false,
  autoStart: false,
};
