import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const cliPath = process.argv[2]
if (!cliPath) throw new Error('Pass installed openteamcli.mjs path')
const { createControlDaemon } = await import(pathToFileURL(resolve(dirname(cliPath), 'openteam-daemon.mjs')).href)
const daemon = await createControlDaemon({ host: '127.0.0.1', port: 19305 })
console.error(`OpenTeam daemon listening on 127.0.0.1:${daemon.port}`)
