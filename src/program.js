// This function is serialized into the PTC program, never invoked on the host.
async function run(native, inspect, bindings, program) {
  const tools = Object.create(null)
  const catalog = new Map()
  for (const { name, description } of bindings) {
    tools[name] = (args = {}) => native[name](args)
    catalog.set(name, description)
  }
  function alias(name, description, call) {
    if (catalog.has(name)) return
    tools[name] = call
    catalog.set(name, description)
  }
  function check(args, allowed) {
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Expected an argument object')
    for (const key of Object.keys(args)) {
      if (!allowed.includes(key)) throw new Error(`Unsupported parameter: ${key}`)
    }
  }
  function limits({ yield_time_ms: wait = 10000, max_output_tokens: tokens = 10000 }) {
    if (!Number.isFinite(wait) || wait < 0) throw new Error('Invalid yield_time_ms')
    if (!Number.isSafeInteger(tokens) || tokens <= 0) throw new Error('Invalid max_output_tokens')
    const start = Date.now()
    return {
      wait,
      result(output, fields) {
        const limit = tokens * 4 // Approximate, in addition to DSH's own limits.
        return {
          output: output.length > limit ? `${output.slice(0, limit)}\n[output truncated]` : output,
          wall_time_seconds: (Date.now() - start) / 1000,
          ...fields,
        }
      },
    }
  }

  const shell = tools.bash ?? tools.pwsh
  if (shell) alias('exec_command', 'Run {cmd, description?, workdir?, yield_time_ms?, max_output_tokens?} via DSH. No PTY or escalation. Returns output and exit_code or a string session_id.', async args => {
    check(args, ['cmd', 'description', 'workdir', 'yield_time_ms', 'max_output_tokens', 'tty', 'login', 'sandbox_permissions'])
    if (args.tty !== undefined && args.tty !== false) throw new Error('Unsupported tty: no PTY')
    if (args.login !== undefined && args.login !== false) throw new Error('Unsupported login shell')
    if (args.sandbox_permissions !== undefined && args.sandbox_permissions !== 'use_default') {
      throw new Error('Unsupported sandbox_permissions: use the native DSH approval flow')
    }
    const { wait, result } = limits(args)
    const response = await shell({
      description: args.description ?? 'Run command in the current workspace',
      command: args.cmd,
      timeoutMs: Math.min(30000, Math.max(250, wait)),
      ...(args.workdir !== undefined && { workdir: args.workdir }),
    })
    if (response.jobId) return result(response.output ?? '', { session_id: response.jobId })
    const stream = s => s.truncated ? `${s.text}\n[output truncated: ${s.spillPath ?? 'unavailable'}]` : s.text
    const output = [stream(response.stdout), stream(response.stderr)].filter(Boolean).join('\n')
    const { exitCode, signal, timedOut, aborted, stopped, sandbox } = response
    return result(output, { exit_code: exitCode, signal, timedOut, aborted, stopped, sandbox })
  })
  if (tools.job_output) alias('write_stdin', 'Poll {session_id, chars?: "", yield_time_ms?, max_output_tokens?}. Cannot write to stdin.', async args => {
    check(args, ['session_id', 'chars', 'yield_time_ms', 'max_output_tokens'])
    if (args.chars !== undefined && args.chars !== '') throw new Error('write_stdin only supports empty chars (polling)')
    if (typeof args.session_id !== 'string' || !args.session_id) throw new Error('Expected a DSH job id string in session_id')
    const { wait, result } = limits(args)
    const { job, text } = await tools.job_output({
      job_id: args.session_id, wait: wait > 0, ...(wait > 0 && { timeout_ms: wait }),
    })
    if (['running', 'stopping'].includes(job.status)) return result(text, { session_id: job.id })
    const exit = /^exit code: (-?\d+)$/.exec(job.detail)
    return result(text, { exit_code: exit ? Number(exit[1]) : null, status: job.status, detail: job.detail })
  })
  if (tools.apply_patch) {
    const patch = tools.apply_patch
    tools.apply_patch = args => patch(typeof args === 'string' ? { input: args } : args)
    catalog.set('apply_patch', `${catalog.get('apply_patch')} Also accepts a raw patch string.`)
  }
  if (tools.read_image) alias('view_image', 'Read {path} and display with image(result). image_url is a DSH Image handle.', async args => {
    check(args, ['path'])
    return { image_url: await tools.read_image({ file_path: args.path }) }
  })
  alias('clock__curr_time', 'Get {current_time} in UTC.', async (args = {}) => {
    check(args, [])
    return { current_time: new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC' }
  })
  if (tools.ask_user_question) alias('message_user__request_user_input', catalog.get('ask_user_question'), tools.ask_user_question)
  if (tools.get_goal) alias('goals__get_goal', catalog.get('get_goal'), tools.get_goal)
  if (tools.create_goal) alias('goals__create_goal', 'Create a DSH goal with {objective}. No token_budget.', args => {
    check(args, ['objective'])
    return tools.create_goal(args)
  })
  if (tools.get_goal && tools.update_goal) alias('goals__update_goal', 'Update the current DSH goal with {status: "paused" | "complete" | "blocked", blocked_reason?}.', async args => {
    check(args, ['status', 'blocked_reason'])
    if (!['paused', 'complete', 'blocked'].includes(args.status)) throw new Error('Unsupported goal status')
    if (args.status === 'blocked' && !args.blocked_reason?.trim()) throw new Error('DSH requires blocked_reason')
    const { goal } = await tools.get_goal({})
    if (!goal) throw new Error('No current DSH goal')
    return tools.update_goal({
      goal_id: goal.id, revision: goal.revision, action: args.status === 'paused' ? 'pause' : args.status,
      ...(args.blocked_reason !== undefined && { blocked_reason: args.blocked_reason }),
    })
  })

  const text = value => inspect(typeof value === 'string' ? value : JSON.stringify(value) ?? String(value))
  const image = value => {
    const handle = value?.image_url ?? value
    if (!handle || typeof handle !== 'object') throw new Error('image requires a DSH Image handle, not a URL')
    inspect(handle)
  }
  await program(tools, text, image, Array.from(catalog, ([name, description]) => ({ name, description })))
}

export function wrapProgram(code, bindings) {
  const catalog = bindings.map(({ name, description }) => ({ name, description }))
  return `await (${run})(tools, inspect, ${JSON.stringify(catalog)}, async (tools, text, image, ALL_TOOLS) => {\n${code}\n})`
}
