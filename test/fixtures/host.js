import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { prompt } from '../../src/prompt.js'

const cwd = process.cwd()
assert.equal(process.env.DSH_HOME, join(cwd, 'dsh'))
const host = process.env.DSH_INSTALL_DIR
const requireHost = createRequire(join(host, 'package.json'))
const { runProfile } = await import(pathToFileURL(join(host, 'lib/profile-boot.js')))
const { createLaunchEnvironmentSnapshot } = await import(pathToFileURL(requireHost.resolve('@deepseek-ai/dsh-launch-environment')))

// Use the SDK's Web-equivalent preset services without the stdio server or live reload.
const patch = readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
const entry = new URL('../../src/index.js', import.meta.url).href
const disabled = ['sdk-app-startup', 'sdk-jsonrpc-server', 'schedule', 'hmr']
writeFileSync('probe.yml', [
  patch.replace('@gooftoken/dsh-codex', entry),
  ...disabled.map(id => `- id: ${id}\n  disabled: true`),
].join('\n'))

const { ctx } = await runProfile({
  profile: 'sdk-preset', args: [], patchFiles: ['probe.yml'],
  environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]),
})
const { ToolStep } = requireHost('@deepseek-ai/dsh-tools/pipeline')
const handles = []
async function mount(agentPreset) {
  const handle = await ctx.agents.create({
    sessionId: `session-${crypto.randomUUID()}`,
    meta: { cwd, agentPreset },
    agentOptions: { provider: 'probe', model: 'probe' },
    setup: async scope => { await ctx.agentPresets.mount(scope, agentPreset) },
  })
  handles.push(handle)
  const { agent } = handle
  ctx.permissionPresets.set(agent.session, 'read-only')
  ctx.approval.setPolicy(agent, 'never')
  return step(agent)
}

async function step(agent) {
  const toolStep = ToolStep.capture(ctx.tools, agent)
  const assembled = await agent.ctx.systemPrompt.assemble({
    scope: agent, session: agent.session, modelSelection: agent.model.current(), toolStep,
  })
  return { agent, toolStep, names: assembled.tools.map(tool => tool.name), sections: assembled.sections }
}

async function call({ agent, toolStep }, name, args) {
  const { results } = await ctx.tools.execute({
    agent, toolStep, signal: AbortSignal.timeout(15000),
    calls: [{ type: 'tool-call', id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }],
  })
  const { result } = results[0]
  return { ...result, text: result.content.map(part => part.text).join('') }
}

try {
  const codex = await mount('codex')
  const standard = await mount('standard')
  const personas = codex.sections.filter(section => section.name === 'deployment:persona-prefix')
  assert.equal(personas.length, 1)
  assert.equal(personas[0].text, prompt.trim())
  const sdk = codex.sections.find(section => section.name === 'codex:code-mode')
  assert.match(sdk.text, /tools\.exec_command/)
  assert.match(sdk.text, /ALL_TOOLS/)
  assert.match(sdk.text, /interface ToolArgsMap/)
  assert.ok(!codex.sections.some(section => section.name === 'tools:ptc-only'))
  assert.ok(!standard.sections.some(section => section.name === 'codex:code-mode'))
  assert.ok(!standard.sections.some(section => section.text === prompt.trim()))
  assert.ok(standard.names.includes('read') && !standard.names.includes('exec'))
  assert.ok(codex.names.includes('exec') && codex.names.includes('list_agents'))
  assert.ok(!codex.names.includes('read') && !codex.names.includes('run_code'))
  for (const name of ['sleep', 'spawn_agent', 'subagent_fork', 'interrupt_agent', 'ask_user_question']) {
    assert.ok(codex.names.includes(name), name)
  }
  assert.equal((await call(codex, 'sleep', { duration_ms: 1 })).isError, false)
  assert.equal((await call(codex, 'read', { file_path: 'probe.yml' })).isError, true)
  const unavailable = await call(standard, 'exec', { code: 'text(1)', description: 'Check isolation' })
  assert.equal(unavailable.isError, true, unavailable.text)
  assert.match(unavailable.text, /unknown tool "exec"/i)

  const agents = await call(codex, 'list_agents', {})
  assert.equal(agents.isError, false, agents.text)
  assert.ok(agents.value.agents.length > 0)
  const exec = code => call(codex, 'exec', { code, description: 'Run probe' })
  const catalog = await exec('text(ALL_TOOLS.map(tool => tool.name))')
  assert.equal(catalog.isError, false, catalog.text)
  const nested = JSON.parse(catalog.text)
  assert.ok(nested.includes('exec_command') && nested.includes('read'))
  assert.ok(!nested.includes('list_agents') && !nested.includes('exec'))
  const result = await exec('text(await tools.exec_command({cmd:"printf ok"}))')
  assert.equal(result.isError, false, result.text)
  const command = JSON.parse(result.text)
  assert.equal(command.exit_code, 0)
  assert.equal(command.output.trim(), 'ok')

  const denied = await exec('text(await tools.write({file_path:"forbidden.txt", content:"blocked"}))')
  assert.equal(denied.isError, true, denied.text)
  assert.equal(existsSync('forbidden.txt'), false)
  assert.match(denied.text, /read-only|permission|denied|sandbox/i)

  const restrict = codex.agent.ctx.tools.restrict({ deny: ['read'] })
  const withdrawn = await exec('text(await tools.read({file_path:"probe.yml"}))')
  assert.equal(withdrawn.isError, true, withdrawn.text)
  const restricted = await step(codex.agent)
  restrict()
  const frozen = await call(restricted, 'exec', { code: 'text(typeof tools.read)', description: 'Check step bindings' })
  assert.equal(frozen.text.trim(), 'undefined')

  ctx.permissionPresets.set(codex.agent.session, 'workspace-write')
  ctx.approval.setPolicy(codex.agent, 'never')
  const run = async code => {
    const result = await call(await step(codex.agent), 'exec', { code, description: 'Test workspace operations' })
    assert.equal(result.isError, false, result.text)
    return result.text
  }
  const patch = '*** Begin Patch\n*** Add File: check.txt\n+workspace-ok\n*** End Patch'
  await run(`text(await tools.apply_patch(${JSON.stringify(patch)}))`)
  assert.equal(readFileSync('check.txt', 'utf8').trim(), 'workspace-ok')
  assert.match(await run('text(await tools.read({file_path:"check.txt"}))'), /workspace-ok/)
  const job = JSON.parse(await run('text(await tools.exec_command({cmd:"sleep 1 && printf done",yield_time_ms:250}))'))
  assert.ok(job.session_id, JSON.stringify(job))
  const poll = await run(`text(await tools.write_stdin({session_id:${JSON.stringify(job.session_id)},chars:""}))`)
  assert.match(JSON.parse(poll).output, /done/)
  console.log('codex host probe passed')
} finally {
  for (const handle of handles.reverse()) await handle.dispose()
  await ctx.fiber.dispose()
}
