import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { wrapProgram } from '../src/program.js'

// Run fixed test programs in a separate process; PTC bindings need not be enumerable.
function execute(code, replies) {
  const bindings = Object.keys(replies).map(name => ({ name, description: `DSH ${name}` }))
  const input = `
    const calls = [], output = [], replies = ${JSON.stringify(replies)}
    const inspect = value => output.push(value)
    const tools = new Proxy({}, {
      ownKeys() { throw new Error('Cannot enumerate bindings') },
      get(_, name) { return async args => {
        calls.push([name, args])
        const reply = replies[name].shift()
        if (reply.error) throw new Error(reply.error)
        return reply
      } },
    })
    ${wrapProgram(code, bindings)}
    process.stdout.write(JSON.stringify({ calls, output }))
  `
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module'], { input, encoding: 'utf8' }))
}

test('catalog reflects current bindings and preserves native tools and alias collisions', () => {
  const { calls, output } = execute(`
    text(ALL_TOOLS)
    text(await tools.exec_command({cmd: 'native'}))
    text(await tools.clock__curr_time())
    return // trailing comment
  `, { bash: [], exec_command: ['native result'] })
  assert.deepEqual(JSON.parse(output[0]).map(tool => tool.name), ['bash', 'exec_command', 'clock__curr_time'])
  assert.equal(output[1], 'native result')
  assert.match(JSON.parse(output[2]).current_time, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC$/)
  assert.deepEqual(calls, [['exec_command', { cmd: 'native' }]])
})

test('exec_command maps foreground shell output, limits, nonzero exit and sandbox state', () => {
  const { calls, output } = execute(`
    text(await tools.exec_command({cmd: 'pwd', workdir: 'src', description: 'Check directory', yield_time_ms: 1}))
    text(await tools.exec_command({cmd: 'pwd', max_output_tokens: 1}))
  `, { bash: [
    { stdout: { text: 'here' }, stderr: { text: 'denied' }, exitCode: 1, sandbox: { denied: true } },
    { stdout: { text: 'abcde' }, stderr: { text: '' }, exitCode: 0 },
  ] })
  assert.deepEqual(calls[0], ['bash', { command: 'pwd', workdir: 'src', description: 'Check directory', timeoutMs: 250 }])
  const first = JSON.parse(output[0])
  assert.equal(first.exit_code, 1)
  assert.equal(first.sandbox.denied, true)
  assert.equal(first.output, 'here\ndenied')
  assert.ok(first.wall_time_seconds >= 0)
  assert.equal(JSON.parse(output[1]).output, 'abcd\n[output truncated]')
})

test('a promoted pwsh job can be polled without inventing a success code', () => {
  const { calls, output } = execute(`
    const start = await tools.exec_command({cmd: 'Get-Date'})
    text(start)
    const next = await tools.write_stdin({session_id: start.session_id, chars: '', yield_time_ms: 0})
    text(next)
    text(await tools.write_stdin({session_id: next.session_id, yield_time_ms: 500}))
    text(await tools.write_stdin({session_id: 'second'}))
  `, {
    pwsh: [{ kind: 'promoted', jobId: 'pwsh-1', output: 'start' }],
    job_output: [
      { text: 'more', job: { id: 'pwsh-1', status: 'running' } },
      { text: 'end', job: { status: 'completed', detail: 'exit code: 9' } },
      { text: '', job: { status: 'failed', detail: 'failed to start' } },
    ],
  })
  const [start, next, done, failed] = output.map(value => JSON.parse(value))
  assert.equal(start.session_id, 'pwsh-1')
  assert.equal(start.output, 'start')
  assert.equal(next.output, 'more')
  assert.deepEqual(calls[1], ['job_output', { job_id: 'pwsh-1', wait: false }])
  assert.deepEqual(calls[2], ['job_output', { job_id: 'pwsh-1', wait: true, timeout_ms: 500 }])
  assert.equal(done.exit_code, 9)
  assert.equal(done.session_id, undefined)
  assert.equal(failed.exit_code, null)
  assert.equal(failed.status, 'failed')
})

test('raw patches, native objects, question aliases and image handles pass through DSH', () => {
  const { calls, output } = execute(`
    await tools.apply_patch('patch')
    await tools.apply_patch({input: 'native patch'})
    image(await tools.view_image({path: 'a.png'}))
    await tools.message_user__request_user_input({questions: []})
  `, { apply_patch: [{}, {}], read_image: [{ attachmentId: 'img' }], ask_user_question: [{}] })
  assert.deepEqual(calls, [
    ['apply_patch', { input: 'patch' }], ['apply_patch', { input: 'native patch' }],
    ['read_image', { file_path: 'a.png' }], ['ask_user_question', { questions: [] }],
  ])
  assert.deepEqual(output, [{ attachmentId: 'img' }])
})

test('goal aliases use DSH id and revision and propagate rejection without retry', () => {
  const { calls, output } = execute(`
    await tools.goals__create_goal({objective: 'finish'})
    try { await tools.goals__update_goal({status: 'paused'}) } catch (e) { text(e.message) }
  `, { create_goal: [{}], get_goal: [{ goal: { id: 'goal', revision: 7 } }], update_goal: [{ error: 'revision mismatch' }] })
  assert.deepEqual(calls, [
    ['create_goal', { objective: 'finish' }], ['get_goal', {}],
    ['update_goal', { goal_id: 'goal', revision: 7, action: 'pause' }],
  ])
  assert.deepEqual(output, ['revision mismatch'])
})

test('unsupported arguments fail before dispatch and denied commands are not retried', () => {
  const { calls, output } = execute(`
    for (const args of [{tty:true}, {shell:'foo'}, {sandbox_permissions:'require_escalated'}, {prefix_rule:[]}, {}]) {
      try { await tools.exec_command({cmd: 'pwd', ...args}) } catch (e) { text(e.message) }
    }
    try { await tools.write_stdin({session_id:'job', chars:'x'}) } catch (e) { text(e.message) }
    try { await tools.goals__create_goal({objective:'x', token_budget: 1}) } catch (e) { text(e.message) }
  `, { bash: [{ error: 'approval denied' }], job_output: [], create_goal: [] })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'bash')
  for (const [i, pattern] of [/tty/, /shell/, /sandbox_permissions/, /prefix_rule/, /approval denied/, /empty chars/, /token_budget/].entries()) {
    assert.match(output[i], pattern)
  }
})
