/**
 * Tauri Command 适配层
 * ------------------------------------------------------------------
 * 自动检测运行环境：
 * - 桌面应用（Tauri WebView）：调用真实 Rust 后端 `@tauri-apps/api`
 * - 浏览器开发（npm run dev）：使用 mock 实现（localStorage + 内存事件）
 *
 * Store 与组件层只依赖本文件导出的 invoke/listen，无需关心运行环境。
 */
import type {
  Task,
  CreateTaskInput,
  BoundFile,
  AppSettings,
  ModelConfig,
  ConnectionTestResult,
  ChatMessage,
  Conversation,
  Project,
} from "@/types";
import type { DailyPlanTask, ReportStats } from "@/types/report";
import { uuid, today, basename, extname, delay, PRIORITY_WEIGHT } from "./utils";

/* ============================================================
 * 环境检测
 * ========================================================== */
/** 是否运行在 Tauri 桌面环境中 */
const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** 懒加载真实 Tauri API（仅在桌面环境可用） */
async function tauriInvoke<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

async function tauriListen<T = unknown>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(event, (e) => handler(e.payload));
}

/* ============================================================
 * 事件系统（浏览器环境的 mock Tauri Event：listen / emit）
 * ========================================================== */
type EventHandler<T = unknown> = (payload: T) => void;
export type UnlistenFn = () => void;

const listeners = new Map<string, Set<EventHandler>>();

/** 浏览器环境：监听事件，返回取消监听函数（对齐 Tauri `listen`） */
function mockListen<T = unknown>(
  event: string,
  handler: EventHandler<T>,
): Promise<UnlistenFn> {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  set.add(handler as EventHandler);
  return Promise.resolve(() => {
    set?.delete(handler as EventHandler);
  });
}

/** 内部派发事件 */
function emit<T>(event: string, payload: T): void {
  const set = listeners.get(event);
  if (!set) return;
  set.forEach((h) => {
    try {
      h(payload as unknown);
    } catch (e) {
      console.error(`[mock-event] handler error for "${event}"`, e);
    }
  });
}

/* ============================================================
 * 持久化（localStorage）
 * ========================================================== */
const TASKS_KEY = "awc.tasks";
const PROJECTS_KEY = "awc.projects";
const SETTINGS_KEY = "awc.settings";
const CONVERSATIONS_KEY = "awc.conversations";

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error("[mock-storage] write failed", e);
  }
}

/* ============================================================
 * 种子数据
 * ========================================================== */
function seedTasks(): Task[] {
  const now = new Date().toISOString();
  const t = today();
  const mk = (
    partial: Partial<Task> & Pick<Task, "title">,
  ): Task => ({
    id: uuid(),
    status: "pending",
    priority: "medium",
    tags: [],
    boundFiles: [],
    createdAt: now,
    deferredCount: 0,
    date: t,
    source: "manual",
    estimatedMinutes: 0,
    ...partial,
  });

  return [
    mk({
      title: "完成产品需求文档 v1.2 评审",
      description: "整理本轮反馈，更新 PRD 并同步给设计与后端。",
      priority: "high",
      tags: ["产品", "文档"],
      boundFiles: [
        {
          id: uuid(),
          filePath: "D:/Projects/awc/docs/PRD-v1.2.md",
          fileName: "PRD-v1.2.md",
          fileType: "md",
          isFolder: false,
          syncedAt: now,
        },
      ],
    }),
    mk({
      title: "重构任务卡片组件，拆分子组件",
      description: "TaskCard 当前过大，拆分为头部、正文、操作区。",
      priority: "high",
      tags: ["前端", "重构"],
      deferredCount: 1,
    }),
    mk({
      title: "对接 AI 流式接口联调",
      priority: "medium",
      tags: ["AI", "联调"],
    }),
    mk({
      title: "回复客户邮件",
      priority: "low",
      tags: ["沟通"],
    }),
    mk({
      title: "整理本周工作周报",
      priority: "low",
      tags: ["复盘"],
      dueDate: t,
    }),
  ];
}

