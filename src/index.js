import { createRequire } from 'node:module'
import { prompt } from './prompt.js'
import { wrapProgram } from './program.js'
import { sleepTool } from './sleep.js'

export const inject = ['tools', 'systemPrompt', 'ptcRuntime']

// summary's preview/confirm handshake needs a step boundary, which a program cannot cross.
const direct = new Set([
  'exec', 'sleep', 'ask_user_question', 'exit_plan_mode', 'cua_run_code',
  'spawn_agent', 'subagent_fork', 'list_subagent_models', 'list_agents',
  'send_message', 'wait_agent', 'interrupt_agent', 'summary',
])

// Read only the scoped source supplied by setRoot. Reading ctx.tools here would recurse.
function view(source, topLevel) {
  const matches = name => direct.has(name) === topLevel
  return {
    get: (name, scope) => matches(name) ? source.get(name, scope) : undefined,
    getAll: scope => source.getAll(scope).filter(tool => matches(tool.name)),
  }
}

const description = `Run JavaScript with top-level await. Provide code and a short description of the action in the user's language. Use text(value) for output, image(value) for images. Local variables last one call. Await every operation. Use Promise.all for independent reads. Tool failures reject with ToolCallError. ALL_TOOLS is the current step's array of available tool names, descriptions and argument signatures. Call collaboration, user input, and context tools directly, outside exec.`

function guidance(names) {
  const hints = ['## Code mode', 'Use exec for the following tools. Call them as await tools.name(args).']
  if (names.has('bash') || names.has('pwsh')) {
    hints.push('text(await tools.exec_command({cmd:"pwd"})) returns output and exit_code or a session_id. Optional workdir, yield_time_ms, max_output_tokens. No interactive PTY.')
  }
  if (names.has('job_output')) hints.push('Poll a job with text(await tools.write_stdin({session_id, chars:""})).')
  if (names.has('apply_patch')) hints.push('Pass the patch as a string to tools.apply_patch(patch).')
  if (names.has('read_image')) hints.push('Use image(await tools.view_image({path})).')
  hints.push('Read UTC with tools.clock__curr_time({}). For additional signatures, search ALL_TOOLS.',
    `Native bindings: ${[...names].sort().join(', ')}`)
  return hints.join('\n')
}

export function apply(ctx, { hostAnchor }) {
  const host = createRequire(hostAnchor)
  const { NativeToolRegistry } = host('@deepseek-ai/dsh-tools/pipeline')
  const { defineTool } = host('@deepseek-ai/dsh-tools')
  const { PtcToolRegistry, jsonSchemaToTs } = host('@deepseek-ai/dsh-tool-registry-ptc')
  const source = new NativeToolRegistry('Codex scoped tools')
  const program = new PtcToolRegistry(ctx, { name: 'exec', host: 'bound', description })
  program.include(view(source, false))

  // Decorate only our entry. Keep its identity, dynamic schema, guards and dispatch log.
  const entry = program.get('exec')
  const execute = entry.execute.bind(entry)
  entry.execute = (args, run) => {
    if (typeof args?.code !== 'string') return execute(args, run)
    const catalog = program.bindings(run.agent, run.toolStep).map(tool => ({
      name: tool.name,
      description: `${tool.description}\nArguments: ${jsonSchemaToTs(tool.parameters, 0)}`,
    }))
    return execute({ ...args, code: wrapProgram(args.code, catalog) }, run)
  }

  ctx.effect(function* () {
    yield ctx.tools.include(program)
    yield ctx.tools.register(sleepTool(ctx, defineTool))
    yield ctx.tools.setRoot({
      register: tool => source.register(tool),
      include: registry => source.include(registry),
      ...view(source, true),
    })
    yield ctx.systemPrompt.section({
      name: 'deployment:persona-prefix', interpolate: false, text: prompt,
      order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    })
    yield ctx.systemPrompt.section({
      name: 'codex:code-mode', interpolate: false,
      order: ctx.systemPrompt.getSectionOrder('TOOLS_SDK'),
      text: ({ toolStep }) => {
        if (!program.declaredBy(toolStep)) return ''
        const bindings = program.bindings(toolStep.agent, toolStep)
        const sdk = program.renderSdk(toolStep)
        const declaration = sdk.slice(sdk.indexOf('```ts'))
        return `${guidance(new Set(bindings.map(tool => tool.name)))}\n\n# Tool declarations\nThe declarations below are the program-only tools available in this step. Only call them through \`await tools.name(args)\`. Use the \`exec\` schema for its outer call.\n\n${declaration}`
      },
    })
  }, 'codex.code-mode')
}
