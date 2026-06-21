import { useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useChatStore } from "@/stores/chatStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useTaskStore } from "@/stores/taskStore";

/**
 * 应用根组件
 * 方案B 三区分离布局：单页面，无路由
 */
export default function App() {
  const initChat = useChatStore((s) => s.init);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const fetchTasks = useTaskStore((s) => s.fetchTasks);
  const fetchProjects = useTaskStore((s) => s.fetchProjects);
  const autoDeferYesterdayTasks = useTaskStore(
    (s) => s.autoDeferYesterdayTasks,
  );

  // 应用启动时初始化
  useEffect(() => {
    void initChat();
    void loadSettings();
    void fetchProjects();
    // 先自动顺延昨日未完成任务，再加载今日任务
    void autoDeferYesterdayTasks().finally(() => {
      void fetchTasks();
    });

    return () => {
      useChatStore.getState().dispose();
    };
  }, [initChat, loadSettings, fetchTasks, fetchProjects, autoDeferYesterdayTasks]);

  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
