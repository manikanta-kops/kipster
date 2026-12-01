import { randomBytes } from 'node:crypto'
import { appendFile, readFile, readdir, realpath } from 'node:fs/promises'
import { connect } from 'node:net'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { exists, json, privateDirectory, save } from './files.mjs'
import { run } from './process.mjs'
import { install } from './installer.mjs'
import { Database } from './database.mjs'
import { templates } from './services.mjs'
import { onProgress } from './progress.mjs'
import { embeddingRuntime, serverAsset } from './embedding.mjs'
import { transcriptionRuntime } from './transcription.mjs'

/** First-run setup for one Mac. Each step reports whether it is ready, and `fix` makes it ready when it can. */
export const steps = ['ai', 'brew', 'database', 'backend']
export const brewInstall = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
const brew = '/opt/homebrew/bin/brew'
const pgBin = '/opt/homebrew/opt/postgresql@18/bin'
const pgData = '/opt/homebrew/var/postgresql@18'
const corePort = 43120

export function paths(root = join(homedir(), '.kipster')) {
  return { root, home: join(root, 'home'), setup: join(root, 'setup') }
}

/** The person's login-shell PATH, so services and adapters find the same tools they do in Terminal. */
export async function loginPath({ shell = process.env.SHELL || '/bin/zsh', runCommand = run } = {}) {
  try {
    const output = await runCommand(shell, ['-ilc', 'printf "__KIPSTER__%s__KIPSTER__" "$PATH"'], { timeout: 15000, label: 'Login shell' })
    const found = /__KIPSTER__(.*)__KIPSTER__/s.exec(output)?.[1]
    if (found) return found
  } catch { /* fall back below */ }
  return process.env.PATH ?? '/usr/bin:/bin'
}
function withTools(path) {
  const parts = path.split(':').filter(Boolean)
  for (const dir of ['/opt/homebrew/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']) if (!parts.includes(dir)) parts.push(dir)
  return parts.join(':')
}
async function which(name, env) {
  try { return await run('/usr/bin/which', [name], { env, timeout: 10000, label: name }) } catch { return null }
}

async function providers(env) {
  const claude = await which('claude', env), codex = await which('codex', env)
  let claudeIn = false, codexIn = false
  if (claude) {
    try { claudeIn = JSON.parse(await run(claude, ['auth', 'status', '--json'], { env, timeout: 20000, label: 'Claude' })).loggedIn === true } catch { /* not signed in */ }
  }
  if (codex) {
    try { await run(codex, ['login', 'status'], { env, timeout: 20000, label: 'Codex' }); codexIn = true } catch { /* not signed in */ }
  }
  return [
    { id: 'claude-cli', name: 'Claude', installed: !!claude, signedIn: claudeIn, signIn: 'claude auth login' },
    { id: 'codex-cli', name: 'Codex', installed: !!codex, signedIn: codexIn, signIn: 'codex login' },
  ]
}

