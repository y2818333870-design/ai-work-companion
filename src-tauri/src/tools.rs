//! AI Function Calling / Tool Use 工具定义
//!
//! 定义 OpenAI 兼容的 function 工具 schema，供 DeepSeek / OpenAI 等模型使用。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// OpenAI Function Calling 格式的单条工具定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolDefinition {
    pub r#type: String,
    pub function: FunctionDef,
}

/// 工具函数元数据
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FunctionDef {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

/// 模型实际返回的 tool_call（内部已展平为前端友好格式）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: serde_json::Value,
}

/// 工具调用执行结果（推送给前端）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResult {
    pub tool_call_id: String,
    pub name: String,
    pub content: String,
    pub success: bool,
}

/// 获取所有可用工具定义
pub fn get_tool_definitions() -> Vec<ToolDefinition> {
    vec![
        ToolDefinition {
            r#type: "function".to_string(),
            function: FunctionDef {
                name: "create_excel_file".to_string(),
                description: "在指定文件夹创建 Excel（CSV）文件".to_string(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "folder_path": {
                            "type": "string",
                            "description": "要创建文件的文件夹路径（必须为有效的绝对路径，如 C:\\Users\\用户名\\Documents。如用户未指定，使用系统提供的工作目录）"
                        },
                        "file_name": {
                            "type": "string",
                            "description": "文件名，可带 .xlsx 扩展名"
                        },
                        "headers": {
                            "type": "array",
                            "items": { "type": "string" },
                            "description": "表头列名列表"
                        }
                    },
                    "required": ["folder_path", "file_name", "headers"]
                }),
            },
        },
        ToolDefinition {
            r#type: "function".to_string(),
            function: FunctionDef {
                name: "edit_excel_cell".to_string(),
                description: "修改 Excel（CSV）单元格内容".to_string(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Excel/CSV 文件路径"
                        },
                        "sheet": {
                            "type": "string",
                            "description": "工作表名称（当前可忽略）"
                        },
                        "cell": {
                            "type": "string",
                            "description": "单元格位置（如 A1）"
                        },
                        "value": {
                            "type": "string",
                            "description": "要写入的值"
                        }
                    },
                    "required": ["file_path", "sheet", "cell", "value"]
                }),
            },
        },
        ToolDefinition {
            r#type: "function".to_string(),
            function: FunctionDef {
                name: "read_file_content".to_string(),
                description: "读取文本、CSV、Excel 等文件内容".to_string(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "文件路径"
                        },
                        "max_lines": {
                            "type": "integer",
                            "description": "最大读取行数，默认不限制"
                        }
                    },
                    "required": ["file_path"]
                }),
            },
        },
        ToolDefinition {
            r#type: "function".to_string(),
            function: FunctionDef {
                name: "write_file_content".to_string(),
                description: "写入内容到文件（自动备份，父目录不存在时自动创建）".to_string(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "文件路径"
                        },
                        "content": {
                            "type": "string",
                            "description": "要写入的内容"
                        },
                        "create_backup": {
                            "type": "boolean",
                            "description": "是否创建 .bak 备份"
                        }
                    },
                    "required": ["file_path", "content"]
                }),
            },
        },
        ToolDefinition {
            r#type: "function".to_string(),
            function: FunctionDef {
                name: "create_folder".to_string(),
                description: "在指定路径创建文件夹（递归创建父目录）".to_string(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "folder_path": {
                            "type": "string",
                            "description": "要创建的文件夹绝对路径（如 C:\\Users\\用户名\\Desktop\\新建文件夹）"
                        }
                    },
                    "required": ["folder_path"]
                }),
            },
        },
    ]
}
