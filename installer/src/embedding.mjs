import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, constants, lstat, open, readdir, readlink, rename, rm } from 'node:fs/promises'
import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { digest, exists, json, privateDirectory, save, syncDirectory } from './files.mjs'
import { run } from './process.mjs'
import { progress } from './progress.mjs'

const build = 'b11565', release = `https://github.com/ggml-org/llama.cpp/releases/download/${build}/`
const server = (name, size, sha256) => ({ name, url: release + name, size, sha256 })
/**
 * The pinned embedding runtime. Server assets and their SHA-256 come from the GitHub release
 * asset digests of ggml-org/llama.cpp b11565; the model's from Hugging Face LFS metadata of
 * ggml-org/embeddinggemma-2-GGUF at the pinned revision.
 */
export const embeddingRuntime = {
  server: {
    build,
    directory: `llama-${build}`,
    platforms: {
      'darwin-arm64': server('llama-b11565-bin-macos-arm64.tar.gz', 12105509, '19289548468babcd5131cecccf3a9bc7c67030cc7f0a978dafc0db1ba7891068'),
      'darwin-x64': server('llama-b11565-bin-macos-x64.tar.gz', 11596850, '853c2c2ed9d796f3f6d0210aac7768a8398997cf2afdc9916a6112003b13760f'),
      'linux-x64': server('llama-b11565-bin-ubuntu-x64.tar.gz', 17712716, 'c571742335d8b3d9a7a15773907d1b0c7d948ece274e88fa17bd77176ad52638'),
      'linux-arm64': server('llama-b11565-bin-ubuntu-arm64.tar.gz', 13828645, '6a862c22bd58f8f86168e0ef7ed875166ad625d42f7cac9825d63b8c55af5c1e'),
    },
  },
  model: {
    name: 'embeddinggemma-2-Q8_0',
    file: 'embeddinggemma-2-Q8_0.gguf',
    url: 'https://huggingface.co/ggml-org/embeddinggemma-2-GGUF/resolve/bfcd298762cc34d0357ece5ebdd31791a3a374d8/embeddinggemma-2-Q8_0.gguf',
    size: 309855456,
    sha256: '2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135',
  },
  port: 43180,
}
export const embeddingPackage = '@kipster/embedding-llama-cpp'

/** The server asset for a platform, or null when llama.cpp publishes none for it. */
export function serverAsset(manifest = embeddingRuntime, platform = process.platform, arch = process.arch) {
  return manifest?.server.platforms[`${platform}-${arch}`] ?? null
}
function source(value) {
  const address = new URL(value)
  if (address.username || address.password || !(address.protocol === 'https:' || address.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname))) throw new Error('Embedding runtime downloads require HTTPS; HTTP is allowed only on loopback for local testing.')
  return address
}

/** A download that trying again cannot fix. */
class Refused extends Error {}
// Node's fetch negotiates HTTP/2 with a small receive window, which limits large downloads on
// connections with a long round trip. These modules use HTTP/1.1.
function request(url, headers, signal, redirects = 5) {
  const address = source(url)
  return new Promise((resolve, reject) => {
    const get = address.protocol === 'https:' ? httpsGet : httpGet
    get(address, { headers, signal }, response => {
      // Aborting between the headers and the first read would otherwise be unhandled.
      response.on('error', () => {})
      if (![301, 302, 303, 307, 308].includes(response.statusCode)) return resolve(response)
      response.resume()
      if (!redirects || !response.headers.location) return reject(new Refused(`Download of ${url} redirected too often.`))
      try { resolve(request(new URL(response.headers.location, address).href, headers, signal, redirects - 1)) } catch (error) { reject(new Refused(error.message)) }
    }).once('error', reject)
  })
}

/**
 * Downloads beside the destination and renames it into place only after its size and SHA-256 match.
 * A lost or silent connection is retried, and an unfinished download continues where it stopped,
 * also in a later call. It gives up after `attempts` tries in a row without a new byte.
 */
