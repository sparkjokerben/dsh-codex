# Codex coding presets

Adds two independent presets to DSH. Select one from **Agent presets** before sending the first message in a new session. The session title confirms the preset after the task starts.

- **Codex · PTC 模式** (`codex-ptc`, for well-defined plans) runs JavaScript in `exec`; `ALL_TOOLS` lists the current step's tool signatures. It includes the `exec_command` and `write_stdin` compatibility layer.
- **Codex · 标准模式** (`codex`, for open-ended, research-oriented work) exposes DSH's native tools directly. There is no `exec`, `ALL_TOOLS`, `text()`/`image()` helper, or compatibility alias.
- Both presets call `sleep`, questions, plan mode and subagent collaboration directly.
- Both use the current DSH model, skills, workspace, permissions, sandbox, approvals, plan mode, compaction and UI. Answers are not guaranteed to match Codex.
