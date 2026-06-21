import { create } from "zustand";
import { invoke } from "@/lib/tauri-commands";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type AiFileStage =
  | "idle"
  | "parsing"
  | "reading"
  | "planning"
  | "executing"
  | "verifying"
  | "done"
  | "error";

export interface AiFileProgress {
  stage: AiFileStage;
  message: string;
  done: boolean;
  result?: string;
}

export interface AiFileOperation {
  action: string;
  file: string;
  sheet?: string;
  cell?: string;
  value?: unknown;
  values?: unknown[];
  type?: string;
  headers?: string[];
  oldText?: string;
  newText?: string;
  text?: string;
}

interface AiFileAgentStore {
  folderPath: string | null;
  files: string[];
  expanded: boolean;
  processing: boolean;
  progress: AiFileProgress;

  toggleExpanded: () => void;
  selectFolder: () => Promise<void>;
  setFolder: (path: string | null, files?: string[]) => void;
  executeTask: (input: {
    taskId?: string;
    instruction: string;
    folderPath?: string;
    filePaths?: string[];
  }) => Promise<void>;
  resetProgress: () => void;
}

export const useAiFileAgentStore = create<AiFileAgentStore>((set, get) => ({
  folderPath: null,
  files: [],
  expanded: true,
  processing: false,
  progress: { stage: "idle", message: "", done: true },

  toggleExpanded: () => set((s) => ({ expanded: !s.expanded })),

  selectFolder: async () => {
    try {
      const isTauri =
        typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
      let folderPath = "";
      if (isTauri) {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selected = await open({ directory: true });
        if (typeof selected !== "string") return;
        folderPath = selected;
      } else {
        folderPath = window.prompt("输入文件夹路径（mock）", "D:/Projects") ?? "";
      }
      if (!folderPath) return;
      const res = await invoke<{ folderPath: string; files: string[] }>(
        "select_working_folder",
        { folderPath },
      );
      set({ folderPath: res.folderPath, files: res.files, expanded: true });
    } catch (e) {
      console.error("选择工作文件夹失败", e);
    }
  },

  setFolder: (folderPath, files = []) => set({ folderPath, files }),

  executeTask: async (input) => {
    if (get().processing) return;
    set({ processing: true, progress: { stage: "parsing", message: "解析用户指令", done: false } });

    const isTauri =
      typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
    let unlisten: UnlistenFn | null = null;

    const handleProgress = (payload: AiFileProgress) => {
      set({ progress: payload });
      if (payload.done) {
        set({ processing: false });
        if (unlisten) void unlisten();
      }
    };

    if (isTauri) {
      unlisten = await listen<AiFileProgress>("ai-file-progress", (event) => {
        handleProgress(event.payload);
      });
    } else {
      const handler = (e: Event) => {
        const payload = (e as CustomEvent<AiFileProgress>).detail;
        handleProgress(payload);
      };
      window.addEventListener("awc:ai-file-progress", handler);
      unlisten = () => window.removeEventListener("awc:ai-file-progress", handler);
    }

    try {
      await invoke("execute_ai_file_task", input);
    } catch (e) {
      set({
        processing: false,
        progress: { stage: "error", message: String(e), done: true },
      });
      if (unlisten) void unlisten();
    }
  },

  resetProgress: () =>
    set({ processing: false, progress: { stage: "idle", message: "", done: true } }),
}));
