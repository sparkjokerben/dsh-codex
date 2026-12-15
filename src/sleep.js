import { setTimeout as delay } from 'node:timers/promises'

export function sleepTool(ctx, defineTool) {
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort())
  return defineTool({
    name: 'sleep', host: 'independent',
    description: 'Pause until new input arrives or the duration elapses. Returns elapsed milliseconds.',
    parameters: { duration_ms: { type: 'integer', required: true, description: '1 to 43200000 ms.' } },
    output: {
      schema: { type: 'integer' },
      render: (_, elapsed) => [{ type: 'text', text: `${elapsed} ms` }],
    },
    async execute({ duration_ms }, { agent, signal }) {
      if (duration_ms < 1 || duration_ms > 43_200_000) throw new RangeError('Expected 1 to 43200000 ms')
      const start = performance.now()
      const wake = new AbortController()
      const cancel = AbortSignal.any([signal, lifetime.signal])
      const offInput = ctx.on('agent/inbox/inserted', event => {
        if (event.agent === agent && agent.inbox.nextStep.length) wake.abort()
      })
      const offDispose = ctx.on('agent/disposed', event => {
        if (event.agent === agent) wake.abort()
      })
      try {
        if (!agent?.inbox.nextStep.length) {
          await delay(duration_ms, null, { signal: AbortSignal.any([cancel, wake.signal]) })
        }
      } catch (error) {
        if (!wake.signal.aborted) throw error
      } finally {
        offDispose()
        offInput()
      }
      cancel.throwIfAborted()
      return Math.round(performance.now() - start)
    },
  })
}
