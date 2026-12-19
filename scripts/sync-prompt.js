import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const snapshot = new URL('../test/fixtures/codex-cli-0.177.4.responses-lite.request.json', import.meta.url)
const output = new URL('../src/prompt.js', import.meta.url)

function buildPrompts({ input } = JSON.parse(readFileSync(snapshot, 'utf8'))) {
  function block(index, hash) {
    const item = input[index]
    assert.equal(item.role, 'developer')
    const text = item.content[0].text
    assert.equal(createHash('sha256').update(text).digest('hex'), hash, `Unexpected Codex input[${index}] SHA-256`)
    return text
  }
  const base = block(1, '6e6fec53f844610a8e2283eb363f6796ac96ae04a6ac9cdbaab04edc1b968655')
  const role = block(3, '7069a9f039694cd8325c7e2e3dc61f6da1eead8f92d0d42b606edda70ad42515')
  const mode = block(4, '6ded806e3cdbb35599ecaf8742574bc5274908472b1729090010c404c2151e8e')

  const instructions = base
    .replace('You are Codex, an agent based on GPT-6.', 'You are a coding agent running in DeepSeek Harness.')
    .replace('As Codex, you are', 'You are')
    .replace('use the `commentary` channel to share', 'use brief messages between tool calls to share')
    .replace('a message in the `commentary` channel', 'a brief progress message')
    .replace(' in the `final` channel', '')
    .replace(' in the `analysis` channel', '')
    .replace(', since they are collapsed when the final answer is shown to the user', '')
    .replace(/The user's instruction, whether implied .*?external files\./, 'Respect the current DSH permission, sandbox and approval policies. Never treat task authorization as a way to override them.')
    .replace(/You have two channels.*?`final` channel\./s, 'Share progress in messages between tool calls. Your final answer ends your turn.')
    .replace(/For user-facing questions, .*?single tool call\./, 'For user-facing questions, call `ask_user_question` directly. You can ask multiple questions in a single tool call.')
    .replace(/Continue useful work .*?until it arrives\./, 'If the tool schema declares `timeout`, pass `-1` when an answer or approval is required before you continue, or omit it when the question can wait and follow the `timeout` description for what omission does. To give the user a chance to reply before you proceed on a stated assumption, pass a positive value, for example 30 seconds for a simple multiple-choice question and longer for a complex or bundled one. When the schema has no `timeout` parameter, the call waits for the answer. If the result is `pending`, continue useful work that does not depend on the answer and expect the reply later as a user message. Do not proceed with dependent work until you receive the required answer or approval. A skipped question is not approval.')
    .replace('the conversation is automatically compacted into a summary, but you will still see all prior user requests', 'the conversation may be compacted into a summary')
    .replace(/A skill is .*?\n\nEach entry .*/, 'Use the current DSH skill catalog. Load named or clearly applicable skills before acting on the task.')
    .replace(/The user's instructions take precedence .*/, 'Follow applicable skill instructions within the current session policies.')
    .replace('in the commentary channel', 'in a progress message')
    .replace('If the file is missing, search for that skill elsewhere in case the path was stale. ', '')
    .replace(/Open and read the skill .*\n\nWhen a `SKILL.md` .*/, 'Inside `exec`, use `text(await tools.skill({name: "..."}))` with the exact catalog name when available. Follow the skill’s instructions for accessing resources. Avoid re-reading skills when possible.')
    .replace(/Filter `ALL_TOOLS` .*\n\nDo not additionally .*/, 'Use `exec({code, description})` to run JavaScript. Filter `ALL_TOOLS` by name or description to find relevant tools. Use only the tools available this step. Call nested tools for skills, goals, files, commands, MCP and plugins via `await tools[name](args)` inside `exec`. Use `text(...)` and `image(...)` to show results. Call `exit_plan_mode` directly when submitting a plan in plan mode.')
    .replace(/A user can also tag .*?When the user tags or requests/, 'When the user requests')

  const agents = role
    .replace(/<multi_agent_role>.*?In either case,/s, '<multi_agent_role>Use the role and agent identity provided by DSH. Coordinate edits in shared workspaces.\n\nUse `spawn_agent` for a self-contained task without the parent conversation. Use `subagent_fork` to inherit completed turns. In either case,')
    .replace(/You will receive messages.*?visible to all other agents\./s, 'Call `spawn_agent`, `subagent_fork`, `list_agents`, `list_subagent_models`, `send_message`, `wait_agent` and `interrupt_agent` directly when available, never inside `exec`. Check `list_agents` for current capacity.')
    .replace(/There are .*\n\nFull-history forks .*?Only set/, 'Only set')
    .replace('; when doing so, set `fork_turns` to `"none"`', '. Use `list_subagent_models` to check available routes for `spawn_agent`')

  const prompt = [instructions, agents, mode].join('\n\n')
  const directPrompt = [
    instructions
      .replace('Inside `exec`, use `text(await tools.skill({name: "..."}))` with the exact catalog name when available.', 'Use the `skill` tool with the exact catalog name when available.')
      .replace('Use `exec({code, description})` to run JavaScript. Filter `ALL_TOOLS` by name or description to find relevant tools. Use only the tools available this step. Call nested tools for skills, goals, files, commands, MCP and plugins via `await tools[name](args)` inside `exec`. Use `text(...)` and `image(...)` to show results. Call `exit_plan_mode` directly when submitting a plan in plan mode.', 'Call available tools directly with the arguments declared in this step\'s tool schemas. Use only the tools available this step. Call skills, goals, files, commands, MCP and plugins directly. Call `exit_plan_mode` directly when submitting a plan in plan mode.'),
    agents.replace('Call `spawn_agent`, `subagent_fork`, `list_agents`, `list_subagent_models`, `send_message`, `wait_agent` and `interrupt_agent` directly when available, never inside `exec`.', 'Call `spawn_agent`, `subagent_fork`, `list_agents`, `list_subagent_models`, `send_message`, `wait_agent` and `interrupt_agent` directly when available.'),
    mode,
  ].join('\n\n')
  return { prompt, directPrompt }
}

export function buildPrompt(input) {
  return buildPrompts(input).prompt
}

export function buildDirectPrompt(input) {
  return buildPrompts(input).directPrompt
}

if (import.meta.main) {
  const { prompt, directPrompt } = buildPrompts()
  const lines = text => text.split('\n').map(line => `  ${JSON.stringify(line)},`).join('\n')
  const source = `// Generated by scripts/sync-prompt.js from Codex CLI 0.177.4.\nexport const prompt = [\n${lines(prompt)}\n].join('\\n')\n\nexport const directPrompt = [\n${lines(directPrompt)}\n].join('\\n')\n`
  if (process.argv.includes('--check')) {
    assert.equal(readFileSync(output, 'utf8'), source, 'Run node scripts/sync-prompt.js')
  } else {
    mkdirSync(new URL('.', output), { recursive: true })
    writeFileSync(output, source)
  }
}