function defaultSettings(): AppSettings {
  const configs: ModelConfig[] = [
    {
      id: "model-openai",
      provider: "openai",
      model: "gpt-4o-mini",
      label: "GPT-4o mini",
      apiKey: "",
      baseUrl: "",
    },
    {
      id: "model-deepseek",
      provider: "deepseek",
      model: "deepseek-chat",
      label: "DeepSeek Chat",
      apiKey: "",
      baseUrl: "",
    },
  ];
  return {
    apiConfigs: configs,
    activeModelId: "model-openai",
    notifications: { popup: true, sound: false, autoStart: false },
    theme: "light",
  };
}

/* ============================================================
 * 任务相关 Command
 * ========================================================== */
function getAllTasks(): Task[] {
  let tasks = readJSON<Task[] | null>(TASKS_KEY, null);
  if (!tasks) {
    tasks = seedTasks();
    writeJSON(TASKS_KEY, tasks);
  }
  return tasks;
}

function saveAllTasks(tasks: Task[]): void {
  writeJSON(TASKS_KEY, tasks);
}

async function getTasks({ date }: { date: string }): Promise<Task[]> {
  await delay(120);
  return getAllTasks().filter((x) => x.date === date);
}

async function createTask(input: CreateTaskInput): Promise<Task> {
  await delay(150);
  const now = new Date().toISOString();
  const task: Task = {
    id: uuid(),
    title: input.title.trim(),
    description: input.description,
    status: "pending",
    priority: input.priority ?? "medium",
    projectId: input.projectId,
    tags: input.tags ?? [],
    boundFiles: [],
    createdAt: now,
    deferredCount: 0,
    date: input.date ?? today(),
    dueDate: input.dueDate,
    source: input.source ?? "manual",
    estimatedMinutes: input.estimatedMinutes ?? 0,
  };
  const tasks = getAllTasks();
  tasks.push(task);
  saveAllTasks(tasks);
  return task;
}

async function updateTask(args: {
  id: string;
  updates: Partial<Task>;
}): Promise<Task> {
  await delay(120);
  const tasks = getAllTasks();
  const idx = tasks.findIndex((x) => x.id === args.id);
  if (idx < 0) throw new Error(`任务不存在: ${args.id}`);
  tasks[idx] = { ...tasks[idx], ...args.updates, id: tasks[idx].id };
  saveAllTasks(tasks);
  return tasks[idx];
}

async function completeTask({ id }: { id: string }): Promise<Task> {
  return updateTask({
    id,
    updates: {
      status: "completed",
      completedAt: new Date().toISOString(),
    },
  });
}

async function deleteTask({ id }: { id: string }): Promise<void> {
  await delay(100);
  const tasks = getAllTasks().filter((x) => x.id !== id);
  saveAllTasks(tasks);
}

/** 检查逾期任务数量 */
async function checkOverdueTasks(): Promise<number> {
  return getAllTasks().filter(
    (t) =>
      t.status !== "completed" &&
      t.dueDate &&
      t.dueDate.split("T")[0] < today(),
  ).length;
}

/** 将指定日期未完成任务顺延到次日 */
async function deferTasks({ date }: { date: string }): Promise<Task[]> {
  await delay(150);
  const tasks = getAllTasks();
  const next = dateOffset(date, 1);
  const deferred: Task[] = [];
  tasks.forEach((x) => {
    if (x.date === date && x.status === "pending") {
      x.date = next;
      x.status = "deferred";
      x.deferredCount += 1;
      x.tags = Array.from(new Set([...x.tags, "顺延"]));
      deferred.push(x);
    }
  });
  saveAllTasks(tasks);
  return deferred;
}

/* ============================================================
 * 文件相关 Command
 * ========================================================== */
async function bindFile(args: {
  taskId: string;
  filePath: string;
  isFolder?: boolean;
}): Promise<BoundFile> {
  await delay(120);
  const fileName = basename(args.filePath);
  const file: BoundFile = {
    id: uuid(),
    filePath: args.filePath,
    fileName,
    fileType: args.isFolder ? "folder" : extname(fileName),
    isFolder: !!args.isFolder,
    fileSize: args.isFolder ? 0 : 1024,
    syncedAt: new Date().toISOString(),
  };
  const tasks = getAllTasks();
  const idx = tasks.findIndex((x) => x.id === args.taskId);
  if (idx < 0) throw new Error(`任务不存在: ${args.taskId}`);
  tasks[idx].boundFiles.push(file);
  saveAllTasks(tasks);
  return file;
}

