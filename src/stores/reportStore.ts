import { create } from "zustand";
import dayjs from "dayjs";
import { toast } from "sonner";
import { invoke } from "@/lib/tauri-commands";
import type { DailyPlanTask, ReportStats } from "@/types/report";

export type { DailyPlanTask, ReportStats } from "@/types/report";

interface ReportStore {
  activeView: "tasks" | "plan" | "report";
  reportRange: "week" | "month";
  planTasks: DailyPlanTask[];
  planLoading: boolean;
  reportStats: ReportStats | null;
  reportLoading: boolean;
  aiComment: string;
  commentLoading: boolean;

  setActiveView: (view: "tasks" | "plan" | "report") => void;
  setReportRange: (range: "week" | "month") => void;
  generatePlan: (goal: string) => Promise<void>;
  fetchReport: () => Promise<void>;
}

export const useReportStore = create<ReportStore>((set, get) => ({
  activeView: "tasks",
  reportRange: "week",
  planTasks: [],
  planLoading: false,
  reportStats: null,
  reportLoading: false,
  aiComment: "",
  commentLoading: false,

  setActiveView: (view) => set({ activeView: view }),
  setReportRange: (range) => {
    set({ reportRange: range });
    void get().fetchReport();
  },

  generatePlan: async (goal) => {
    set({ planLoading: true });
    try {
      const res = await invoke<{ tasks: DailyPlanTask[] }>("generate_daily_plan", {
        goal,
        existingTasks: [],
      });
      set({ planTasks: res.tasks });
    } catch (e) {
      console.error("生成每日规划失败", e);
    } finally {
      set({ planLoading: false });
    }
  },

  fetchReport: async () => {
    set({ reportLoading: true, commentLoading: true });
    try {
      const end = dayjs();
      const start =
        get().reportRange === "week"
          ? end.startOf("week").add(1, "day")
          : end.startOf("month");
      const startStr = start.format("YYYY-MM-DD");
      const endStr = end.format("YYYY-MM-DD");

      const stats = await invoke<ReportStats>("get_report_stats", {
        startDate: startStr,
        endDate: endStr,
      });
      set({ reportStats: stats });

      const comment = await invoke<{ comment: string }>("generate_ai_comment", {
        stats,
      });
      set({ aiComment: comment.comment });
    } catch (e) {
      toast.error("AI 点评生成失败", { description: String(e) });
    } finally {
      set({ reportLoading: false, commentLoading: false });
    }
  },
}));
