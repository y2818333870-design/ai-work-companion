import { create } from "zustand";
import { toast } from "sonner";
import type {
  AppSettings,
  ModelConfig,
  NotificationPreferences,
  ConnectionTestResult,
  Theme,
} from "@/types";
import { invoke } from "@/lib/tauri-commands";

interface SettingsStore extends AppSettings {
  loading: boolean;
  testingId: string | null;

  loadSettings: () => Promise<void>;
  saveApiConfig: (config: ModelConfig) => Promise<void>;
  removeApiConfig: (id: string) => Promise<void>;
  setActiveModel: (modelId: string) => void;
  setTheme: (theme: Theme) => void;
  setNotifications: (prefs: Partial<NotificationPreferences>) => void;
  testConnection: (config: ModelConfig) => Promise<ConnectionTestResult>;
  persist: () => Promise<void>;
}

/** 将主题应用到 <html> */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", isDark);
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  apiConfigs: [],
  activeModelId: null,
  notifications: { popup: true, sound: false, autoStart: false },
  theme: "light",
  loading: false,
  testingId: null,

  loadSettings: async () => {
    set({ loading: true });
    try {
      const settings = await invoke<AppSettings>("get_settings");
      set({
        apiConfigs: settings.apiConfigs,
        activeModelId: settings.activeModelId,
        notifications: settings.notifications,
        theme: settings.theme,
      });
      applyTheme(settings.theme);
    } catch (e) {
      toast.error("加载设置失败", { description: String(e) });
    } finally {
      set({ loading: false });
    }
  },

  saveApiConfig: async (config) => {
    const exists = get().apiConfigs.some((c) => c.id === config.id);
    set((s) => ({
      apiConfigs: exists
        ? s.apiConfigs.map((c) => (c.id === config.id ? config : c))
        : [...s.apiConfigs, config],
      activeModelId: s.activeModelId ?? config.id,
    }));
    await get().persist();
    toast.success(exists ? "模型配置已更新" : "已添加模型配置", {
      description: config.label,
    });
  },

  removeApiConfig: async (id) => {
    set((s) => ({
      apiConfigs: s.apiConfigs.filter((c) => c.id !== id),
      activeModelId: s.activeModelId === id ? null : s.activeModelId,
    }));
    await get().persist();
    toast.success("已删除模型配置");
  },

  setActiveModel: (modelId) => {
    set({ activeModelId: modelId });
    void get().persist();
  },

  setTheme: (theme) => {
    set({ theme });
    applyTheme(theme);
    void get().persist();
  },

  setNotifications: (prefs) => {
    const prev = get().notifications;
    const next = { ...prev, ...prefs };
    set({ notifications: next });
    void get().persist();
    // 开机自启动需要同步到系统
    if (next.autoStart !== prev.autoStart) {
      void invoke(next.autoStart ? "enable_autostart" : "disable_autostart").catch((e) => {
        console.error("设置开机自启动失败", e);
        toast.error("设置开机自启动失败", { description: String(e) });
      });
    }
  },

  testConnection: async (config) => {
    set({ testingId: config.id });
    try {
      const result = await invoke<ConnectionTestResult>(
        "test_connection",
        { config },
      );
      if (result.success) {
        toast.success("连接测试成功", { description: result.message });
      } else {
        toast.error("连接测试失败", { description: result.message });
      }
      return result;
    } catch (e) {
      toast.error("连接测试异常", { description: String(e) });
      return { success: false, message: String(e) };
    } finally {
      set({ testingId: null });
    }
  },

  persist: async () => {
    const { apiConfigs, activeModelId, notifications, theme } = get();
    await invoke("save_settings", {
      settings: { apiConfigs, activeModelId, notifications, theme },
    });
  },
}));
