// Runs the website's own knot physics and records it, so Blender can play it back.
// The knots fly in from behind the camera and gather into the pile.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { createCluster } from '../src/cluster.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SECONDS = 4.4
const FRAMES = 85

const file = fs.readFileSync(path.join(here, '../public/models/loop-light.glb'))
const size = file.readUInt32LE(12)
const info = JSON.parse(file.subarray(20, 20 + size))
const read = (i) => {
  const a = info.accessors[i]
  const start = 28 + size + (info.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0)
  return new THREE.Float32BufferAttribute(Float32Array.from({ length: a.count * 3 }, (_, k) => file.readFloatLE(start + k * 4)), 3)
}
const { POSITION, NORMAL } = info.meshes[0].primitives[0].attributes
const geometry = new THREE.BufferGeometry()
geometry.setAttribute('position', read(POSITION))
geometry.setAttribute('normal', read(NORMAL))

const cluster = createCluster(geometry, null, false)
cluster.resize(1600, 900)
cluster.bodies.forEach((b, i) => {
  const angle = i * 2.39996
  const r = 2.7 + (i % 4) * 0.25
  b.pos.set(Math.cos(angle) * r, Math.sin(angle) * r, 14.8 + i * 0.36)
  b.vel.set(0, 0, -6)
  b.spin.multiplyScalar(1.3)
  b.drawPos.copy(b.pos)
  b.drawMid.copy(b.pos)
  b.drawRot.copy(b.rot)
  b.midRot.copy(b.rot)
})

const frames = []
const steps = Math.round((SECONDS * 120) / (FRAMES - 1))
for (let f = 0; f < FRAMES; f++) {
  frames.push(cluster.bodies.map((b) => [...b.drawPos.toArray(), ...b.drawRot.toArray()].map((n) => +n.toFixed(4))))
  for (let s = 0; s < steps; s++) cluster.update(1 / 120)
}
fs.writeFileSync(path.join(here, 'pile.json'), JSON.stringify(frames))
console.log('last frame pile radius', Math.max(...cluster.bodies.map((b) => b.drawPos.length())).toFixed(2))
