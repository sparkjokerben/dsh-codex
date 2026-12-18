import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { buildDirectPrompt, buildPrompt } from '../scripts/sync-prompt.js'
import { directPrompt, prompt } from '../src/prompt.js'

const snapshot = new URL('./fixtures/codex-cli-0.177.4.responses-lite.request.json', import.meta.url)
const request = JSON.parse(readFileSync(snapshot, 'utf8'))
const repositoryCapture = new URL('../../../tools/codex-prompt-capture/captures/codex-cli-0.177.4/responses-lite-gpt-6.3-astra/0001.request.json', import.meta.url)

test('generated prompts preserve Codex work rules, headings and delegation policy', () => {
  const base = request.input[1].content[0].text
  assert.equal(prompt, buildPrompt())
  assert.equal(directPrompt, buildDirectPrompt())
  for (const text of [prompt, directPrompt]) {
    assert.deepEqual(text.match(/^#+ .+/gm), base.match(/^#+ .+/gm))
    assert.ok(text.includes(base.slice(base.indexOf('# Rules for getting work done'), base.indexOf('# When to ask for permission'))))
    assert.ok(text.endsWith(request.input[4].content[0].text))
  }
})

test('rejects changes to each source block and ignores session-specific input', () => {
  for (const index of [1, 3, 4]) {
    const changed = structuredClone(request)
    changed.input[index].content[0].text += '!'
    assert.throws(() => buildPrompt(changed), /SHA-256/)
    assert.throws(() => buildDirectPrompt(changed), /SHA-256/)
  }
  const minimal = request.input.map((item, i) => [1, 3, 4].includes(i) ? item : null)
  assert.equal(buildPrompt({ input: minimal }), prompt)
  assert.equal(buildDirectPrompt({ input: minimal }), directPrompt)
  assert.doesNotMatch(prompt, /\/root|\/Users\/|\/tmp\/|concurrency slots|read-only|sandbox_mode|CAPTURE_OK|GPT-6|You are Codex/)
})

test('uses DSH direct tools and JavaScript bindings without Codex-only interfaces', () => {
  for (const name of ['exec({code, description})', 'ALL_TOOLS', 'tools.skill', 'text(', 'image(', 'ask_user_question', 'exit_plan_mode', 'spawn_agent', 'subagent_fork', 'list_agents', 'list_subagent_models', 'send_message', 'wait_agent', 'interrupt_agent']) {
    assert.ok(prompt.includes(name), name)
  }
  assert.match(prompt, /<multi_agent_role>.*directly when available, never inside `exec`.*<\/multi_agent_role>/s)
  assert.doesNotMatch(prompt, /functions\.\w|_async|fork_turns|followup_task|skills\.(list|read)|plugin:\/\/|app:\/\/|`\w+` channel/)
})

test('direct tools variant calls DSH tools without PTC-only instructions', () => {
  for (const name of ['`skill` tool', 'ask_user_question', 'exit_plan_mode', 'spawn_agent', 'subagent_fork', 'list_agents', 'list_subagent_models', 'send_message', 'wait_agent', 'interrupt_agent']) {
    assert.ok(directPrompt.includes(name), name)
  }
  assert.doesNotMatch(directPrompt, /\bexec\b|ALL_TOOLS|await tools\.|tools\.[A-Za-z_$]|\btext\(|\bimage\(/)
})

test('vendored prompt fixture matches the repository capture', { skip: !existsSync(repositoryCapture) }, () => {
  const original = JSON.parse(readFileSync(repositoryCapture, 'utf8'))
  for (const index of [1, 3, 4]) assert.deepEqual(request.input[index], original.input[index])
})