async function bindFolder(args: {
  taskId: string;
  folderPath: string;
}): Promise<BoundFile> {
  return bindFile({
    taskId: args.taskId,
    filePath: args.folderPath,
    isFolder: true,
  });
}

async function unbindFile(args: {
  taskId: string;
  fileId: string;
}): Promise<void> {
  await delay(80);
  const tasks = getAllTasks();
  const idx = tasks.findIndex((x) => x.id === args.taskId);
  if (idx < 0) return;
  tasks[idx].boundFiles = tasks[idx].boundFiles.filter(
    (f) => f.id !== args.fileId,
  );
  saveAllTasks(tasks);
}

async function getBoundFiles({ taskId }: { taskId: string }): Promise<BoundFile[]> {
  await delay(80);
  const task = getAllTasks().find((x) => x.id === taskId);
  return task?.boundFiles ?? [];
}

const MOCK_BINARY_EXTENSIONS = new Set([
  "xlsx", "xls", "docx", "doc", "pptx", "ppt", "pdf", "zip", "rar", "7z",
  "gz", "tar", "bz2", "exe", "dll", "jpg", "jpeg", "png", "gif", "webp",
]);

async function readFileContent(args: {
  filePath: string;
  maxLines?: number;
}): Promise<{ content: string; isBinary: boolean; metadata: { fileName: string; fileType: string; fileSize: number; modifiedAt: string } }> {
  await delay(100);
  const ext = extname(args.filePath).toLowerCase();
  const isBinary = MOCK_BINARY_EXTENSIONS.has(ext);
  if (isBinary) {
    return {
      content: "",
      isBinary: true,
      metadata: {
        fileName: basename(args.filePath),
        fileType: ext,
        fileSize: 1024,
        modifiedAt: new Date().toISOString(),
      },
    };
  }
  // 模拟读取：返回占位内容
  const content = `# 模拟文件内容\n\n路径：${args.filePath}\n\n（当前为 mock 后端，未实际读取磁盘内容。）`;
  const lines = content.split("\n");
  const max = args.maxLines && args.maxLines > 0 ? args.maxLines : lines.length;
  const truncated = lines.length > max
    ? lines.slice(0, max).join("\n") + "\n\n[已截断]"
    : content;
  return {
    content: truncated,
    isBinary: false,
    metadata: {
      fileName: basename(args.filePath),
      fileType: ext,
      fileSize: 1024,
      modifiedAt: new Date().toISOString(),
    },
  };
}

async function readMultipleFiles(args: { filePaths: string[] }): Promise<{
  results: { path: string; content: string; isBinary: boolean; metadata: { fileName: string; fileType: string; fileSize: number; modifiedAt: string } }[];
}> {
  await delay(120);
  const results = await Promise.all(
    args.filePaths.map(async (path) => {
      const res = await readFileContent({ filePath: path });
      return { path, content: res.content, isBinary: res.isBinary, metadata: res.metadata };
    }),
  );
  return { results };
}

async function writeFileContent(args: {
  filePath: string;
  content: string;
  createBackup?: boolean;
}): Promise<{ success: boolean; backupPath?: string }> {
  await delay(150);
  console.log("[mock] write_file_content", args.filePath, args.content.slice(0, 100));
  return { success: true, backupPath: args.createBackup ? `${args.filePath}.bak` : undefined };
}

async function analyzeFileIntent(args: { filePath: string; instruction: string }): Promise<{
  action: string;
  targetFile?: string;
  explanation: string;
}> {
  await delay(120);
  const instruction = args.instruction;
  const action = instruction.includes("总结") || instruction.includes("摘要")
    ? "summarize"
    : instruction.includes("修正") || instruction.includes("修改") || instruction.includes("改")
      ? "edit"
      : instruction.includes("生成") || instruction.includes("创建")
        ? "generate"
        : "qa";
  return {
    action,
    targetFile: args.filePath,
    explanation: `根据指令判断为 ${action} 类型操作`,
  };
}

