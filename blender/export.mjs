// "npm run models": turns models/film.blend into the files the website loads.
// "npm run decals": cuts displays and logos out of the photos.
// "npm run icons": builds the book, the tools and the headset.
// "npm run logo": builds the 3D logo from public/logo.svg.
// "npm run machines": rebuilds film.blend from the .ifc files first (hand-made changes in it are lost).
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
const here = path.dirname(fileURLToPath(import.meta.url))
const program = process.env.BLENDER_PATH || path.join(os.homedir(), 'AppData/Local/Programs/Blender-5.2.5/blender.exe')
const blender = (script, file) => {
  const args = ['-b', '--factory-startup', ...(file ? [path.join(here, '..', file)] : []), '--python-exit-code', '1', '-P', path.join(here, script)]
  const r = spawnSync(program, args, { stdio: 'inherit' })
  if (r.status) process.exit(r.status)
}
if (process.argv.includes('decals')) { blender('make_decals.py'); process.exit() }
if (process.argv.includes('icons')) { blender('build_icons.py'); process.exit() }
if (process.argv.includes('logo')) { blender('build_logo.py'); process.exit() }
if (process.argv.includes('rebuild')) blender('build_machines.py')
blender('export_machines.py', 'models/film.blend')
