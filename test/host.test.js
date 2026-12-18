import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempDisposableSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const host = process.env.DSH_INSTALL_DIR && resolve(process.env.DSH_INSTALL_DIR)
const required = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).engines.dsh
const installed = host && existsSync(join(host, 'package.json')) && JSON.parse(readFileSync(join(host, 'package.json')))
const compatible = installed?.name === '@deepseek-ai/dsh'
  && createRequire(join(host, 'package.json'))('semver').satisfies(installed.version, required, { includePrerelease: true })

test('DSH Host mounts PTC and direct codex presets, dispatches calls, and isolates scopes', {
  skip: compatible ? false : `Set DSH_INSTALL_DIR to a @deepseek-ai/dsh installation matching ${required}`,
}, () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'dsh-codex-host-'))
  try {
    const cwd = realpathSync(dir.path)
    const fixture = fileURLToPath(new URL('./fixtures/host.js', import.meta.url))
    const probe = spawnSync(process.execPath, [fixture], {
      cwd,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        PATH: process.env.PATH,
        HOME: cwd,
        USERPROFILE: cwd,
        DSH_HOME: join(cwd, 'dsh'),
        DSH_INSTALL_DIR: host,
        DSH_TELEMETRY_DISABLED: '1',
      },
    })
    if (probe.error) throw probe.error
    const output = `${probe.stdout}\n${probe.stderr}`
    assert.equal(probe.status, 0, output)
    assert.match(probe.stdout, /codex host probe passed/, output)
  } finally {
    dir.remove()
  }
})