/* ============================================================
 * AI 文件助手 Command（mock）
 * ========================================================== */
async function selectWorkingFolder(args: {
  folderPath: string;
}): Promise<{ folderPath: string; files: string[] }> {
  await delay(200);
  return {
    folderPath: args.folderPath,
    files: ["report.xlsx", "notes.md", "data.csv"],
  };
}

async function executeAiFileTask(args: {
  taskId?: string;
  instruction: string;
  folderPath?: string;
  filePaths?: string[];
}): Promise<void> {
  // mock：通过事件模拟进度，与真实后端事件名保持一致
  const stages = [
    { stage: "parsing", message: `解析指令：${args.instruction.slice(0, 30)}...` },
    { stage: "reading", message: `读取 ${args.filePaths?.length ?? 0} 个文件/目录` },
    { stage: "planning", message: "生成标准化操作指令" },
    { stage: "executing", message: "在本地执行文件操作" },
    { stage: "verifying", message: "验证文件修改结果" },
  ];
  for (let i = 0; i < stages.length; i++) {
    window.dispatchEvent(
      new CustomEvent("awc:ai-file-progress", {
        detail: { ...stages[i], done: false },
      }),
    );
    await delay(500);
  }
  window.dispatchEvent(
    new CustomEvent("awc:ai-file-progress", {
      detail: {
        stage: "done",
        message: args.folderPath
          ? `已在 ${args.folderPath} 中完成操作`
          : "AI 文件任务执行完成（演示模式）",
        done: true,
      },
    }),
  );
}

async function previewFileChanges(args: {
  filePath: string;
  operations: { action: string; file: string }[];
}): Promise<{ preview: string; canApply: boolean }> {
  await delay(180);
  const preview = args.operations
    .map((op) => `[${op.action}] ${op.file}`)
    .join("\n");
  return {
    preview: `待修改文件：${args.filePath}\n操作计划：\n${preview}`,
    canApply: true,
  };
}

async function applyFileOperations(args: {
  filePath: string;
  operations: unknown[];
  createBackup?: boolean;
}): Promise<{ success: boolean; backupPath?: string; message: string }> {
  await delay(250);
  return {
    success: true,
    backupPath: args.createBackup ? `${args.filePath}.bak` : undefined,
    message: `已应用 ${args.operations.length} 个操作`,
  };
}

/* ============================================================
 * Project 相关 Command
 * ========================================================== */
function getAllProjects(): Project[] {
  return readJSON<Project[]>(PROJECTS_KEY, []);
}

function saveAllProjects(projects: Project[]): void {
  writeJSON(PROJECTS_KEY, projects);
}

async function getProjects(): Promise<Project[]> {
  await delay(80);
  return getAllProjects();
}

async function createProject(args: {
  name: string;
  color?: string;
}): Promise<Project> {
  await delay(120);
  const project: Project = {
    id: uuid(),
    name: args.name.trim(),
    color: args.color,
  };
  const projects = getAllProjects();
  projects.push(project);
  saveAllProjects(projects);
  return project;
}

async function updateProject(args: {
  id: string;
  name: string;
  color?: string;
}): Promise<Project> {
  await delay(120);
  const projects = getAllProjects();
  const idx = projects.findIndex((p) => p.id === args.id);
  if (idx < 0) throw new Error(`项目不存在: ${args.id}`);
  projects[idx] = {
    ...projects[idx],
    name: args.name.trim(),
    color: args.color,
  };
  saveAllProjects(projects);
  return projects[idx];
}

async function deleteProject(args: { id: string }): Promise<void> {
  await delay(100);
  // 清空关联任务的 projectId
  const tasks = getAllTasks().map((t) =>
    t.projectId === args.id ? { ...t, projectId: undefined } : t,
  );
  saveAllTasks(tasks);
  saveAllProjects(getAllProjects().filter((p) => p.id !== args.id));
}

/* ============================================================
 * 数据导出/导入
 * ========================================================== */
async function exportData(): Promise<string> {
  await delay(150);
  const snapshot = {
    version: "0.1.0",
    exportedAt: new Date().toISOString(),
    tasks: getAllTasks(),
    conversations: getAllConversations(),
  };
  return JSON.stringify(snapshot, null, 2);
}

