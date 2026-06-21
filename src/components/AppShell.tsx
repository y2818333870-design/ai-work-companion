import { useState, useRef, useCallback, useEffect } from "react";
import { LeftTaskPanel } from "./LeftTaskPanel";
import { RightToolbar } from "./RightToolbar";
import { FilePreviewArea } from "./FilePreviewArea";
import { AIChatArea } from "./AIChatArea";
import { ResizableDivider } from "./ResizableDivider";
import { SettingsDialog } from "./SettingsDialog";

/** 文件预览区最小高度 */
const MIN_PREVIEW_HEIGHT = 150;
/** AI 对话区最小高度 */
const MIN_CHAT_HEIGHT = 200;
/** 分割线高度 */
const DIVIDER_HEIGHT = 6;

/**
 * 应用外壳：方案B 三区分离布局
 * - 左侧任务面板（35%，280-380px）
 * - 右侧工作区：工具栏（52px）+ 文件预览区（45%）+ 可拖拽分割线 + AI对话区（55%）
 */
export function AppShell() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewHeight, setPreviewHeight] = useState(0);
  const [chatHeight, setChatHeight] = useState(0);
  const rightContentRef = useRef<HTMLDivElement>(null);

  // 初始化高度比例：预览 45%，对话 55%
  const initLayout = useCallback(() => {
    const el = rightContentRef.current;
    if (!el) return false;
    const total = el.clientHeight - DIVIDER_HEIGHT;
    if (total <= 0) return false;
    const preview = Math.round(total * 0.45);
    const chat = total - preview;
    setPreviewHeight(Math.max(MIN_PREVIEW_HEIGHT, preview));
    setChatHeight(Math.max(MIN_CHAT_HEIGHT, chat));
    return true;
  }, []);

  // 首次挂载后初始化布局，若容器尚未获得高度则重试
  useEffect(() => {
    if (previewHeight > 0) return;
    let attempts = 0;
    const tryInit = () => {
      if (initLayout() || attempts >= 10) return;
      attempts += 1;
      setTimeout(tryInit, 50);
    };
    const timer = setTimeout(tryInit, 50);
    return () => clearTimeout(timer);
  }, [previewHeight, initLayout]);

  // 拖拽分割线回调
  const handleResize = useCallback(
    (deltaPx: number) => {
      const el = rightContentRef.current;
      if (!el) return;
      const total = el.clientHeight - DIVIDER_HEIGHT;
      let newPreview = previewHeight + deltaPx;
      let newChat = chatHeight - deltaPx;

      // 边界约束
      if (newPreview < MIN_PREVIEW_HEIGHT) {
        newChat -= MIN_PREVIEW_HEIGHT - newPreview;
        newPreview = MIN_PREVIEW_HEIGHT;
      }
      if (newChat < MIN_CHAT_HEIGHT) {
        newPreview -= MIN_CHAT_HEIGHT - newChat;
        newChat = MIN_CHAT_HEIGHT;
      }
      // 总高度约束
      if (newPreview + newChat > total) {
        newChat = total - newPreview;
      }
      setPreviewHeight(newPreview);
      setChatHeight(newChat);
    },
    [previewHeight, chatHeight],
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg text-ink">
      {/* 左侧任务面板 */}
      <LeftTaskPanel />

      {/* 右侧工作区 */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* 工具栏 */}
        <RightToolbar onOpenSettings={() => setSettingsOpen(true)} />

        {/* 右侧内容区（上下分割） */}
        <div
          ref={rightContentRef}
          className="flex flex-1 flex-col overflow-hidden"
        >
          {previewHeight > 0 && (
            <>
              <FilePreviewArea height={previewHeight} />
              <ResizableDivider onResize={handleResize} />
            </>
          )}
          <AIChatArea
            height={previewHeight > 0 ? chatHeight : undefined}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      </div>

      {/* 设置弹窗 */}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}
