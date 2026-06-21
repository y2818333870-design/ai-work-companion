/**
 * 系统通知与提示音工具
 * ------------------------------------------------------------------
 * 桌面环境（Tauri）：调用 tauri-plugin-notification 发送系统通知
 * 浏览器环境：回退到 Notification Web API
 *
 * 提示音：使用 Web Audio API 合成简短提示音，无需音频文件
 */

import type { NotificationPreferences } from "@/types";

const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * 发送系统通知（弹窗）
 * @param title 通知标题
 * @param body 通知正文
 * @param prefs 用户通知偏好（仅当 prefs.popup 为 true 时发送）
 */
export async function sendNotification(
  title: string,
  body: string,
  prefs: NotificationPreferences,
): Promise<void> {
  if (!prefs.popup) return;

  try {
    if (isTauri) {
      // 桌面环境：使用 Tauri notification 插件
      const { sendNotification: tauriNotify } = await import(
        "@tauri-apps/plugin-notification"
      );
      tauriNotify({ title, body });
    } else if (
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      // 浏览器环境：使用 Web Notification API
      new Notification(title, { body });
    }
  } catch (e) {
    console.error("发送系统通知失败：", e);
  }
}

/**
 * 请求通知权限（浏览器环境需要）
 */
export async function requestNotificationPermission(): Promise<void> {
  if (
    !isTauri &&
    typeof Notification !== "undefined" &&
    Notification.permission === "default"
  ) {
    try {
      await Notification.requestPermission();
    } catch {
      // 忽略权限请求失败
    }
  }
}

/**
 * 播放提示音
 * 使用 Web Audio API 合成简短提示音，无需音频文件
 * @param prefs 用户通知偏好（仅当 prefs.sound 为 true 时播放）
 */
export function playSound(prefs: NotificationPreferences): void {
  if (!prefs.sound) return;

  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    // 简短的两音节提示音（880Hz → 1320Hz）
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, ctx.currentTime);
    oscillator.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);

    gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + 0.25);

    // 自动关闭 AudioContext 释放资源
    oscillator.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch (e) {
    console.error("播放提示音失败：", e);
  }
}

/**
 * 综合通知：同时发送弹窗通知和提示音
 */
export async function notify(
  title: string,
  body: string,
  prefs: NotificationPreferences,
): Promise<void> {
  await sendNotification(title, body, prefs);
  playSound(prefs);
}
