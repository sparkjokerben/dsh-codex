# @gooftoken/dsh-codex

DeepSeek Harness 的 Codex 编程模式预设。基于 Codex CLI 0.177.4 的 `gpt-6.3-astra` Responses Lite 抓取快照，把行为规则和代码编排方式适配到 DSH 0.3.0-rc.3，不依赖 Codex CLI。

## 安装

```sh
dsh plugin --profile web add @gooftoken/dsh-codex
```

也可以在 DSH 的「插件 → 添加插件」中选择本地插件目录。新建任务，发送首条消息前，在「Agent 预设」中选择 **Codex · Code mode**；任务开始后可在标题栏确认。设为默认在「设置 → Agent 预设 → 自定义」中操作。

## 使用

- `exec({code, description})` 通过 DSH PTC 运行 JavaScript。用 `text(ALL_TOOLS)` 查看当前步骤可用的工具和参数，用 `text(await tools.exec_command({cmd:"pwd"}))` 执行命令，用 `tools.apply_patch(patch)` 提交补丁。图片使用 DSH 句柄。
- `sleep`、`ask_user_question`、`exit_plan_mode`、`spawn_agent`、`subagent_fork`、`list_agents`、`list_subagent_models`、`send_message`、`wait_agent`、`interrupt_agent` 可直接调用，不放进 `exec`。
- 长命令可返回字符串 `session_id`。`tools.write_stdin({session_id, chars:""})` 只能轮询，不支持交互式 PTY 或非空输入。没有 Codex 的 `// @exec:` 调度和 `wait` 单元恢复接口。
- `ask_user_question` 会等待回答，不是 Codex 的异步消息。目标沿用 DSH 的版本检查，不支持 Codex 的 token 预算。
- 模型、技能、工作区、角色、权限、沙箱、审批、计划模式、压缩和界面由 DSH 提供。不会自动切换模型，也不保证与 Codex 的回答一致。

## 开发验证

在包目录用 Node 24 运行：

```sh
npm run sync:prompt -- --check
npm run test:run
npm run test:dist
```

提示词由 `scripts/sync-prompt.js` 从 `test/fixtures/codex-cli-0.177.4.responses-lite.request.json` 生成，三个源区块各自校验 SHA-256。提示词测试和代码适配测试无需外部依赖；`DSH_INSTALL_DIR` 指向匹配的 DSH 安装时，宿主测试还会运行真实装配、工具调用和权限边界检查，否则跳过。宿主测试不调用外部模型。

Apache-2.0 licensed.
