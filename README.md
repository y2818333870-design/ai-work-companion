# AI 工作伴侣

基于 **Tauri 2.0 + React 18 + TypeScript + TailwindCSS + Zustand + shadcn/ui** 的桌面端 AI 工作助手，集成每日任务清单、AI 对话、文件操作与数据看板。

> 仓库地址：https://github.com/y2818333870-design/ai-work-companion

---

## 功能特性

- **任务管理**：创建、编辑、删除、完成任务，支持优先级（高/中/低）、逾期提醒、项目分类、标签与文件绑定。
- **AI 对话助手**：支持 OpenAI / DeepSeek 等兼容 OpenAI API 的模型，可在设置中配置 API Key、Base URL 与模型名称。
- **AI 工具调用（Function Calling）**：AI 可通过审批流程执行本地桌面操作，包括：
  - 创建 Excel / CSV 文件
  - 创建文件夹
  - 读写文本、CSV、Excel 文件
  - 修改 Excel 单元格内容
- **AI 文件助手**：选择工作目录后，让 AI 帮你批量处理文件。
- **每日规划与报表**：生成每日计划、统计任务完成情况、输出周报/月报数据看板。
- **数据导入导出**：支持 JSON 格式备份与恢复任务、项目、对话数据。

---

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端框架 | React 18 + TypeScript 5.8 |
| 构建工具 | Vite 6 |
| 样式 | TailwindCSS 3 + shadcn/ui |
| 状态管理 | Zustand 5 |
| 桌面框架 | Tauri 2.0 |
| 后端 | Rust |
| 数据库 | SQLite + sqlx |
| 加密 | AES-256-GCM（API Key 等敏感配置） |
| 图标 | Lucide React |

---

## 快速开始

### 环境要求

- [Node.js](https://nodejs.org/) 18+
- [Rust](https://www.rust-lang.org/tools/install) 1.78+
- Windows / macOS / Linux（当前主要在 Windows 下开发测试）

### 安装依赖

```bash
npm install
```

### 开发运行

启动前端开发服务器 + Tauri 桌面窗口（热重载）：

```bash
npm run tauri:dev
```

### 构建生产包

```bash
npm run tauri:build
```

构建产物位于 `src-tauri/target/release/bundle/`。

### 常用脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 仅启动 Vite 前端开发服务器 |
| `npm run build` | 构建前端产物到 `dist/` |
| `npm run check` | TypeScript 类型检查 |
| `npm run lint` | ESLint 检查 |
| `npm run tauri:dev` | 启动 Tauri 开发窗口 |
| `npm run tauri:build` | 构建安装包 |

---

## 使用指南

### 1. 首次打开

运行 `npm run tauri:dev` 或安装包后启动应用，进入设置页：

1. 选择 **AI 提供商**：OpenAI / DeepSeek / 自定义兼容 OpenAI API 的服务。
2. 填写 **API Key**、**Base URL** 与 **模型名称**。
3. 点击保存，API Key 会被 AES-256-GCM 加密存储。

### 2. 任务管理

- 左侧任务面板可查看今日任务、全部任务、逾期任务。
- 点击任务可编辑标题、描述、优先级、截止日期、项目与标签。
- 支持拖拽或按钮完成/延期/删除任务。
- 可给任务绑定本地文件或文件夹，方便集中管理资料。

### 3. AI 对话助手

- 在主界面右侧或底部打开 AI 对话窗口。
- 输入自然语言指令，例如：
  - “帮我总结一下今天的任务”
  - “在桌面创建一个名为 `report.xlsx` 的文件，表头是 日期,任务,状态”
  - “在桌面新建一个文件夹叫 `项目资料`”
- 当 AI 需要执行文件操作时，会弹出**工具调用审批窗口**，显示要执行的工具与参数。
- 你可以：
  - **允许**：执行该工具。
  - **拒绝**：跳过该工具。
  - **修改参数**：如果某个参数为空或不正确，可在审批窗口直接编辑后再允许。

### 4. AI 工具调用说明

AI 目前可调用以下工具：

| 工具名 | 用途 |
|--------|------|
| `create_excel_file` | 在指定文件夹创建 Excel/CSV 文件 |
| `create_folder` | 在指定路径创建文件夹（递归创建父目录） |
| `write_file_content` | 写入内容到文件，父目录不存在时自动创建 |
| `read_file_content` | 读取文本、CSV、Excel 等文件内容 |
| `edit_excel_cell` | 修改 Excel/CSV 单元格内容 |

**安全限制**：所有文件操作只能发生在应用数据目录、用户主目录或 Public 目录内，防止 AI 越权访问系统路径。

### 5. AI 文件助手

- 在文件助手面板选择一个工作目录。
- 输入批量处理指令，例如“把目录下所有 txt 文件合并成一个 summary.txt”。
- AI 会生成操作预览，确认后再执行。

### 6. 每日规划与报表

- 每日规划：根据当前任务生成今日待办计划。
- 统计看板：查看任务完成率、优先级分布、逾期趋势。
- 周报/月报：导出 Excel 或文本格式的工作报告。

### 7. 数据导入导出

- 设置中支持导出全部数据为 JSON 文件备份。
- 支持从 JSON 文件恢复任务、项目、对话记录。

---

## 项目结构

```
ai-work-companion/
├── src/                          # 前端源码
│   ├── components/               # React 组件
│   ├── stores/                   # Zustand 状态管理
│   ├── lib/                      # 工具函数与 Tauri 命令封装
│   ├── types/                    # TypeScript 类型定义
│   ├── App.tsx                   # 应用根组件
│   └── main.tsx                  # 入口
├── src-tauri/                    # Tauri / Rust 后端
│   ├── src/
│   │   ├── ai/                   # AI 提供商封装（OpenAI 兼容）
│   │   ├── commands_*.rs         # Tauri 命令
│   │   ├── tools.rs              # AI 工具定义
│   │   ├── models.rs             # 数据模型
│   │   ├── db.rs                 # SQLite 数据库
│   │   ├── crypto.rs             # 加密模块
│   │   └── main.rs               # 后端入口
│   ├── capabilities/             # Tauri 权限配置
│   └── tauri.conf.json           # Tauri 配置
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── README.md
```

---

## 注意事项

- API Key 等敏感信息**不会**上传到 GitHub，已通过 `.gitignore` 排除 `.env`、SQLite 数据库和 Tauri 构建产物。
- 当前应用主要针对 Windows 桌面环境测试，macOS / Linux 可能需要额外适配路径与权限。
- 若遇到 AI 工具调用失败，请检查：
  1. API Key 是否有效。
  2. 模型是否支持 Function Calling。
  3. 目标路径是否在允许范围内（应用数据目录、用户主目录或 Public 目录）。

---

## License

MIT
