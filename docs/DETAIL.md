# Codex code mode

Adds the independent **Codex · Code mode** preset to DSH. Select it from **Agent presets** before sending the first message in a new session. The session title confirms the preset after the task starts.

- Compose shell and file operations with JavaScript in `exec`; `ALL_TOOLS` lists the current step's tool signatures.
- Call `sleep`, questions and subagent collaboration directly.
- Use the current DSH model, skills, workspace, permissions, sandbox, approvals and plan mode. Poll long-running commands with `write_stdin`; there is no interactive PTY.
- Requests, compaction and UI remain DSH-owned. Answers are not guaranteed to match Codex.
