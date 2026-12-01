import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { run } from '../src/process.mjs'
import { json } from '../src/files.mjs'
import { choosePort, createDatabase, databaseReady, postgres } from '../src/setup.mjs'

const skip = !process.env.KIPSTER_TEST_DATABASE_URL && 'Run npm run test:postgres for real PostgreSQL tests.'
const env = { ...process.env, LC_ALL: 'C' }
async function freePort() {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}
/** A PostgreSQL cluster set to `port`, owned by this account like Homebrew's. */
async function cluster(t, name, port) {
  const bin = await run('pg_config', ['--bindir'], { env })
  const root = await realpath(await mkdtemp(`/tmp/kps-${name}-`)), data = join(root, 'data')
  await run(join(bin, 'initdb'), ['-D', data, '-U', userInfo().username, '-A', 'trust', '--no-instructions'], { env })
  await appendFile(join(data, 'postgresql.conf'), `\nport = ${port}\nunix_socket_directories = '${root}'\n`)
  const start = () => run(join(bin, 'pg_ctl'), ['-D', data, '-l', join(root, 'log'), '-w', '-t', '30', 'start'], { env })
  const stop = () => run(join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { env })
  t.after(async () => { await stop().catch(() => {}); await rm(root, { recursive: true, force: true }) })
  return { bin, root, data, start, stop }
}
const query = (server, sql) => run(join(server.bin, 'psql'), ['-X', '-qAt', '-h', server.socket, '-p', String(server.port), '-U', userInfo().username, 'postgres'], { env, input: sql })

test('setup uses its own PostgreSQL on a free port and leaves another server on the same port alone', { skip, timeout: 120000 }, async t => {
  const port = await freePort()
  const other = await cluster(t, 'other', port), own = await cluster(t, 'own', port)
  await other.start()
  assert.equal(await postgres(env, own.data, own.bin), null)

  const chosen = await choosePort(env, own.data, own.bin)
  assert.notEqual(chosen, port)
  assert.equal(await choosePort(env, own.data, own.bin), chosen)
  await own.start()
  const server = await postgres(env, own.data, own.bin)
  assert.equal(server.port, chosen)

  const files = { setup: join(own.root, 'setup') }
  await mkdir(files.setup, { mode: 0o700 })
  await createDatabase(files, server, env)
  assert.equal(await databaseReady(files, env, own.bin), null)
  assert.equal(new URL((await json(join(files.setup, 'database.json'))).databaseUrl).port, String(chosen))
  const untouched = await postgres(env, other.data, other.bin)
  assert.equal(untouched.port, port)
  assert.equal(await query(untouched, "SELECT (SELECT count(*) FROM pg_roles WHERE rolname LIKE 'kipster%') + (SELECT count(*) FROM pg_database WHERE datname='kipster')"), '0')
})
test('setup keeps the port of a stopped PostgreSQL that holds other databases', { skip, timeout: 120000 }, async t => {
  const port = await freePort(), used = await cluster(t, 'used', port)
  await used.start()
  await query(await postgres(env, used.data, used.bin), 'CREATE DATABASE someone_else')
  await used.stop()
  assert.equal(await choosePort(env, used.data, used.bin), port)
  const before = await readFile(join(used.data, 'postgresql.conf'), 'utf8')
  const blocker = createServer(socket => socket.destroy())
  await new Promise(resolve => blocker.listen(port, '127.0.0.1', resolve))
  t.after(() => blocker.close())
  await assert.rejects(choosePort(env, used.data, used.bin), /another program uses its port/)
  assert.equal(await readFile(join(used.data, 'postgresql.conf'), 'utf8'), before)
})