export async function downloadVerified(url, destination, expected, { idle = 60000, slow = 30000, attempts = 10, delay = 1000 } = {}) {
  const partial = `${destination}.${expected.sha256.slice(0, 16)}.part`
  source(url)
  let hash = createHash('sha256'), size = 0, kept = false
  if (await exists(partial)) {
    if (!(await lstat(partial)).isFile()) throw new Error(`${partial} is not a regular file.`)
    for await (const chunk of createReadStream(partial)) { hash.update(chunk); size += chunk.length }
    kept = size > 0
  }
  const report = state => progress({ url, done: size, total: expected.size, ...(state ? { state } : {}) })
  const restart = async file => { await file.truncate(0); hash = createHash('sha256'); size = 0; kept = false }
  const once = async () => {
    const controller = new AbortController()
    let seen = Date.now(), reported = 0
    const watch = setInterval(() => {
      const quiet = Date.now() - seen
      if (quiet >= idle) controller.abort()
      else if (quiet >= slow) report('slow')
    }, Math.min(1000, slow / 2))
    try {
      const response = await request(url, size ? { range: `bytes=${size}-` } : {}, controller.signal)
      const status = response.statusCode, resumed = status === 206 && response.headers['content-range']?.startsWith(`bytes ${size}-`)
      if (status !== 200 && !resumed && status !== 416) {
        response.destroy()
        if (status >= 500 || status === 429) throw new Error(`Download of ${url} failed (HTTP ${status}).`)
        throw new Refused(`Download of ${url} failed (HTTP ${status}).`)
      }
      const file = await open(partial, 'a', 0o600)
      try {
        if (!resumed) await restart(file)
        if (status === 416) { response.destroy(); throw new Error(`Download of ${url} starts again.`) }
        for await (const chunk of response) {
          seen = Date.now()
          if (size + chunk.length > expected.size) throw new Refused(`Size mismatch for ${url}.`)
          await file.writeFile(chunk)
          hash.update(chunk); size += chunk.length
          if (seen - reported >= 250) { reported = seen; report() }
        }
        await file.sync()
      } finally { await file.close() }
    } finally { clearInterval(watch) }
  }
  for (let failures = 0; ;) {
    const before = size
    report()
    try { if (size < expected.size) await once() }
    catch (error) {
      if (error instanceof Refused) { await rm(partial, { force: true }); throw error }
      failures = size > before ? 0 : failures + 1
      if (failures >= attempts) throw new Error(`Download of ${url} failed: ${error.name === 'AbortError' ? 'no data arrived' : error.message}. Trying again continues it.`)
      report('lost')
      await new Promise(resolve => setTimeout(resolve, Math.min(10, 2 ** failures) * delay))
      continue
    }
    if (size === expected.size && hash.digest('hex') === expected.sha256) break
    await rm(partial, { force: true })
    // A damaged leftover gets one clean download; a wrong fresh one is refused.
    if (!kept) throw new Error(`Size or SHA-256 mismatch for ${url}; the download was discarded.`)
    hash = createHash('sha256'); size = 0; kept = false
  }
  report()
  await rename(partial, destination)
  await syncDirectory(dirname(destination))
}

const markerName = '.kipster-release.json'
/**
 * Every file of an extracted release with its SHA-256 and mode, and every link with its target.
 * Throws when a link leads outside the release or an entry is neither file, directory nor link.
 */
async function releaseFiles(root, directory = root, files = {}) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const path = join(directory, entry.name), name = relative(root, path)
    if (name === markerName) continue
    if (entry.isSymbolicLink()) {
      const target = await readlink(path)
      if (isAbsolute(target) || !resolve(dirname(path), target).startsWith(root + sep)) throw new Error('The llama.cpp archive links outside its directory.')
      files[name] = { link: target }
    } else if (entry.isDirectory()) await releaseFiles(root, path, files)
    else if (entry.isFile()) files[name] = { sha256: (await digest(path)).sha256, mode: (await lstat(path)).mode & 0o777 }
    else throw new Error('The llama.cpp archive contains an unsupported file type.')
  }
  return files
}
/** True when the release for this asset is installed and every file, mode and link is as extracted. */
async function intactRelease(directory, asset) {
  try {
    const marker = await json(join(directory, markerName))
    if (marker.sha256 !== asset.sha256 || !marker.files?.['llama-server']) return false
    await access(join(directory, 'llama-server'), constants.X_OK)
    return JSON.stringify(await releaseFiles(directory)) === JSON.stringify(marker.files)
  } catch { return false }
}
/** Extracts the release directory with the server and its shared libraries, moves it into place and returns its files. */
async function extract(archive, destination, top) {
  const entries = (await run('tar', ['-tzf', archive], { label: 'List llama.cpp archive' })).split('\n').filter(Boolean)
  if (!entries.length || entries.some(name => isAbsolute(name) || name.split('/').includes('..') || !(name === top + '/' || name.startsWith(top + '/')))) throw new Error('The llama.cpp archive has an unexpected layout.')
  const staging = `${destination}.staging-${randomUUID()}`
  await privateDirectory(staging)
  try {
    await run('tar', ['-xzf', archive, '-C', staging, '--no-same-owner'], { label: 'Extract llama.cpp archive', timeout: 300000 })
    const extracted = join(staging, top)
    const files = await releaseFiles(extracted)
    const binary = await lstat(join(extracted, 'llama-server'))
    if (!binary.isFile()) throw new Error('The llama.cpp archive has no llama-server.')
    await access(join(extracted, 'llama-server'), constants.X_OK)
    await rm(destination, { recursive: true, force: true })
    await rename(extracted, destination)
    await syncDirectory(dirname(destination))
    return files
  } finally { await rm(staging, { recursive: true, force: true }) }
}