async function importData(args: { snapshotJson: string }): Promise<void> {
  await delay(200);
  const snapshot = JSON.parse(args.snapshotJson) as {
    tasks?: Task[];
    conversations?: Conversation[];
  };
  if (snapshot.tasks) saveAllTasks(snapshot.tasks);
  if (snapshot.conversations) saveAllConversations(snapshot.conversations);
}

/* ============================================================
 * AI 对话相关 Command（流式 + Event 推送）
 * ========================================================== */
const streamAbortFlag = new Map<string, boolean>();

function getAllConversations(): Conversation[] {
  return readJSON<Conversation[]>(CONVERSATIONS_KEY, []);
}

function saveAllConversations(list: Conversation[]): void {
  writeJSON(CONVERSATIONS_KEY, list);
}

/** 生成 mock AI 回复（会结合上下文任务标题与文件上下文） */
function composeReply(
  userText: string,
  contextTaskTitle?: string,
  hasFiles?: boolean,
): string {
  const lines: string[] = [];
  if (contextTaskTitle) {
    lines.push(`关于任务「${contextTaskTitle}」，${hasFiles ? "基于你提供的文件上下文，" : ""}我的建议如下：`);
  } else {
    lines.push(`收到你的问题：“${userText}”。`);
  }
  lines.push("");
  lines.push("1. 先拆解目标，把大任务切成可独立验收的小步骤；");
  lines.push("2. 为每个小步骤设定明确的完成标准与预估耗时；");
  lines.push("3. 优先处理高优先级且依赖关系靠前的部分；");
  lines.push("4. 完成后及时复盘，记录踩坑与改进点。");
  lines.push("");
  if (hasFiles) {
    lines.push("```");
    lines.push("// 示例：若你要求修改文件，这里会返回可直接写入的处理结果");
    lines.push("console.log('已结合文件上下文生成修改建议');");
    lines.push("```");
    lines.push("");
  }
  lines.push(
    "（以上为 mock 后端的占位回复，接入真实大模型后将由 AI 生成。）",
  );
  return lines.join("\n");
}

async function chatStream(args: {
  conversationId: string;
  messages: ChatMessage[];
  contextTaskId?: string | null;
  filePaths?: string[];
  activeFilePath?: string | null;
}): Promise<void> {
  const convId = args.conversationId;
  streamAbortFlag.set(convId, false);

  // 找到上下文任务标题
  let contextTitle: string | undefined;
  if (args.contextTaskId) {
    const task = getAllTasks().find((x) => x.id === args.contextTaskId);
    contextTitle = task?.title;
  }

  // 模拟文件上下文影响：如果传了文件路径，追加提示
  const hasFiles =
    (args.filePaths && args.filePaths.length > 0) ||
    Boolean(args.activeFilePath);

  const lastUser = [...args.messages].reverse().find((m) => m.role === "user");
  const reply = composeReply(lastUser?.content ?? "", contextTitle, hasFiles);

  // 模拟首 token 延迟
  await delay(280);

  // 按词切片流式推送
  const tokens = reply.match(/[^。\n\s]+[。\n\s]?/g) ?? [reply];
  for (const token of tokens) {
    if (streamAbortFlag.get(convId)) {
      emit("chat-done", { conversationId: convId, error: "aborted" });
      streamAbortFlag.delete(convId);
      return;
    }
    emit("chat-chunk", { conversationId: convId, delta: token });
    await delay(45 + Math.random() * 55);
  }
  emit("chat-done", { conversationId: convId });
  streamAbortFlag.delete(convId);
}

async function stopChat(args: { conversationId: string }): Promise<void> {
  streamAbortFlag.set(args.conversationId, true);
}

/** 对话会话持久化（供 chatStore 使用） */
async function getConversations(): Promise<Conversation[]> {
  await delay(80);
  return getAllConversations();
}

async function saveConversations(args: {
  conversations: Conversation[];
}): Promise<void> {
  saveAllConversations(args.conversations);
}

/* ============================================================
 * 设置相关 Command
 * ========================================================== */
