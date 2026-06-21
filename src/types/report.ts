import type { Priority } from "./task";

/** 每日规划任务项 */
export interface DailyPlanTask {
  title: string;
  priority: Priority;
  estimatedMinutes: number;
}

/** 报告统计 */
export interface ReportStats {
  total: number;
  completed: number;
  completionRate: number;
  overdue: number;
  byPriority: {
    high: { total: number; completed: number };
    medium: { total: number; completed: number };
    low: { total: number; completed: number };
  };
  dailyTrend: { date: string; completed: number; created: number }[];
}
