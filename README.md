# nodecli

macOS 和 Ubuntu 终端中的 Gemini 多轮对话客户端。需要 Node.js 22.12 或更高版本、UTF-8 交互式终端和 PostgreSQL。

## 安装与运行

在项目目录执行以下命令。已有 .env 时保留原配置。

```sh
npm ci
cp -n .env.example .env
chmod 600 .env
# 在 .env 填好数据库连接信息后启动
npm start
```

npm ci 自动编译。修改源码后执行 `npm run build`。如需在任意目录运行 `nodecli`，在项目目录执行一次 `npm link`。配置文件始终从项目根目录读取，同名环境变量优先。

| 环境变量 | 说明 |
| --- | --- |
| GEMINI_BASE_URL | 默认 https://proxy.njhska.top:8080 ，填写中转根地址，不含 /v1beta |
| GEMINI_MODEL | 默认 gemini-3.8-flash |
| DATABASE_URL | 必填，形如 postgresql://user:password@host:5432/db，密码中的 @ 写成 %40 |

首次启动自动执行 schema.sql，创建 nodecli_conversations 和 nodecli_messages 两张表及索引。数据库账号需要相应建表权限。所有使用同一数据库和 schema 的客户端共享历史，消息和系统提示词以明文存储。请勿提交 .env。

## 键盘

- Enter 换行。先按 Esc，再按 Enter 发送。以 / 开头的命令直接按 Enter 执行。
- 方向键移动，Home 和 End 移到当前显示行的首尾，也可用 Ctrl+A 和 Ctrl+E。Backspace 向前删除，Delete 向后删除。
- macOS 支持 Cmd+V。Ubuntu 支持 Ctrl+V。终端自行处理粘贴时使用终端的剪贴板。若程序收到 Ctrl+V 键码，Wayland 需要安装 wl-clipboard，X11 需要安装 xclip 或 xsel。
- SSH 环境请在本地终端把 Ctrl+V 绑定为粘贴。远端进程无法直接读取本机剪贴板。支持 bracketed paste 的终端可以整段粘贴多行文本。
- Ctrl+C 清空输入或取消生成。输入时 Ctrl+D 退出。

## 命令

| 命令 | 作用 |
| --- | --- |
| /system 内容 | 设置当前会话系统提示词，省略内容可查看 |
| /model 模型名 | 切换模型，省略名称可查看 |
| /new | 清屏，清空上下文和系统提示词，使用默认模型 |
| /clear | 只清屏 |
| /list | 选取 ID 最大的 50 条，按 ID 升序显示 |
| /list 关键词 | 按标题 LIKE 模糊搜索，% 和 _ 保留通配语义，全部按 ID 升序显示 |
| /resume last | 恢复最大 ID 的会话 |
| /resume 123 | 恢复指定会话及上次保存的模型、系统提示词，只展示排版后的历史 |
| /help、/exit | 帮助、退出 |

首轮完整回答后，以问题开头 20 个字素作为标题，去除首尾空白并将换行合并为空格。每轮成功后同时保存模型、系统提示词和一对消息。取消、异常断流或写库失败的轮次不会加入上下文。每次请求会将当前系统提示词和全部历史消息发送给配置的代理。不会自动裁剪超长会话。

## 输出与排错

通过 Node.js fetch 调用 Gemini 官方 REST 接口 `POST /v1beta/models/{model}:streamGenerateContent?alt=sse`，使用 @google/genai 的响应类型。请求不带 API Key。代理必须支持原生 SSE、googleSearch 工具和最终 STOP 标记。连接超时时可用 `curl -I --max-time 15 https://proxy.njhska.top:8080/` 检查网络和端口可达性。

先流式展示原文，再展示 Markdown。支持表格、代码高亮、常见 LaTeX 上下标、分数、根号和希腊字母，以及 mermaid 围栏中的流程图。复杂表达式或无法解析的图形可能保留源码。宽图建议放大终端。

模型按需搜索。根据 groundingMetadata 中的查询、网页来源和搜索入口判断是否使用搜索。缺少证据时显示未知。Token 取自 usageMetadata，缺失字段显示横线。

## 测试

- `npm test` 编译并测试输入编辑、Markdown、流式分片和中断处理。
- 设置 TEST_DATABASE_URL 后执行 `npm test` 会额外运行 PostgreSQL 临时表集成测试。
- `node test/terminal.js` 在交互式终端中使用模拟回答和模拟数据库，便于离线检查按键和输出。