async function getSettings(): Promise<AppSettings> {
  await delay(100);
  const stored = readJSON<AppSettings | null>(SETTINGS_KEY, null);
  if (!stored) {
    const def = defaultSettings();
    writeJSON(SETTINGS_KEY, def);
    return def;
  }
  return stored;
}

async function saveSettings(args: { settings: AppSettings }): Promise<void> {
  await delay(120);
  writeJSON(SETTINGS_KEY, args.settings);
}

async function testApiConnection(args: {
  config: ModelConfig;
}): Promise<ConnectionTestResult> {
  await delay(900);
  // mock：API Key 非空即视为成功
  if (!args.config.apiKey || args.config.apiKey.trim().length < 6) {
    return {
      success: false,
      message: "API Key 无效或为空，请填写完整的 Key 后重试。",
    };
  }
  return {
    success: true,
    message: `连接成功（${args.config.label} / ${args.config.model}）。`,
  };
}

/* ============================================================
 * 每日规划与周报月报 Command（mock）
 * ========================================================== */
async function generateDailyPlan(args: {
  goal: string;
  existingTasks?: string[];
}): Promise<{ tasks: DailyPlanTask[] }> {
  await delay(600);
  const goal = args.goal.toLowerCase();
  if (goal.includes("客户")) {
    return {
      tasks: [
        { title: "整理客户名单", priority: "high", estimatedMinutes: 30 },
        { title: "联系重点客户", priority: "high", estimatedMinutes: 60 },
        { title: "记录跟进结果", priority: "medium", estimatedMinutes: 30 },
      ],
    };
  }
  return {
    tasks: [
      { title: "梳理今日目标", priority: "high", estimatedMinutes: 15 },
      { title: `完成：${args.goal}`, priority: "high", estimatedMinutes: 90 },
      { title: "回顾并调整优先级", priority: "low", estimatedMinutes: 15 },
    ],
  };
}

async function getReportStats(args: {
  startDate: string;
  endDate: string;
}): Promise<ReportStats> {
  await delay(250);
  const start = new Date(args.startDate);
  const end = new Date(args.endDate);
  const days = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1,
  );
  const allTasks = getAllTasks();
  const rangeTasks = allTasks.filter(
    (t) => t.date >= args.startDate && t.date <= args.endDate,
  );

  const total = rangeTasks.length || Math.max(1, Math.round(days * 2.5));
  const completed = Math.min(total, Math.round(total * 0.72));
  const overdue = Math.max(0, Math.round(total * 0.1) - 1);

  const byPriority = {
    high: { total: Math.round(total * 0.4), completed: Math.round(completed * 0.45) },
    medium: { total: Math.round(total * 0.35), completed: Math.round(completed * 0.35) },
    low: { total: Math.round(total * 0.25), completed: Math.round(completed * 0.2) },
  };

  const dailyTrend: { date: string; completed: number; created: number }[] = [];
  const current = new Date(start);
  while (current <= end) {
    const date = current.toISOString().slice(0, 10);
    dailyTrend.push({
      date,
      completed: Math.round(Math.random() * completed * 0.35),
      created: Math.round(Math.random() * 4) + 1,
    });
    current.setDate(current.getDate() + 1);
  }

  return {
    total,
    completed,
    completionRate: total > 0 ? (completed / total) * 100 : 0,
    overdue,
    byPriority,
    dailyTrend,
  };
}

async function generateAiComment(args: {
  stats: ReportStats;
}): Promise<{ comment: string }> {
  await delay(400);
  const { stats } = args;
  if (stats.total === 0) {
    return { comment: "本周暂无任务记录，建议从制定一个小目标开始。" };
  }
  const rate = Math.round(stats.completionRate);
  if (rate >= 80) {
    return { comment: `本周完成率 ${rate}%，表现优秀！高优先级任务推进顺利，建议继续保持节奏。` };
  }
  if (rate >= 50) {
    return {
      comment: `本周完成率 ${rate}%，进度良好。建议优先处理 ${stats.overdue} 个逾期任务，并适当降低任务密度。`,
    };
  }
  return {
    comment: `本周完成率 ${rate}%，任务堆积较多。建议重新评估优先级，优先完成高优先级任务。`,
  };
}

