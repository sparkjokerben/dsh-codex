#!/usr/bin/env node
/**
 * Structural smoke check of the published bundle: manifest, inert Host entry,
 * locales, detail documents and icon.
 */
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

async function readText(name) {
  try {
    return await readFile(join(packageDir, name), 'utf8')
  } catch (error) {
    problems.push(`${name} is missing or unreadable: ${error.message}`)
    return undefined
  }
}

let manifest = {}
try {
  manifest = JSON.parse((await readText('package.json')) ?? '{}')
} catch (error) {
  problems.push(`package.json is invalid: ${error.message}`)
}

if (manifest.name !== '@gooftoken/dsh-codex') problems.push(`unexpected package name: ${String(manifest.name)}`)
if (!/^\d+\.\d+\.\d+/.test(manifest.version)) problems.push(`unexpected version: ${String(manifest.version)}`)
if (manifest.license !== 'Apache-2.0') problems.push('license must be Apache-2.0')
if (manifest.private === true) problems.push('package must not be private')
if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') problems.push('dsh.bundle.patch must be "./cordis.patch.yml"')
if (manifest.exports?.['./direct'] !== './src/direct.js') problems.push('the direct plugin must be exported at ./direct')
if (manifest.icon !== './assets/icon.svg' || manifest.exports?.['./icon'] !== './assets/icon.svg') {
  problems.push('icon must point at assets/icon.svg')
}

const entry = await readText('src/index.js')
if (entry !== undefined) {
  const plugin = await import(pathToFileURL(join(packageDir, 'src/index.js')).href)
  if (typeof plugin.apply !== 'function') problems.push('apply must be exported')
  if (!Array.isArray(plugin.inject) || plugin.inject.includes('tools') === false || plugin.inject.includes('systemPrompt') === false) {
    problems.push('inject must include tools and systemPrompt')
  }
}

const direct = await import(pathToFileURL(join(packageDir, 'src/direct.js')).href)
if (typeof direct.apply !== 'function') problems.push('the direct plugin must export apply')
if (!Array.isArray(direct.inject) || direct.inject.includes('tools') === false || direct.inject.includes('systemPrompt') === false) {
  problems.push('the direct plugin inject must include tools and systemPrompt')
}
if (direct.inject.includes('ptcRuntime')) problems.push('the direct plugin must not inject ptcRuntime')

for (const name of ['src/index.js', 'src/direct.js', 'src/program.js', 'src/prompt.js', 'src/sleep.js']) {
  const source = await readText(name)
  if (source === undefined) continue
  const leaked = source.match(/(?:from|import)\s*\(?\s*['"]@deepseek-ai\/[^'"]+['"]/g)
  if (leaked !== null) problems.push(`${name} has static runtime host-package imports: ${leaked.join(', ')}`)
}

for (const locale of ['en', 'zh']) {
  const name = `locale/${locale}.json`
  const text = await readText(name)
  if (text === undefined) continue
  try {
    const meta = JSON.parse(text).meta ?? {}
    const expectedDetail = locale === 'zh' ? 'docs/DETAIL.zh.md' : 'docs/DETAIL.md'
    if (typeof meta.title !== 'string' || meta.title.trim() === '') problems.push(`${name}: meta.title must be non-empty`)
    if (typeof meta.description !== 'string' || meta.description.trim() === '') problems.push(`${name}: meta.description must be non-empty`)
    if (meta.detail !== expectedDetail) problems.push(`${name}: meta.detail must be "${expectedDetail}"`)
    else await stat(join(packageDir, meta.detail))
  } catch (error) {
    problems.push(`${name} is invalid: ${error.message}`)
  }
}

try {
  const icon = await stat(join(packageDir, 'assets/icon.svg'))
  if (icon.size > 256 * 1024) problems.push(`assets/icon.svg is too large: ${icon.size} bytes`)
} catch (error) {
  problems.push(`assets/icon.svg is missing or unreadable: ${error.message}`)
}

if (problems.length > 0) {
  console.error(`dsh-codex dist failed:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log('dsh-codex dist OK')
