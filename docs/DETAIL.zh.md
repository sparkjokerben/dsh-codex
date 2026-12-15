# Codex 编程模式

为 DSH 增加独立的 `Codex · Code mode` 预设。在新建任务发送第一条消息前，从「Agent 预设」选择；任务开始后可在标题栏确认。

- 在 `exec` 中用 JavaScript 组合文件和命令操作；`ALL_TOOLS` 显示当前步骤可用的工具和参数。
- `sleep`、提问和子代理协作可直接调用。
- 沿用当前 DSH 模型、技能、工作区、权限、沙箱、审批和计划模式。长命令可用 `write_stdin` 轮询，不提供交互式 PTY。
- 请求协议、压缩和界面沿用 DSH，不保证与 Codex 的回答一致。
