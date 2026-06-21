import { create } from "zustand";
import { toast } from "sonner";
import type { Task, CreateTaskInput, TaskFilter, Project } from "@/types";
import { invoke, sortByPriority } from "@/lib/tauri-commands";
import { today } from "@/lib/utils";
import { notify } from "@/lib/notification";
import { useSettingsStore } from "@/stores/settingsStore";

/** 计算昨日日期 YYYY-MM-DD */
function yesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 获取当前通知偏好（从 settingsStore 读取） */
function getNotificationPrefs() {
  return useSettingsStore.getState().notifications;
}

interface TaskStore {
  /** 当日待处理（含顺延、含完成动画期）任务 */
  tasks: Task[];
  /** 当日已完成任务 */
  completedTasks: Task[];
  /** 项目列表 */
  projects: Project[];
  /** 当前筛选条件 */
  filter: TaskFilter;
  /** 加载态 */
  loading: boolean;
  /** 当前查看的日期 */
  activeDate: string;
  /** 当前选中的任务ID（驱动右侧文件预览区） */
  selectedTaskId: string | null;

  fetchTasks: (date?: string) => Promise<void>;
  createTask: (input: CreateTaskInput) => Promise<void>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  completeTask: (id: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  deferTasks: (date?: string) => Promise<void>;
  /** 启动时自动顺延昨日未完成任务到今日 */
  autoDeferYesterdayTasks: () => Promise<void>;
  setFilter: (filter: Partial<TaskFilter>) => void;
  resetFilter: () => void;
  selectTask: (id: string | null) => void;
  /** 加载项目列表 */
  fetchProjects: () => Promise<void>;
  createProject: (name: string, color?: string) => Promise<void>;
  updateProject: (id: string, name: string, color?: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
}

const DEFAULT_FILTER: TaskFilter = {
  status: "all",
  priority: "all",
  projectId: "all",
  keyword: "",
};

export const useTaskStore = create<TaskStore>((set, get) => ({
  tasks: [],
  completedTasks: [],
  projects: [],
  filter: { ...DEFAULT_FILTER },
  loading: false,
  activeDate: today(),
  selectedTaskId: null,

  fetchTasks: async (date) => {
    const target = date ?? get().activeDate;
    set({ loading: true, activeDate: target });
    try {
      const all = await invoke<Task[]>("get_tasks", { date: target });
      const pending = sortByPriority(
        all.filter((t) => t.status !== "completed"),
      );
      const completed = all
        .filter((t) => t.status === "completed")
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
      set({ tasks: pending, completedTasks: completed });
    } catch (e) {
      toast.error("加载任务失败", { description: String(e) });
    } finally {
      set({ loading: false });
    }
  },

  createTask: async (input) => {
    try {
      // 后端 create_task 命令签名为 create_task(input: CreateTaskInput)
      // 必须将所有字段包装在 input 参数中，否则 Tauri 无法匹配参数名
      const task = await invoke<Task>("create_task", {
        input: {
          title: input.title,
          description: input.description,
          priority: input.priority,
          dueDate: input.dueDate,
          projectId: input.projectId,
          tags: input.tags,
          date: input.date ?? get().activeDate,
          plannedDate: input.plannedDate,
          source: input.source ?? "manual",
          estimatedMinutes: input.estimatedMinutes ?? 0,
        },
      });
      set((s) => ({ tasks: sortByPriority([task, ...s.tasks]) }));
      toast.success("已创建任务", { description: task.title });
    } catch (e) {
      toast.error("创建任务失败", { description: String(e) });
    }
  },

  updateTask: async (id, updates) => {
    // 乐观更新
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...updates } : t)),
      completedTasks: s.completedTasks.map((t) =>
        t.id === id ? { ...t, ...updates } : t,
      ),
    }));
    try {
      const updated = await invoke<Task>("update_task", { id, updates });
      set((s) => ({
        tasks: sortByPriority(s.tasks.map((t) => (t.id === id ? updated : t))),
      }));
    } catch (e) {
      toast.error("更新任务失败", { description: String(e) });
      get().fetchTasks();
    }
  },

  completeTask: async (id) => {
    const now = new Date().toISOString();
    // 乐观标记完成（用于触发卡片完成动画）
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.id === id ? { ...t, status: "completed", completedAt: now } : t,
      ),
    }));
    try {
      const completed = await invoke<Task>("complete_task", { id });
      // 2 秒后淡出移入已完成区域
      setTimeout(() => {
        set((s) => ({
          tasks: s.tasks.filter((t) => t.id !== id),
          completedTasks: [completed, ...s.completedTasks],
        }));
      }, 2000);
      toast.success("任务已完成", { description: completed.title });
      // 发送系统通知
      void notify("任务已完成", `「${completed.title}」已标记为完成`, getNotificationPrefs());
    } catch (e) {
      toast.error("完成任务失败", { description: String(e) });
      get().fetchTasks();
    }
  },

  deleteTask: async (id) => {
    const target =
      get().tasks.find((t) => t.id === id) ??
      get().completedTasks.find((t) => t.id === id);
    if (!target) return;
    // 乐观从 UI 移除
    set((s) => ({
      tasks: s.tasks.filter((t) => t.id !== id),
      completedTasks: s.completedTasks.filter((t) => t.id !== id),
    }));
    // 显示带撤销的 toast，5 秒倒计时
    let undone = false;
    toast("已删除任务", {
      description: target.title,
      action: {
        label: "撤销",
        onClick: () => {
          undone = true;
          // 将任务重新加回 UI（不调用后端）
          set((s) => ({
            tasks:
              target.status === "completed"
                ? s.tasks
                : sortByPriority([target, ...s.tasks]),
            completedTasks:
              target.status === "completed"
                ? [target, ...s.completedTasks].sort(
                    (a, b) =>
                      (b.completedAt ?? "").localeCompare(a.completedAt ?? ""),
                  )
                : s.completedTasks,
          }));
        },
      },
      duration: 5000,
    });
    // 5 秒后如果未撤销，调用后端持久化删除
    setTimeout(() => {
      if (!undone) {
        void invoke("delete_task", { id }).catch((e) => {
          toast.error("删除任务失败", { description: String(e) });
          get().fetchTasks();
        });
      }
    }, 5000);
  },

  deferTasks: async (date) => {
    const target = date ?? get().activeDate;
    try {
      const deferred = await invoke<Task[]>("defer_tasks", { date: target });
      set((s) => ({
        tasks: s.tasks.filter(
          (t) => !deferred.some((d) => d.id === t.id),
        ),
      }));
      toast.success("已顺延未完成任务", {
        description: `共 ${deferred.length} 个任务顺延到明日`,
      });
      // 发送系统通知
      if (deferred.length > 0) {
        void notify(
          "任务已顺延",
          `共 ${deferred.length} 个未完成任务已顺延到明日`,
          getNotificationPrefs(),
        );
      }
    } catch (e) {
      toast.error("顺延任务失败", { description: String(e) });
    }
  },

  autoDeferYesterdayTasks: async () => {
    const yesterdayDate = yesterday();
    const todayDate = today();
    // 今日与昨日相同（理论上不会，但防御性判断）
    if (yesterdayDate === todayDate) return;

    try {
      // 查询昨日任务
      const yesterdayTasks = await invoke<Task[]>("get_tasks", {
        date: yesterdayDate,
      });
      const pending = yesterdayTasks.filter(
        (t) => t.status === "pending" || t.status === "deferred",
      );

      if (pending.length === 0) return;

      // 调用后端顺延命令：将昨日 pending 任务顺延至今日
      const deferred = await invoke<Task[]>("defer_tasks", {
        date: yesterdayDate,
      });

      if (deferred.length > 0) {
        toast.success("已自动顺延未完成任务", {
          description: `已将 ${deferred.length} 个昨日未完成任务顺延至今日`,
        });
        // 发送系统通知
        void notify(
          "任务已自动顺延",
          `已将 ${deferred.length} 个昨日未完成任务顺延至今日`,
          getNotificationPrefs(),
        );
        // 重新加载今日任务
        await get().fetchTasks(todayDate);
      }
    } catch (e) {
      // 自动顺延失败不应阻塞应用启动，仅记录日志
      console.error("自动顺延昨日任务失败：", e);
    }
  },

  setFilter: (filter) =>
    set((s) => ({ filter: { ...s.filter, ...filter } })),

  resetFilter: () => set({ filter: { ...DEFAULT_FILTER } }),

  selectTask: (id) => set({ selectedTaskId: id }),

  fetchProjects: async () => {
    try {
      const projects = await invoke<Project[]>("get_projects");
      set({ projects });
    } catch (e) {
      toast.error("加载项目失败", { description: String(e) });
    }
  },

  createProject: async (name, color) => {
    try {
      const project = await invoke<Project>("create_project", { name, color });
      set((s) => ({ projects: [...s.projects, project] }));
      toast.success("已创建项目", { description: project.name });
    } catch (e) {
      toast.error("创建项目失败", { description: String(e) });
    }
  },

  updateProject: async (id, name, color) => {
    try {
      const updated = await invoke<Project>("update_project", {
        id,
        name,
        color,
      });
      set((s) => ({
        projects: s.projects.map((p) => (p.id === id ? updated : p)),
      }));
      toast.success("已更新项目");
    } catch (e) {
      toast.error("更新项目失败", { description: String(e) });
    }
  },

  deleteProject: async (id) => {
    try {
      await invoke("delete_project", { id });
      set((s) => ({
        projects: s.projects.filter((p) => p.id !== id),
        tasks: s.tasks.map((t) =>
          t.projectId === id ? { ...t, projectId: undefined } : t,
        ),
        completedTasks: s.completedTasks.map((t) =>
          t.projectId === id ? { ...t, projectId: undefined } : t,
        ),
      }));
      toast.success("已删除项目");
    } catch (e) {
      toast.error("删除项目失败", { description: String(e) });
    }
  },
}));

/** 派生：根据筛选条件过滤后的待处理任务 */
export function selectFilteredTasks(state: Pick<TaskStore, "tasks" | "filter">): Task[] {
  const { tasks, filter } = state;
  return tasks.filter((t) => {
    if (filter.projectId && filter.projectId !== "all" && t.projectId !== filter.projectId) return false;
    if (filter.status && filter.status !== "all" && t.status !== filter.status) return false;
    if (filter.priority !== "all" && t.priority !== filter.priority) return false;
    if (filter.keyword && filter.keyword.trim()) {
      const kw = filter.keyword.trim().toLowerCase();
      const hay = `${t.title} ${t.description ?? ""} ${t.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

/** 派生：统计信息 */
export function selectTaskStats(state: TaskStore) {
  const total = state.tasks.length + state.completedTasks.length;
  const done = state.completedTasks.length;
  const pending = state.tasks.length;
  const highPriority = state.tasks.filter((t) => t.priority === "high").length;
  const rate = total === 0 ? 0 : Math.round((done / total) * 100);
  return { total, done, pending, highPriority, rate };
}
