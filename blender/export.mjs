// "npm run models": turns loop.blend into the two files the website loads.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
const here = path.dirname(fileURLToPath(import.meta.url))
const blender = process.env.BLENDER_PATH || path.join(os.homedir(), 'AppData/Local/Programs/Blender-5.2.5/blender.exe')
const r = spawnSync(blender, ['-b', '--factory-startup', path.join(here, '../loop.blend'), '--python-exit-code', '1', '-P', path.join(here, 'export.py')], { stdio: 'inherit' })
process.exit(r.status ?? 1)
