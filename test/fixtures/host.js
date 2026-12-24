import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { prompt, directPrompt } from '../../src/prompt.js'

const cwd = process.cwd()
assert.equal(process.env.DSH_HOME, join(cwd, 'dsh'))
const host = process.env.DSH_INSTALL_DIR
const requireHost = createRequire(join(host, 'package.json'))
const { runProfile } = await import(pathToFileURL(join(host, 'lib/profile-boot.js')))
const { createLaunchEnvironmentSnapshot } = await import(pathToFileURL(requireHost.resolve('@deepseek-ai/dsh-launch-environment')))

// Use the SDK's Web-equivalent preset services without the stdio server or live reload.
const patch = readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
const entry = new URL('../../src/index.js', import.meta.url).href
const directEntry = new URL('../../src/direct.js', import.meta.url).href
const disabled = ['sdk-app-startup', 'sdk-jsonrpc-server', 'schedule', 'hmr']
writeFileSync('probe.yml', [
  patch.replaceAll('@gooftoken/dsh-codex/direct', directEntry).replaceAll('@gooftoken/dsh-codex', entry),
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
  const ptc = await mount('codex-ptc')
  const direct = await mount('codex')
  const standard = await mount('standard')
  const presets = await ctx.agentPresets.list()
  assert.equal(presets.find(preset => preset.id === 'codex-ptc')?.name, 'Codex · PTC 模式')
  assert.equal(presets.find(preset => preset.id === 'codex-ptc')?.description, '更适合计划明确的任务')
  assert.equal(presets.find(preset => preset.id === 'codex-ptc')?.order, 8)
  assert.equal(presets.find(preset => preset.id === 'codex')?.name, 'Codex · 标准模式')
  assert.equal(presets.find(preset => preset.id === 'codex')?.description, '更适合开放式、研究型任务')
  assert.equal(presets.find(preset => preset.id === 'codex')?.order, 9)
  const inventory = await ctx.agentPresets.compositionInventory()
  const ptcRows = inventory.find(preset => preset.id === 'codex-ptc')?.rows
  const directRows = inventory.find(preset => preset.id === 'codex')?.rows
  assert.equal(ptcRows?.length, directRows?.length)
  assert.match(ptcRows?.[0]?.moduleName ?? '', /src\/index\.js$/)
  assert.match(directRows?.[0]?.moduleName ?? '', /src\/direct\.js$/)
  assert.deepEqual(directRows?.slice(1), ptcRows?.slice(1))
  const personas = ptc.sections.filter(section => section.name === 'deployment:persona-prefix')
  assert.equal(personas.length, 1)
  assert.equal(personas[0].text, prompt.trim())
  const sdk = ptc.sections.find(section => section.name === 'codex:code-mode')
  assert.match(sdk.text, /tools\.exec_command/)
  assert.match(sdk.text, /ALL_TOOLS/)
  // 0.3 宿主渲染单一 ToolArgsMap；0.4 宿主按工具分节列出声明。
  assert.match(sdk.text, /interface ToolArgsMap|Available `run_code` tool/)
  assert.ok(!ptc.sections.some(section => section.name === 'tools:ptc-only'))
  assert.ok(!standard.sections.some(section => section.name === 'codex:code-mode'))
  assert.ok(!standard.sections.some(section => section.text === prompt.trim()))
  assert.ok(standard.names.includes('read') && !standard.names.includes('exec'))
  assert.ok(ptc.names.includes('exec') && ptc.names.includes('list_agents'))
  assert.ok(!ptc.names.includes('read') && !ptc.names.includes('run_code'))
  for (const name of ['sleep', 'spawn_agent', 'subagent_fork', 'interrupt_agent', 'ask_user_question']) {
    assert.ok(ptc.names.includes(name), name)
  }
  const directPersonas = direct.sections.filter(section => section.name === 'deployment:persona-prefix')
  assert.equal(directPersonas.length, 1)
  assert.equal(directPersonas[0].text, directPrompt.trim())
  assert.ok(!direct.sections.some(section => section.name === 'codex:code-mode'))
  assert.ok(!direct.sections.some(section => ['tools:sdk', 'tools:ptc-only'].includes(section.name)))
  for (const name of ['read', 'write', 'edit', 'apply_patch', 'read_image', 'glob', 'grep', 'job_list', 'job_output', 'job_kill', 'skill', 'present', 'create_goal', 'get_goal', 'update_goal', 'ask_user_question', 'spawn_agent', 'subagent_fork', 'list_agents', 'list_subagent_models', 'send_message', 'wait_agent', 'interrupt_agent', 'sleep']) {
    assert.ok(direct.names.includes(name), name)
  }
  assert.ok(direct.names.includes(process.platform === 'win32' ? 'pwsh' : 'bash'))
  assert.ok(!direct.names.includes('exec') && !direct.names.includes('run_code'))
  assert.equal((await call(ptc, 'sleep', { duration_ms: 1 })).isError, false)
  assert.equal((await call(direct, 'sleep', { duration_ms: 1 })).isError, false)
  const directRead = await call(direct, 'read', { file_path: 'probe.yml' })
  assert.equal(directRead.isError, false, directRead.text)
  assert.match(directRead.text, /preset-codex-direct/)
  const directExec = await call(direct, 'exec', { code: 'text(1)', description: 'Check direct mode' })
  assert.equal(directExec.isError, true, directExec.text)
  assert.match(directExec.text, /unknown tool "exec"/i)
  assert.equal((await call(ptc, 'read', { file_path: 'probe.yml' })).isError, true)
  const unavailable = await call(standard, 'exec', { code: 'text(1)', description: 'Check isolation' })
  assert.equal(unavailable.isError, true, unavailable.text)
  assert.match(unavailable.text, /unknown tool "exec"/i)

  const agents = await call(ptc, 'list_agents', {})
  assert.equal(agents.isError, false, agents.text)
  assert.ok(agents.value.agents.length > 0)
  const exec = code => call(ptc, 'exec', { code, description: 'Run probe' })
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

  const restrict = ptc.agent.ctx.tools.restrict({ deny: ['read'] })
  const withdrawn = await exec('text(await tools.read({file_path:"probe.yml"}))')
  assert.equal(withdrawn.isError, true, withdrawn.text)
  const restricted = await step(ptc.agent)
  restrict()
  const frozen = await call(restricted, 'exec', { code: 'text(typeof tools.read)', description: 'Check step bindings' })
  assert.equal(frozen.text.trim(), 'undefined')

  ctx.permissionPresets.set(ptc.agent.session, 'workspace-write')
  ctx.approval.setPolicy(ptc.agent, 'never')
  const run = async code => {
    const result = await call(await step(ptc.agent), 'exec', { code, description: 'Test workspace operations' })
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
  ctx.permissionPresets.set(direct.agent.session, 'workspace-write')
  ctx.approval.setPolicy(direct.agent, 'never')
  const written = await call(await step(direct.agent), 'write', { file_path: 'direct.txt', content: 'direct-ok\n' })
  assert.equal(written.isError, false, written.text)
  assert.equal(readFileSync('direct.txt', 'utf8'), 'direct-ok\n')
  const directPatch = '*** Begin Patch\n*** Add File: direct-patch.txt\n+patched\n*** End Patch'
  const patched = await call(await step(direct.agent), 'apply_patch', { input: directPatch })
  assert.equal(patched.isError, false, patched.text)
  assert.equal(readFileSync('direct-patch.txt', 'utf8').trim(), 'patched')
  console.log('codex host probe passed')
} finally {
  for (const handle of handles.reverse()) await handle.dispose()
  await ctx.fiber.dispose()
}