async function executeFileOperation(args: {
  instruction: string;
  folderPath?: string;
  filePath?: string;
}): Promise<void> {
  const stages = [
    { stage: "parsing", message: `解析指令：${args.instruction.slice(0, 40)}...`, done: false },
    { stage: "reading", message: "读取文件上下文", done: false },
    { stage: "planning", message: "生成标准化操作指令", done: false },
    { stage: "executing", message: "执行本地文件操作", done: false },
    {
      stage: "done",
      message: args.filePath
        ? `已完成对 ${args.filePath} 的操作`
        : args.folderPath
          ? `已在 ${args.folderPath} 中完成操作`
          : "文件操作执行完成（演示模式）",
      done: true,
    },
  ];
  for (const stage of stages) {
    emit("file-operation-progress", stage);
    await delay(450);
  }
}

async function createExcelFile(args: {
  folderPath: string;
  fileName: string;
  headers: string[];
}): Promise<{ success: boolean; filePath: string }> {
  await delay(300);
  const fileName = args.fileName.replace(/\.(xlsx|xls)$/i, ".csv");
  const filePath = `${args.folderPath}/${fileName}`;
  console.log("[mock] create_excel_file", filePath, args.headers);
  return { success: true, filePath };
}

async function editExcelCell(args: {
  filePath: string;
  sheet: string;
  cell: string;
  value: string;
}): Promise<{ success: boolean }> {
  await delay(200);
  console.log("[mock] edit_excel_cell", args.filePath, args.cell, args.value);
  return { success: true };
}

async function approveToolCall(args: {
  toolCallId: string;
  conversationId: string;
}): Promise<{ success: boolean; message: string }> {
  await delay(200);
  console.log("[mock] approve_tool_call", args.toolCallId);
  // 模拟后端执行完成后推送结果事件
  setTimeout(() => {
    emit("chat_tool_result_" + args.conversationId, {
      toolCallId: args.toolCallId,
      name: "unknown",
      content: "模拟执行成功",
      success: true,
    });
  }, 400);
  return { success: true, message: "模拟执行成功" };
}

async function rejectToolCall(args: {
  toolCallId: string;
  conversationId: string;
}): Promise<{ success: boolean; message: string }> {
  await delay(200);
  console.log("[mock] reject_tool_call", args.toolCallId);
  setTimeout(() => {
    emit("chat_tool_result_" + args.conversationId, {
      toolCallId: args.toolCallId,
      name: "unknown",
      content: "用户已拒绝执行",
      success: false,
    });
  }, 200);
  return { success: false, message: "用户已拒绝执行" };
}

/* ============================================================
 * 统一 invoke 入口（对齐 Tauri `invoke(command, args)`）
 * ========================================================== */
type CommandFn = (args: Record<string, unknown>) => Promise<unknown>;

