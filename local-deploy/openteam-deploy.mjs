import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// npm lifecycle scripts must use the same supported Node as this launcher.
process.env.PATH = [dirname(process.execPath), process.env.PATH || ''].join(delimiter)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const runtime = join(root, 'local-deploy', '.runtime')
const port = Number(process.env.OPENTEAM_DAEMON_PORT || 19305)
const baseUrl = `http://127.0.0.1:${port}`
const windows = process.platform === 'win32'
const prefix = windows ? join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'npm') : join(homedir(), '.local')
const cliRelative = windows ? 'node_modules/@afumu/openteamcli/openteamcli.mjs' : 'lib/node_modules/@afumu/openteamcli/openteamcli.mjs'
const configPath = join(runtime, 'config.json')
const sleep = ms => new Promise(resolveWait => setTimeout(resolveWait, ms))

function checkNode() {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('需要 Node.js 24 或更新版本（包含 npm）。请从 https://nodejs.org/ 安装后重试。')
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('OPENTEAM_DAEMON_PORT 必须在 1024..65535 之间。')
}

function npmScript() {
  const candidates = [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), join(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')]
  for (const directory of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const shim = join(directory, windows ? 'npm.cmd' : 'npm')
    if (!existsSync(shim)) continue
    const actual = realpathSync(shim)
    if (actual.endsWith('npm-cli.js')) candidates.push(actual)
    candidates.push(join(dirname(actual), 'node_modules/npm/bin/npm-cli.js'))
  }
  const found = candidates.find(path => existsSync(path))
  if (!found) throw new Error('找不到 npm。请安装包含 npm 的完整 Node.js 发行版。')
  return found
}

function npm(args) {
  const result = spawnSync(process.execPath, [npmScript(), ...args], { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} 失败（退出码 ${result.status}）。`)
}

function findCli() {
  const candidates = []
  if (existsSync(configPath)) candidates.push(JSON.parse(readFileSync(configPath, 'utf8')).cli)
  candidates.push(join(prefix, cliRelative))
  for (const directory of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    candidates.push(join(directory, 'node_modules/@afumu/openteamcli/openteamcli.mjs'))
    const shim = join(directory, 'openteamcli')
    if (existsSync(shim)) candidates.push(realpathSync(shim))
  }
  const found = candidates.find(path => typeof path === 'string' && existsSync(path) && path.endsWith('openteamcli.mjs'))
  if (!found) throw new Error('尚未安装 OpenTeam CLI，请先运行 setup-openteam。')
  return found
}

async function status() {
  let response
  try {
    response = await fetch(`${baseUrl}/status`, { signal: AbortSignal.timeout(1800) })
  } catch { return null }
  let value
  try { value = await response.json() } catch { throw new Error(`端口 ${port} 被其他服务占用，未对它执行操作。`) }
  if (!response.ok || value.ok !== true || !value.daemonVersion || typeof value.extensionConnected !== 'boolean' || value.port !== port || !Number.isInteger(value.pid)) {
    throw new Error(`端口 ${port} 不是预期的 OpenTeam daemon，未对它执行操作。`)
  }
  return value
}

async function listening() {
  return new Promise(resolveCheck => {
    const socket = createConnection({ host: '127.0.0.1', port })
    const finish = value => { socket.destroy(); resolveCheck(value) }
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.setTimeout(1000, () => finish(true))
  })
}

function report(value) {
  console.log(`daemon：运行中，127.0.0.1:${port}，PID ${value.pid}`)
  console.log(`扩展：${value.extensionConnected ? '已连接' : '未连接；请打开 OpenTeam 工作台并开启“本机智能体控制”'}`)
  console.log(`悬挂请求：${value.pending ?? '未知'}`)
}

const foregroundPath = join(runtime, `foreground-${port}.json`)

function foregroundPid() {
  if (!existsSync(foregroundPath)) return undefined
  try { return JSON.parse(readFileSync(foregroundPath, 'utf8')).pid } catch { return undefined }
}

async function start() {
  const current = await status()
  if (current && foregroundPid() === current.pid) {
    console.log('服务已在状态终端中运行，不会重复打开窗口。')
    report(current)
    return
  }
  if (current?.pending > 0) throw new Error('现有服务仍有任务，请待任务结束后切换至状态终端。')
  if (!current && await listening()) throw new Error(`端口 ${port} 已被占用，未接管其他服务。`)
  findCli()
  let result
  if (windows) {
    const quote = value => "'" + value.replaceAll("'", "''") + "'"
    const command = `$ProgressPreference='SilentlyContinue'; Start-Process -FilePath ${quote(join(root, 'start-openteam.cmd'))} -WorkingDirectory ${quote(root)} -WindowStyle Normal`
    result = spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { stdio: 'inherit', windowsHide: true })
  } else if (process.platform === 'darwin') {
    result = spawnSync('/usr/bin/open', ['-a', 'Terminal', join(root, 'start-openteam.command')], { stdio: 'inherit' })
  } else throw new Error('请在终端执行 node local-deploy/openteam-deploy.mjs run。')
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('无法打开服务终端，请手动运行start-openteam入口。')
  for (let attempt = 0; attempt < 40; attempt++) {
    await sleep(250)
    const value = await status()
    if (value && foregroundPid() === value.pid) { report(value); return }
  }
  throw new Error('状态终端尚未启动成功，请查看新终端中的错误；未强制终止进程。')
}

async function runForeground() {
  const current = await status()
  if (current && foregroundPid() === current.pid) {
    console.log('服务已在另一个状态终端运行。请使用原终端；关闭本窗口不会停止原服务。')
    report(current)
    return
  }
  if (current) {
    if (current.pending > 0) throw new Error('后台服务仍有任务，请等待任务结束后再切换到前台。')
    console.log('正在将空闲后台服务切换到当前终端……')
    await stop()
  } else if (await listening()) throw new Error(`端口 ${port} 已被占用，未接管其他服务。`)
  const cli = findCli()
  const { createControlDaemon } = await import(pathToFileURL(join(dirname(cli), 'openteam-daemon.mjs')).href)
  const daemon = await createControlDaemon({ host: '127.0.0.1', port, logToConsole: false })
  const closeService = daemon.close.bind(daemon)
  try {
    mkdirSync(runtime, { recursive: true })
    writeFileSync(foregroundPath, JSON.stringify({ pid: process.pid, port }) + '\n', 'utf8')
  } catch (error) { await daemon.close(); throw error }
  console.log(`OpenTeam 服务状态 | 127.0.0.1:${port} | PID ${process.pid}`)
  console.log('每2秒刷新。按Ctrl+C或关闭本终端即可停止服务；stop-openteam也可以停止。')
  console.log('终端只显示连接状态与请求数，不显示任务正文或令牌。\n')
  let closing = false
  let timer
  const finish = async (reason, code = 0) => {
    if (closing) return
    closing = true
    clearInterval(timer)
    console.log(`\n${reason}`)
    const forcedExit = setTimeout(() => process.exit(code), 3000)
    forcedExit.unref()
    try {
      if (foregroundPid() === process.pid) unlinkSync(foregroundPath)
      await closeService()
    } catch (error) { console.error(`关闭提示：${error.message}`) }
    process.exit(code)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', ...(windows ? ['SIGBREAK'] : [])]) {
    process.once(signal, () => { void finish('OpenTeam 服务已停止。') })
  }
  // The original shutdown route calls daemon.close(); decorate only this instance
  // so an external stop also ends this foreground process.
  daemon.close = () => finish('服务已由stop-openteam或CLI关闭。')
  const update = async () => {
    if (closing) return
    try {
      const value = daemon.status()
      const line = `[${new Date().toLocaleTimeString()}] 运行中 | 扩展：${value.extensionConnected ? '已连接' : '未连接'} | 待处理：${value.pending ?? 0} | PID ${process.pid}`
      if (process.stdout.isTTY) process.stdout.write(`\r\x1b[2K${line}`)
      else console.log(line)
    } catch (error) { await finish(`状态检查异常：${error.message}`, 1) }
  }
  timer = setInterval(() => { void update() }, 2000)
  await update()
}

async function stop() {
  const current = await status()
  if (!current) {
    if (await listening()) throw new Error(`端口 ${port} 已被其他服务占用，未执行关闭。`)
    console.log('服务已停止，无需重复关闭。'); return
  }
  const tokenPath = join(homedir(), '.openteam', 'control-token')
  if (!existsSync(tokenPath)) throw new Error('本机令牌不存在，无法安全关闭 daemon；未强制终止进程。')
  const token = readFileSync(tokenPath, 'utf8').trim()
  const response = await fetch(`${baseUrl}/shutdown`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-OpenTeam': '1' },
    body: '{}', signal: AbortSignal.timeout(3000),
  })
  if (!response.ok || (await response.json()).ok !== true) throw new Error(`关闭失败：HTTP ${response.status}，未强制终止进程。`)
  for (let attempt = 0; attempt < 30; attempt++) {
    await sleep(200)
    if (!(await listening())) { console.log('OpenTeam 本地服务已关闭。'); return }
  }
  throw new Error('已请求关闭，但端口尚未释放；请检查状态，不要直接结束其他 Node 进程。')
}

function installSkill(cli) {
  const source = join(root, 'packages', 'openteamcli', 'skills', 'openteam-control')
  const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex')
  const target = join(codexHome, 'skills', 'openteam-control')
  const file = join(target, 'SKILL.md')
  const original = readFileSync(join(source, 'SKILL.md'), 'utf8')
  const normalize = text => text.replace(/\r\n/g, '\n').trim()
  const marker = '\n<!-- openteam-local-deployment -->'
  const command = windows ? `& ${JSON.stringify(process.execPath)} ${JSON.stringify(cli)}` : `${JSON.stringify(process.execPath)} ${JSON.stringify(cli)}`
  const bootstrap = windows ? `& ${JSON.stringify(process.execPath)} ${JSON.stringify(join(root, 'local-deploy', 'openteam-deploy.mjs'))} start` : `${JSON.stringify(process.execPath)} ${JSON.stringify(join(root, 'local-deploy', 'openteam-deploy.mjs'))} start`
  // Forward slashes make quoted paths work in both PowerShell and POSIX shells.
  const note = `${marker}\n\n## 本机部署信息\n\n本机CLI绝对路径调用方式（PATH缺少openteamcli时使用，后接doctor等参数）：\n\n\`\`\`text\n${command.replaceAll('\\\\', '/')}\n\`\`\`\n\n启动daemon优先使用以下兼容入口：它会打开独立的实时状态终端，关闭该终端即停止服务。服务未运行时先用此入口，再运行doctor，不直接用原版daemon start/restart拉起后台进程：\n\n\`\`\`text\n${bootstrap.replaceAll('\\\\', '/')}\n\`\`\`\n\n关闭使用CLI的daemon stop；不要通过daemon restart绕过本机兼容启动入口。\n`
  if (!existsSync(target)) { mkdirSync(dirname(target), { recursive: true }); cpSync(source, target, { recursive: true, force: false, errorOnExist: true }) }
  if (!existsSync(file)) throw new Error(`已有同名目录但无SKILL.md，已保留：${target}`)
  const existing = readFileSync(file, 'utf8')
  const base = existing.split(marker)[0]
  if (normalize(base) === normalize(original)) {
    const desired = original.trimEnd() + '\n' + note
    if (existing !== desired) writeFileSync(file, desired, 'utf8')
    console.log(`用户级 Skill 已就绪：${file}`)
  } else console.log(`已有自定义 Skill，已保留，未覆盖：${file}`)
  const discover = join(homedir(), '.agents', 'skills', 'openteam-control')
  mkdirSync(dirname(discover), { recursive: true })
  if (!existsSync(discover)) symlinkSync(target, discover, windows ? 'junction' : 'dir')
  else if (realpathSync(discover) !== realpathSync(target)) console.log(`发现路径已有独立Skill，已保留：${discover}。如选择器出现重名请人工检查。`)
  console.log('新Skill应在下一轮可用；若Codex桌面未刷新，请重启客户端。')
}

function packExtension() {
  if (!existsSync(join(root, 'dist', 'manifest.json'))) throw new Error('请先构建扩展，dist/manifest.json不存在。')
  mkdirSync(runtime, { recursive: true })
  const zip = join(runtime, 'OpenTeam-Chrome-Extension.zip')
  let result
  if (windows) {
    const quote = value => "'" + value.replaceAll("'", "''") + "'"
    result = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -LiteralPath ${quote(join(root, 'dist'))} -DestinationPath ${quote(zip)} -Force`], { stdio: 'inherit', windowsHide: true })
  } else if (process.platform === 'darwin') {
    result = spawnSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', join(root, 'dist'), zip], { stdio: 'inherit' })
  } else throw new Error('扩展ZIP打包入口支持Windows和macOS。')
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('扩展ZIP打包失败。')
  console.log(`扩展ZIP：${zip}（解压后加载其中的dist目录）`)
}

async function setup() {
  if (!existsSync(join(root, 'package-lock.json')) || !existsSync(join(root, 'public', 'manifest.json'))) throw new Error('部署包不完整，请解压整个OpenTeam文件夹后重试。')
  npm(['ci', '--registry=https://registry.npmjs.org'])
  npm(['run', 'typecheck'])
  npm(['run', 'build'])
  packExtension()
  const version = JSON.parse(readFileSync(join(root, 'packages', 'openteamcli', 'package.json'), 'utf8')).version
  npm(['install', '--global', '--prefix', prefix, `@afumu/openteamcli@${version}`, '--registry=https://registry.npmjs.org'])
  const cli = join(prefix, cliRelative)
  if (!existsSync(cli)) throw new Error(`CLI安装后未找到入口：${cli}`)
  mkdirSync(runtime, { recursive: true })
  writeFileSync(configPath, JSON.stringify({ cli, prefix }, null, 2) + '\n', 'utf8')
  installSkill(cli)
  console.log(`\n扩展构建目录：${join(root, 'dist')}`)
  console.log('人工步骤：Chrome打开chrome://extensions，开发者模式 -> 加载已解压扩展 -> 选择dist。')
  console.log('随后打开工作台、开启本机智能体控制，并自行登录AI网站。脚本不会复制任何浏览器账号或凭据。')
  console.log(`CLI无需PATH的调用：${process.execPath} ${cli} doctor`)
  await runForeground()
}

try {
  checkNode()
  const action = process.argv[2] || 'check'
  if (action === 'start') await start()
  else if (action === 'run') await runForeground()
  else if (action === 'skill') installSkill(findCli())
  else if (action === 'stop') await stop()
  else if (action === 'setup') await setup()
  else if (action === 'pack') packExtension()
  else if (action === 'check') {
    console.log(`系统：${process.platform}/${process.arch}，Node ${process.versions.node}`)
    console.log(`目录：${root}`)
    console.log(`CLI：${findCli()}`)
    const value = await status()
    if (value) report(value)
    else { console.log('daemon：未运行'); process.exitCode = 2 }
  } else throw new Error(`未知操作：${action}；可用 setup/start/run/stop/check/pack/skill。`)
} catch (error) {
  console.error(`OpenTeam：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
