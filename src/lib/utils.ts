import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import relativeTime from "dayjs/plugin/relativeTime";
import type { Priority } from "@/types";

dayjs.extend(relativeTime);
dayjs.locale("zh-cn");

/** 合并 Tailwind 类名 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 生成 UUID（优先使用原生，回退到随机实现） */
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** 获取今日日期 YYYY-MM-DD */
export function today(): string {
  return dayjs().format("YYYY-MM-DD");
}

/** 格式化日期为中文展示 */
export function formatDate(date?: string, template = "YYYY年MM月DD日"): string {
  if (!date) return "";
  return dayjs(date).format(template);
}

/** 相对时间（如“3小时前”） */
export function fromNow(date?: string): string {
  if (!date) return "";
  return dayjs(date).fromNow();
}

/** 格式化时间 HH:mm */
export function formatTime(date?: string): string {
  if (!date) return "";
  return dayjs(date).format("HH:mm");
}

/** 优先级中文标签 */
export const PRIORITY_LABEL: Record<Priority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/** 优先级排序权重（高优先） */
export const PRIORITY_WEIGHT: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/** 模拟网络延迟 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从文件路径提取文件名 */
export function basename(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** 从文件名提取扩展名（小写，无点） */
export function extname(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  if (idx <= 0) return "";
  return fileName.slice(idx + 1).toLowerCase();
}

/** 简单的 HTML 转义，用于将 AI 回复中的代码块渲染为安全文本 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
