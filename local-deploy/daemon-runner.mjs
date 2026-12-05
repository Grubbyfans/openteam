import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const cli = process.argv[2]
if (!cli) throw new Error('Missing installed CLI path')
const port = Number(process.env.OPENTEAM_DAEMON_PORT || 19305)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid loopback port')
const { createControlDaemon } = await import(pathToFileURL(resolve(dirname(cli), 'openteam-daemon.mjs')).href)
const daemon = await createControlDaemon({ host: '127.0.0.1', port })
console.error(`OpenTeam daemon listening on 127.0.0.1:${daemon.port}`)
