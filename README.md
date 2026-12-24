# @gooftoken/dsh-codex

DeepSeek Harness 的 Codex 编程模式插件，提供 PTC 和标准模式两个预设。基于 Codex CLI 0.177.4 的 `gpt-6.3-astra` Responses Lite 抓取快照，把行为规则和工具使用方式适配到 DSH 0.4.0-alpha.1，不依赖 Codex CLI。

## 安装

```sh
dsh plugin --profile web add @gooftoken/dsh-codex
```

也可以在 DSH 的「插件 → 添加插件」中选择本地插件目录。新建任务，发送首条消息前，在「Agent 预设」中选择：

- **Codex · PTC 模式**（`codex-ptc`，更适合计划明确的任务）：通过 `exec` 运行 JavaScript 编排工具。
- **Codex · 标准模式**（`codex`，更适合开放式、研究型任务）：直接使用 DSH 原生工具。

任务开始后可在标题栏确认。设为默认在「设置 → Agent 预设 → 自定义」中操作。

## 使用

两种模式均直接调用 `ask_user_question`。工具 schema 声明 `timeout` 时，需要答案或批准才能继续就传 `-1` 同步等待，可以等待时省略并按 `timeout` 描述处理（安装 `@gooftoken/dsh-async-ask` 后省略即立即返回 `pending`），想给用户留回答时间就传正数，例如简单多选题 30 秒。schema 没有 `timeout` 参数时调用会等待回答。收到 `pending` 后继续不依赖回答的工作，跳过或超时不代表批准。

### Codex · PTC 模式

- `exec({code, description})` 通过 DSH PTC 运行 JavaScript。用 `text(ALL_TOOLS)` 查看当前步骤可用的工具和参数，用 `text(await tools.exec_command({cmd:"pwd"}))` 执行命令，用 `tools.apply_patch(patch)` 提交补丁。图片使用 DSH 句柄。
- `sleep`、`ask_user_question`、`exit_plan_mode`、`summary`、`spawn_agent`、`subagent_fork`、`list_agents`、`list_subagent_models`、`send_message`、`wait_agent`、`interrupt_agent` 可直接调用，不放进 `exec`。
- 长命令可返回字符串 `session_id`。`tools.write_stdin({session_id, chars:""})` 只能轮询，不支持交互式 PTY 或非空输入。没有 Codex 的 `// @exec:` 调度和 `wait` 单元恢复接口。
- 目标沿用 DSH 的版本检查，不支持 Codex 的 token 预算。

### Codex · 标准模式

- 不提供 `exec`。直接调用当前步骤暴露的 DSH 工具，例如 `read`、`write`、`apply_patch`、`glob`、`grep`、`skill`，命令工具是 `bash` 或 `pwsh`。
- 没有 `ALL_TOOLS`、`text()`、`image()` 或 Codex 的 `exec_command` / `write_stdin` 兼容别名；工具名和参数就是 DSH 的原生 schema。
- `sleep`、提问、计划模式和子代理工具保持直接调用。
- 如果宿主启用了 CUA，它可能另行提供 `cua_run_code`；该工具由 CUA 自己注入，不属于本插件的 `exec`。

两个版本都使用当前 DSH 模型、技能、工作区、角色、权限、沙箱、审批、计划模式、压缩和界面。不会自动切换模型，也不保证与 Codex 的回答一致。

## 开发验证

在包目录用 Node 24 运行：

```sh
npm run sync:prompt -- --check
npm run test:run
npm run test:dist
```

提示词由 `scripts/sync-prompt.js` 从 `test/fixtures/codex-cli-0.177.4.responses-lite.request.json` 生成 PTC 和直接工具两份，三个源区块各自校验 SHA-256。提示词测试和代码适配测试无需外部依赖；`DSH_INSTALL_DIR` 指向匹配的 DSH 安装时，宿主测试还会运行真实装配、工具调用和权限边界检查，否则跳过。宿主测试不调用外部模型。

Apache-2.0 licensed.
