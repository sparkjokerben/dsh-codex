import { createRequire } from 'node:module'
import { directPrompt } from './prompt.js'
import { sleepTool } from './sleep.js'

export const inject = ['tools', 'systemPrompt']

export function apply(ctx, { hostAnchor }) {
  const host = createRequire(hostAnchor)
  const { defineTool } = host('@deepseek-ai/dsh-tools')
  ctx.effect(function* () {
    yield ctx.tools.register(sleepTool(ctx, defineTool))
    yield ctx.systemPrompt.section({
      name: 'deployment:persona-prefix', interpolate: false, text: directPrompt,
      order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    })
  }, 'codex.direct')
}
