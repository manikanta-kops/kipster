// Serves this checkout as a local `next` release so first-run setup can install it before a real release.
//   node scripts/local-catalog.mjs [--identity <codesign identity>] [--port 43190]
// Builds and packs Core, the adapters, the model providers, the installer (with its Kipster backend app
// signed by the given identity) and the installed @kipster/plugins, then serves
// http://127.0.0.1:<port>/v1/{next,stable,releases}.json and the tarballs until stopped.
import { execFileSync } from 'node:child_process'
import { createReadStream, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { digest } from '../installer/src/files.mjs'
import { packages } from './release.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const identity = option('--identity', '-')
const port = Number(option('--port', '43190'))
const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
const version = `0.1.0-next.${stamp}`
const run = (program, list, cwd = root) => execFileSync(program, list, { cwd, stdio: ['ignore', 'inherit', 'inherit'] })
const out = mkdtempSync(join(tmpdir(), 'kipster-local-catalog-'))

run('npm', ['run', 'build', '-w', 'core'])
for (const dir of ['adapters/claude-cli', 'adapters/codex-cli', 'adapters/embedding-llama-cpp', 'adapters/transcription-transcribe-cpp']) run('npm', ['run', 'build', '-w', dir])
run('node', ['installer/native/build.mjs', '--identity', identity])

/** Packs one directory at the local version, pointing its @kipster dependencies at the same version. */
function pack(dir, keepVersion = false) {
  const work = mkdtempSync(join(tmpdir(), 'kipster-pack-'))
  run('npm', ['pack', '--ignore-scripts', '--pack-destination', work], join(root, dir))
  const original = execFileSync('/bin/ls', [work]).toString().trim()
  run('tar', ['-xzf', join(work, original), '-C', work])
  const manifestPath = join(work, 'package/package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (!keepVersion) {
    manifest.version = version
    for (const field of ['dependencies', 'peerDependencies']) {
      for (const name of Object.keys(manifest[field] ?? {})) if (name.startsWith('@kipster/') && name !== '@kipster/plugins') manifest[field][name] = version
    }
  }
  delete manifest.scripts
  delete manifest.devDependencies
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  const packed = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', out], { cwd: join(work, 'package') }).toString())[0].filename
  rmSync(work, { recursive: true, force: true })
  return { name: manifest.name, version: manifest.version, file: join(out, packed) }
}

const base = `http://127.0.0.1:${port}/v1/`
const catalog = { schemaVersion: 1, packages: {} }
const files = new Map()
const add = async ({ name, version: packageVersion, file }) => {
  const route = '/v1/files/' + basename(file)
  files.set(route, file)
  catalog.packages[name] = { package: name, version: packageVersion, prerelease: packageVersion.includes('-'), files: [{ name: basename(file), url: base + 'files/' + basename(file), ...await digest(file) }] }
}
for (const pkg of packages().filter(item => !item.app)) await add(pack(pkg.dir))
await add(pack('node_modules/@kipster/plugins', true))
const history = { schemaVersion: 1, packages: Object.fromEntries(Object.entries(catalog.packages).map(([name, entry]) => [name, [entry]])) }

createServer((request, response) => {
  const path = (request.url ?? '').split('?')[0]
  if (path === '/v1/next.json' || path === '/v1/stable.json') return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(catalog))
  if (path === '/v1/releases.json') return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(history))
  if (files.has(path)) return createReadStream(files.get(path)).pipe(response.writeHead(200))
  response.writeHead(404).end()
}).listen(port, '127.0.0.1', () => console.log(`Local release ${version} at ${base}`))
