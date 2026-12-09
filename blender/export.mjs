// "npm run models": turns loop.blend and finale.blend into the files the website loads.
// "npm run finale": rebuilds finale.blend from scratch first (hand-made changes in it are lost).
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
const here = path.dirname(fileURLToPath(import.meta.url))
const program = process.env.BLENDER_PATH || path.join(os.homedir(), 'AppData/Local/Programs/Blender-5.2.5/blender.exe')
const run = (command, args) => {
  const r = spawnSync(command, args, { stdio: 'inherit' })
  if (r.status) process.exit(r.status)
}
const blender = (script, file) =>
  run(program, ['-b', '--factory-startup', ...(file ? [path.join(here, '..', file)] : []), '--python-exit-code', '1', '-P', path.join(here, script)])

if (process.argv.includes('rebuild')) {
  run(process.execPath, [path.join(here, 'simulate_pile.mjs')])
  blender('build_finale.py')
}
blender('export.py', 'loop.blend')
blender('export_finale.py', 'finale.blend')