/** The running PostgreSQL 18 that owns `data`, whatever its port. Another server never matches, even on the same port. */
export async function postgres(env, data = pgData, bin = pgBin) {
  let server
  try {
    const [pid, , , port, socket] = (await readFile(join(data, 'postmaster.pid'), 'utf8')).split('\n')
    process.kill(Number(pid), 0)
    await run(join(bin, 'pg_isready'), ['-q', '-h', socket, '-p', port], { env, timeout: 10000 })
    server = { port: Number(port), socket, bin }
  } catch { return null }
  return await realpath(await sql(server, 'postgres', 'SHOW data_directory', env)) === await realpath(data) ? server : null
}
// Statements go through stdin so passwords never appear in process arguments.
async function sql({ port, socket, bin }, database, statement, env) {
  return run(join(bin, 'psql'), ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', socket, '-p', String(port), '-U', userInfo().username, database], { env, input: statement, timeout: 30000, label: 'PostgreSQL', sanitizeStderr: text => text })
}
const answers = (port, host) => new Promise(resolve => {
  const socket = connect({ port, host, timeout: 2000 })
  socket.once('connect', () => { socket.destroy(); resolve(true) })
  socket.once('timeout', () => { socket.destroy(); resolve(false) })
  socket.once('error', () => resolve(false))
})
const taken = async port => await answers(port, '127.0.0.1') || await answers(port, '::1')
/** Moves a stopped PostgreSQL 18 to a free port when another program uses its own. */
export async function choosePort(env, data = pgData, bin = pgBin) {
  let port = Number(await run(join(bin, 'postgres'), ['-D', data, '-C', 'port'], { env, timeout: 15000, label: 'PostgreSQL settings' }))
  if (!await taken(port)) return port
  // template1, template0 and postgres; anything more belongs to another app that expects this port.
  if ((await readdir(join(data, 'base'))).filter(name => /^\d+$/.test(name)).length > 3) throw new Error(`PostgreSQL 18 cannot start because another program uses its port ${port}, and it already holds other databases. Stop that program, then check again.`)
  while (await taken(port)) port++
  await appendFile(join(data, 'postgresql.conf'), `\nport = ${port} # Kipster setup: the previous port was in use\n`)
  return port
}
export async function databaseReady(files, env, bin = pgBin) {
  if (!await exists(join(files.setup, 'database.json'))) return 'Kipster’s database is not set up yet.'
  const saved = await json(join(files.setup, 'database.json'))
  try {
    const row = await new Database(saved, bin, env).query("SELECT current_setting('server_version_num')::int/10000 || ' ' || EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector')")
    if (row !== '18 true') return 'Kipster’s database is missing PostgreSQL 18 or pgvector.'
  } catch { return 'Kipster’s database login does not connect.' }
  return null
}

async function coreHealthy() {
  try {
    const response = await fetch(`http://127.0.0.1:${corePort}/v1/bootstrap`, { signal: AbortSignal.timeout(5000) })
    return response.ok
  } catch { return false }
}

/** Checks one step. `ok` is true when it is ready; `needs` says what the person must do when it is not. */
export async function check(step, { files = paths(), env } = {}) {
  if (step === 'ai') {
    const list = await providers(env)
    const ready = list.filter(p => p.signedIn)
    if (ready.length) return { ok: true, detail: `${ready.map(p => p.name).join(' and ')} ${ready.length > 1 ? 'are' : 'is'} signed in`, providers: list }
    const installed = list.filter(p => p.installed)
    return { ok: false, detail: installed.length ? `${installed.map(p => p.name).join(' and ')} ${installed.length > 1 ? 'are' : 'is'} installed but not signed in` : 'Neither Claude nor Codex is installed', providers: list, needs: 'person' }
  }
  if (step === 'brew') {
    if (!await exists(brew)) return { ok: false, detail: 'Homebrew is not installed', needs: 'person', command: brewInstall }
    const version = (await run(brew, ['--version'], { env, timeout: 30000, label: 'Homebrew' })).split('\n')[0].replace('Homebrew ', '')
    return { ok: true, detail: `Found Homebrew ${version}` }
  }
  if (step === 'database') {
    if (!await exists(join(pgBin, 'psql'))) return { ok: false, detail: 'PostgreSQL 18 is not installed' }
    if (!await postgres(env)) return { ok: false, detail: 'PostgreSQL 18 is not running' }
    const problem = await databaseReady(files, env)
    return problem ? { ok: false, detail: problem } : { ok: true, detail: 'PostgreSQL 18 is running' }
  }
  if (step === 'backend') {
    if (!await exists(join(files.home, 'current'))) return { ok: false, detail: 'Kipster Backend is not installed' }
    return await coreHealthy() ? { ok: true, detail: 'Kipster Backend is running', url: `http://127.0.0.1:${corePort}` } : { ok: false, detail: 'Kipster Backend is installed but not responding' }
  }
  throw new Error(`Unknown setup step: ${step}`)
}

async function fixDatabase(files, env, report) {
  const missing = []
  if (!await exists(join(pgBin, 'psql'))) missing.push('postgresql@18')
  if (!await exists('/opt/homebrew/opt/pgvector')) missing.push('pgvector')
  if (missing.length) report({ stage: 'postgres-install' })
  if (missing.length) await run(brew, ['install', ...missing], { env: { ...env, HOMEBREW_NO_AUTO_UPDATE: '1' }, timeout: 20 * 60000, label: 'Homebrew install', sanitizeStderr: text => text.split('\n').slice(-4).join(' ') })
  let server = await postgres(env)
  if (!server) {
    report({ stage: 'postgres-start' })
    const port = await choosePort(env)
    // restart also starts a service that Homebrew thinks is running but failed to bind.
    await run(brew, ['services', 'restart', 'postgresql@18'], { env, timeout: 120000, label: 'Starting PostgreSQL', sanitizeStderr: text => text })
    for (let i = 0; i < 30 && !(server = await postgres(env)); i++) await new Promise(resolve => setTimeout(resolve, 1000))
    if (!server) throw new Error(`PostgreSQL 18 did not start on port ${port}. See /opt/homebrew/var/log/postgresql@18.log.`)
  }
  report({ stage: 'database-create' })
  if (await databaseReady(files, env)) await createDatabase(files, server, env)
}
/** Creates Kipster's own logins and database in `server` and saves how to reach them. */
export async function createDatabase(files, server, env) {
  const password = randomBytes(24).toString('hex'), task = randomBytes(24).toString('hex')
  const roles = (await sql(server, 'postgres', "SELECT string_agg(rolname, ',') FROM pg_roles WHERE rolname IN ('kipster','kipster_task')", env)).split(',')
  await sql(server, 'postgres', `${roles.includes('kipster') ? 'ALTER' : 'CREATE'} ROLE kipster LOGIN PASSWORD '${password}'`, env)
  await sql(server, 'postgres', `${roles.includes('kipster_task') ? 'ALTER' : 'CREATE'} ROLE kipster_task LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${task}'`, env)
  if (!await sql(server, 'postgres', "SELECT 1 FROM pg_database WHERE datname='kipster'", env)) await sql(server, 'postgres', 'CREATE DATABASE kipster OWNER kipster', env)
  await sql(server, 'postgres', 'REVOKE TEMPORARY ON DATABASE kipster FROM PUBLIC', env)
  await sql(server, 'kipster', 'REVOKE CREATE ON SCHEMA public FROM PUBLIC', env)
  await sql(server, 'kipster', 'CREATE EXTENSION IF NOT EXISTS vector', env)
  const url = user => `postgresql://${user}@127.0.0.1:${server.port}/kipster`
  await save(join(files.setup, 'database.json'), {
    databaseUrl: url(`kipster:${password}`),
    taskDataUrl: url(`kipster_task:${task}`),
    maintenanceUrl: url(encodeURIComponent(userInfo().username)),
  })
}

/** The model downloads of a backend install, in the order they happen. */
export function downloads(platform = process.platform, arch = process.arch) {
  const item = (stage, { url, size } = {}) => ({ stage, url, size })
  return [
    item('memory', serverAsset(embeddingRuntime, platform, arch) ?? undefined), item('memory', embeddingRuntime.model),
    item('speech', transcriptionRuntime.model), item('speech', transcriptionRuntime.ffmpeg.platforms[`${platform}-${arch}`]),
  ].filter(entry => entry.url)
}
// The stages after the downloads report no bytes, so each moves the last tenth of the bar forward.
const installing = { downloading: ['install', 90], installing: ['install', 92], migrating: ['database', 96], restarting: ['start', 98], checking: ['start', 99] }
/** Turns download and installer events into the backend step's stage, percent and bytes left. */
export function backendProgress(report, plan = downloads()) {
  const all = plan.reduce((sum, item) => sum + item.size, 0)
  return {
    onDownload({ url, done, total, state }) {
      const at = plan.findIndex(item => item.url === url)
      if (at < 0) return
      const before = plan.slice(0, at).reduce((sum, item) => sum + item.size, 0), left = all - before - done
      report({ stage: plan[at].stage, percent: Math.floor((all - left) / all * 90), done, total, left, ...(state ? { state } : {}) })
    },
    onStep(step) { if (installing[step]) report({ stage: installing[step][0], percent: installing[step][1] }) },
  }
}

async function fixBackend(files, env, options, report) {
  const database = await json(join(files.setup, 'database.json'))
  const ready = (await providers(env)).filter(p => p.signedIn).map(p => p.id).sort((a, b) => a === 'codex-cli' ? -1 : b === 'codex-cli' ? 1 : 0)
  if (!ready.length) throw new Error('Sign in to Claude or Codex first.')
  const input = join(files.setup, 'host-input.json'), maintenance = join(files.setup, 'maintenance.json')
  await save(input, {
    version: 1, home: files.home, databaseUrl: database.databaseUrl, taskDataUrl: database.taskDataUrl,
    listen: { host: '127.0.0.1', port: corePort, allowedHosts: [], allowedOrigins: ['tauri://localhost'] },
    adapters: ready.map(id => ({ id, root: join(files.home, 'current'), entry: `node_modules/@kipster/${id}/dist/index.js` })),
    environment: { PATH: env.PATH },
  })
  await save(maintenance, { databaseUrl: database.maintenanceUrl })
  const { onDownload, onStep } = backendProgress(report)
  onProgress(onDownload)
  try { return await install({ home: files.home, config: input, maintenanceConfig: maintenance, channel: options.channel, catalog: options.catalog, pgBin }, { onStep }) }
  finally { onProgress(null) }
}

/** Makes one step ready. Steps that need the person throw with a plain reason. */
export async function fix(step, { files = paths(), env, channel, catalog, report = () => {} } = {}) {
  if (step === 'database') await fixDatabase(files, env, report)
  else if (step === 'backend') await fixBackend(files, env, { channel, catalog }, report)
  else if (step === 'restart') await run('/bin/launchctl', ['kickstart', '-k', `gui/${process.getuid()}/${templates(files.home, {})[0].label}`], { env, timeout: 60000, label: 'Restarting Kipster Backend' })
  else throw new Error(`This step needs you: ${step}.`)
  if (step === 'restart') {
    for (let i = 0; i < 60 && !await coreHealthy(); i++) await new Promise(resolve => setTimeout(resolve, 1000))
    return await coreHealthy() ? { ok: true, detail: 'Restarted' } : { ok: false, detail: 'Kipster Backend did not start again' }
  }
  return check(step, { files, env })
}

/** Runs one setup action. `options.report` receives its progress. */
export async function setup(action, step, options = {}) {
  const files = paths(options.root)
  await privateDirectory(files.root)
  await privateDirectory(files.setup)
  const env = { ...process.env, PATH: withTools(`${process.execPath.replace(/\/node$/, '')}:${await loginPath()}`) }
  process.env.PATH = env.PATH
  try {
    const result = action === 'check' ? await check(step, { files, env }) : await fix(step, { files, env, channel: options.channel, catalog: options.catalog, report: options.report })
    return { step, ...result }
  } catch (error) {
    return { step, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