/**
 * Installs the pinned llama-server build for this platform and the model under <home>/embedding,
 * skipping what is already present and verified. A release whose files, modes or links changed
 * since extraction is downloaded and extracted again. Returns the host.json server entry, or why
 * memory search is unavailable on this platform.
 */
export async function installEmbeddingRuntime(home, { manifest = embeddingRuntime, platform = process.platform, arch = process.arch } = {}) {
  const asset = serverAsset(manifest, platform, arch)
  if (!asset) return { available: false, reason: `llama.cpp publishes no ${platform}-${arch} build for Kipster's pinned release, so memory search is unavailable on this platform. Memory keeps working without search.` }
  const root = join(home, 'embedding')
  for (const path of [root, join(root, 'llama.cpp'), join(root, 'models')]) await privateDirectory(path)
  const directory = join(root, 'llama.cpp', manifest.server.build)
  if (!await intactRelease(directory, asset)) {
    const archive = join(root, 'llama.cpp', asset.name)
    try {
      await downloadVerified(asset.url, archive, asset)
      const files = await extract(archive, directory, manifest.server.directory)
      await save(join(directory, markerName), { name: asset.name, sha256: asset.sha256, files })
    } finally { await rm(archive, { force: true }) }
  }
  const model = join(root, 'models', manifest.model.file)
  if (!(await exists(model) && (await digest(model)).sha256 === manifest.model.sha256)) await downloadVerified(manifest.model.url, model, manifest.model)
  return { available: true, server: { binary: join(directory, 'llama-server'), model, modelSha256: manifest.model.sha256, modelName: manifest.model.name, port: manifest.port } }
}

/** The host.json server entry for a runtime already installed under <home>/embedding, without downloading or hashing. */
export async function installedEmbeddingRuntime(home, { manifest = embeddingRuntime, platform = process.platform, arch = process.arch } = {}) {
  const asset = serverAsset(manifest, platform, arch)
  if (!asset) return null
  const directory = join(home, 'embedding/llama.cpp', manifest.server.build), marker = join(directory, markerName), model = join(home, 'embedding/models', manifest.model.file)
  if (!await exists(marker) || (await json(marker)).sha256 !== asset.sha256 || !await exists(join(directory, 'llama-server')) || !await exists(model) || (await lstat(model)).size !== manifest.model.size) return null
  // Core verifies the model's SHA-256 before it starts the server.
  return { binary: join(directory, 'llama-server'), model, modelSha256: manifest.model.sha256, modelName: manifest.model.name, port: manifest.port }
}

/**
 * Names the embedding package in host.json only once its channel has released it, so an update
 * never needs a package the channel lacks. Without a release or a runtime for this platform the
 * configuration stays as it is and memory works without search.
 */
export async function withEmbedding(config, home, released, install) {
  if (!released) return { config, report: `${embeddingPackage} has no release on this channel yet; memory works without search.` }
  const runtime = await install()
  if (!runtime.available) return { config, report: runtime.reason }
  const previous = config.embedding?.module?.includes(`/${embeddingPackage}/`) ? config.embedding : undefined
  return { config: { ...config, embedding: {
    module: join(home, 'current/node_modules', embeddingPackage, 'dist/index.js'),
    options: previous?.options ?? {},
    server: { ...runtime.server, port: previous?.server?.port ?? runtime.server.port },
  } }, report: null }
}
