# Codex 编程模式

为 DSH 增加两个独立预设。在新建任务发送第一条消息前，从「Agent 预设」选择；任务开始后可在标题栏确认。

- `Codex · PTC 模式`（`codex-ptc`，更适合计划明确的任务）在 `exec` 中用 JavaScript 编排工具；`ALL_TOOLS` 显示当前步骤可用的工具和参数。带 `exec_command` 和 `write_stdin` 兼容层。
- `Codex · 标准模式`（`codex`，更适合开放式、研究型任务）直接暴露 DSH 原生工具。没有 `exec`、`ALL_TOOLS`、`text()`/`image()` helper 或兼容别名。
- 两者都可直接调用 `sleep`、`summary`、提问、计划模式和子代理协作工具。
- 两者都沿用当前 DSH 模型、技能、工作区、权限、沙箱、审批、计划模式、压缩和界面，不保证与 Codex 的回答一致。
