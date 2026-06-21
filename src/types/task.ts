// 任务相关类型定义（依据前端开发说明文档 4.1）

/** 任务状态：待处理 / 已完成 / 已顺延 */
export type TaskStatus = "pending" | "completed" | "deferred";

/** 优先级：低 / 中 / 高 */
export type Priority = "low" | "medium" | "high";

/** 绑定的文件/文件夹 */
export interface BoundFile {
  id: string;
  /** 文件绝对路径 */
  filePath: string;
  /** 文件名 */
  fileName: string;
  /** 文件类型/扩展名 */
  fileType: string;
  /** 是否为文件夹 */
  isFolder: boolean;
  /** 文件大小（字节） */
  fileSize?: number;
  /** 最后同步时间（ISO） */
  syncedAt: string;
}

/** 任务实体 */
export interface Task {
  id: string; // UUID
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  /** 所属项目ID（可选） */
  projectId?: string;
  tags: string[];
  boundFiles: BoundFile[];
  /** 创建时间（ISO） */
  createdAt: string;
  /** 完成时间（可选，ISO） */
  completedAt?: string;
  /** 截止日期（可选，ISO 日期） */
  dueDate?: string;
  /** 被顺延次数 */
  deferredCount: number;
  /** 任务所属日期（YYYY-MM-DD），用于按日归类 */
  date: string;
  /** 规划日期（YYYY-MM-DD） */
  plannedDate?: string;
  /** 来源：manual / ai_plan */
  source: string;
  /** 预估耗时（分钟） */
  estimatedMinutes: number;
}

/** 创建任务输入 */
export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: Priority;
  dueDate?: string;
  tags?: string[];
  date?: string;
  projectId?: string;
  plannedDate?: string;
  source?: string;
  estimatedMinutes?: number;
}

/** 任务筛选条件 */
export interface TaskFilter {
  status?: TaskStatus | "all";
  priority?: Priority | "all";
  projectId?: string | "all";
  keyword?: string;
}

/** 项目（轻量，用于筛选） */
export interface Project {
  id: string;
  name: string;
  color?: string;
}