const registry: Record<string, CommandFn> = {
  // 任务
  get_tasks: (a) => getTasks(a as { date: string }),
  create_task: (a) => createTask((a as { input: CreateTaskInput }).input),
  update_task: (a) =>
    updateTask(a as { id: string; updates: Partial<Task> }),
  complete_task: (a) => completeTask(a as { id: string }),
  delete_task: (a) => deleteTask(a as { id: string }),
  defer_tasks: (a) => deferTasks(a as { date: string }),
  check_overdue_tasks: () => checkOverdueTasks(),
  // 文件
  bind_file: (a) =>
    bindFile(a as { taskId: string; filePath: string; isFolder?: boolean }),
  bind_folder: (a) => bindFolder(a as { taskId: string; folderPath: string }),
  unbind_file: (a) => unbindFile(a as { taskId: string; fileId: string }),
  get_bound_files: (a) => getBoundFiles(a as { taskId: string }),
  read_file_content: (a) =>
    readFileContent(a as { filePath: string; maxLines?: number }),
  read_multiple_files: (a) =>
    readMultipleFiles(a as { filePaths: string[] }),
  write_file_content: (a) =>
    writeFileContent(
      a as { filePath: string; content: string; createBackup?: boolean },
    ),
  analyze_file_intent: (a) =>
    analyzeFileIntent(a as { filePath: string; instruction: string }),
  // AI 文件助手
  select_working_folder: (a) =>
    selectWorkingFolder(a as { folderPath: string }),
  execute_ai_file_task: (a) =>
    executeAiFileTask(
      a as {
        taskId?: string;
        instruction: string;
        folderPath?: string;
        filePaths?: string[];
      },
    ),
  preview_file_changes: (a) =>
    previewFileChanges(
      a as { filePath: string; operations: { action: string; file: string }[] },
    ),
  apply_file_operations: (a) =>
    applyFileOperations(
      a as {
        filePath: string;
        operations: unknown[];
        createBackup?: boolean;
      },
    ),
  // 项目
  get_projects: () => getProjects(),
  create_project: (a) =>
    createProject(a as { name: string; color?: string }),
  update_project: (a) =>
    updateProject(a as { id: string; name: string; color?: string }),
  delete_project: (a) => deleteProject(a as { id: string }),
  // 数据导出/导入
  export_data: () => exportData(),
  import_data: (a) => importData(a as { snapshotJson: string }),
  // AI 对话
  chat_stream: (a) =>
    chatStream(
      a as {
        conversationId: string;
        messages: ChatMessage[];
        contextTaskId?: string | null;
        filePaths?: string[];
        activeFilePath?: string | null;
      },
    ),
  stop_chat: (a) => stopChat(a as { conversationId: string }),
  get_conversations: () => getConversations(),
  save_conversations: (a) =>
    saveConversations(a as { conversations: Conversation[] }),
  // 设置
  get_settings: () => getSettings(),
  save_settings: (a) => saveSettings(a as { settings: AppSettings }),
  test_connection: (a) =>
    testApiConnection(a as { config: ModelConfig }),
  // 每日规划与周报月报
  generate_daily_plan: (a) =>
    generateDailyPlan(a as { goal: string; existingTasks?: string[] }),
  get_report_stats: (a) =>
    getReportStats(a as { startDate: string; endDate: string }),
  generate_ai_comment: (a) => generateAiComment(a as { stats: ReportStats }),
  execute_file_operation: (a) =>
    executeFileOperation(
      a as { instruction: string; folderPath?: string; filePath?: string },
    ),
  create_excel_file: (a) =>
    createExcelFile(
      a as { folderPath: string; fileName: string; headers: string[] },
    ),
  edit_excel_cell: (a) =>
    editExcelCell(
      a as { filePath: string; sheet: string; cell: string; value: string },
    ),
  // 工具调用审批
  approve_tool_call: (a) =>
    approveToolCall(
      a as { toolCallId: string; conversationId: string },
    ),
  reject_tool_call: (a) =>
    rejectToolCall(
      a as { toolCallId: string; conversationId: string },
    ),
};

/**
 * 统一 invoke 入口
 * - Tauri 桌面环境：转发到真实 Rust 后端
 * - 浏览器开发环境：使用 mock registry
 */
export async function invoke<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (isTauri) {
    return tauriInvoke<T>(command, args);
  }
  const fn = registry[command];
  if (!fn) {
    throw new Error(`[mock-invoke] 未实现的命令: ${command}`);
  }
  return (await fn(args ?? {})) as T;
}

/**
 * 统一 listen 入口
 * - Tauri 桌面环境：转发到真实 Tauri event
 * - 浏览器开发环境：使用 mock 事件系统
 */
export function listen<T = unknown>(
  event: string,
  handler: EventHandler<T>,
): Promise<UnlistenFn> {
  if (isTauri) {
    return tauriListen<T>(event, handler);
  }
  return mockListen<T>(event, handler);
}

/* ============================================================
 * 辅助：日期偏移
 * ========================================================== */
function dateOffset(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 供 Analytics/History 使用：读取全部任务（含历史） */
export async function getAllTasksRaw(): Promise<Task[]> {
  if (isTauri) {
    return tauriInvoke<Task[]>("get_all_tasks");
  }
  await delay(100);
  return getAllTasks();
}

/** 按优先级排序工具（高优先在前） */
export function sortByPriority(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const p = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (p !== 0) return p;
    return b.createdAt.localeCompare(a.createdAt);
  });
}
