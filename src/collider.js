// Collisions that follow the real shape of a knot.
// Every knot is filled with small balls, and knots bump into each other wherever balls touch.
import * as THREE from 'three'

const BALL = 0.135 // size of each ball: half the thickness of the band
const SPACING = 0.18
const GAP = 0.13 // small air gap kept between knots
const INERTIA = 0.9 // how hard it is to make a knot spin
const BOUNCE = 0.1
const FRICTION = 0.25
const ROUNDS = 4
const SOFT = 0.6 // share of an overlap that is undone at once; lower is calmer
const TOUCH = BALL * 2 + GAP
const CELL = TOUCH + 0.06 // the search grid is a bit coarser, to catch balls about to touch
const BUCKETS = 8192

// Pick evenly spread balls just under the model's surface
export function fillWithBalls(geometry) {
  const p = geometry.attributes.position
  const n = geometry.attributes.normal
  const balls = []
  const c = new THREE.Vector3()
  for (let k = 0; k < p.count; k++) {
    const i = (k * 7919) % p.count
    c.set(p.getX(i) - n.getX(i) * BALL, p.getY(i) - n.getY(i) * BALL, p.getZ(i) - n.getZ(i) * BALL)
    if (balls.every((b) => b.distanceTo(c) > SPACING)) balls.push(c.clone())
  }
  const reach = Math.max(...balls.map((b) => b.length())) + BALL
  return { balls, reach }
}

export function createCollider({ balls, reach }, bodies) {
  const K = balls.length
  const M = bodies.length
  const w = new Float32Array(K * M * 3)
  const flat = new Float32Array(balls.flatMap((b) => b.toArray()))
  const owner = Uint8Array.from({ length: K * M }, (_, i) => i / K)
  const turned = new THREE.Matrix4()
  const heads = new Int32Array(BUCKETS)
  const nexts = new Int32Array(K * M)
  const cells = new Int32Array(K * M * 3)
  let pairs = new Int32Array(40000)
  const depths = new Float32Array(pairs.length / 2)
  const sums = new Float32Array(M * M)
  const v = new THREE.Vector3()
  const n = new THREE.Vector3()
  const ra = new THREE.Vector3()
  const rb = new THREE.Vector3()
  const na = new THREE.Vector3()
  const nb = new THREE.Vector3()
  const t = new THREE.Vector3()
  const u = new THREE.Vector3()
  const q = new THREE.Quaternion()

  function place(i) {
    const { pos, rot } = bodies[i]
    const e = turned.makeRotationFromQuaternion(rot).elements
    for (let k = 0, o = i * K * 3; k < K * 3; k += 3, o += 3) {
      const x = flat[k], y = flat[k + 1], z = flat[k + 2]
      w[o] = e[0] * x + e[4] * y + e[8] * z + pos.x
      w[o + 1] = e[1] * x + e[5] * y + e[9] * z + pos.y
      w[o + 2] = e[2] * x + e[6] * y + e[10] * z + pos.z
    }
  }

  const bucket = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (BUCKETS - 1)

  // Sort all balls into a grid, then list only the pairs that are close together
  function findPairs(count) {
    heads.fill(-1)
    let found = 0
    const total = count * K
    for (let a = 0; a < total; a++) {
      const o = a * 3
      const x = (cells[o] = Math.floor(w[o] / CELL))
      const y = (cells[o + 1] = Math.floor(w[o + 1] / CELL))
      const z = (cells[o + 2] = Math.floor(w[o + 2] / CELL))
      const mine = owner[a]
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
        for (let b = heads[bucket(x + i, y + j, z + k)]; b >= 0; b = nexts[b]) {
          const e = b * 3
          if (owner[b] === mine || cells[e] !== x + i || cells[e + 1] !== y + j || cells[e + 2] !== z + k) continue
          const dx = w[o] - w[e], dy = w[o + 1] - w[e + 1], dz = w[o + 2] - w[e + 2]
          if (dx * dx + dy * dy + dz * dz < CELL * CELL && found < pairs.length) {
            pairs[found++] = a
            pairs[found++] = b
          }
        }
      }
      const h = bucket(x, y, z)
      nexts[a] = heads[h]
      heads[h] = a
    }
    return found / 2
  }

  function turn(body, axis, amount) {
    t.copy(axis).multiplyScalar(amount)
    const angle = t.length()
    if (angle > 1e-6) body.rot.premultiply(q.setFromAxisAngle(t.divideScalar(angle), angle)).normalize()
  }

  const rayOffset = new THREE.Vector3()
  return {
    ballCount: K,
    // Returns how deep the worst overlap is, for testing
    solve(count) {
      for (let i = 0; i < count; i++) place(i)
      const total = findPairs(count)
      let worst = 0
      for (let round = 0; round < ROUNDS; round++) {
        if (round) for (let i = 0; i < count; i++) place(i)
        sums.fill(0)
        worst = 0
        for (let c = 0; c < total; c++) {
          const a = pairs[c * 2], b = pairs[c * 2 + 1]
          const dx = w[a * 3] - w[b * 3], dy = w[a * 3 + 1] - w[b * 3 + 1], dz = w[a * 3 + 2] - w[b * 3 + 2]
          const depth = Math.max(0, TOUCH - Math.sqrt(dx * dx + dy * dy + dz * dz))
          depths[c] = depth
          if (!depth) continue
          sums[owner[a] * M + owner[b]] += depth
          if (depth > worst) worst = depth
        }
        for (let c = 0; c < total; c++) {
          if (!depths[c]) continue
          const a = pairs[c * 2], b = pairs[c * 2 + 1]
          const i = owner[a], j = owner[b]
          const A = bodies[i], B = bodies[j]
          // The deepest contacts get the biggest say
          const share = depths[c] / sums[i * M + j]
          n.set(w[a * 3] - w[b * 3], w[a * 3 + 1] - w[b * 3 + 1], w[a * 3 + 2] - w[b * 3 + 2]).normalize()
          v.set(w[a * 3] + w[b * 3], w[a * 3 + 1] + w[b * 3 + 1], w[a * 3 + 2] + w[b * 3 + 2]).multiplyScalar(0.5)
          ra.subVectors(v, A.pos)
          rb.subVectors(v, B.pos)
          na.crossVectors(ra, n)
          nb.crossVectors(rb, n)
          const weight = 2 + (na.lengthSq() + nb.lengthSq()) / INERTIA

          // Push the two knots apart
          const fix = ((depths[c] * SOFT) / weight) * share
          A.pos.addScaledVector(n, fix)
          B.pos.addScaledVector(n, -fix)
          turn(A, na, fix / INERTIA)
          turn(B, nb, -fix / INERTIA)
          if (round) continue

          // Change their speed, as a real bump would
          u.copy(A.vel).sub(B.vel).add(t.crossVectors(A.spin, ra)).sub(t.crossVectors(B.spin, rb))
          const speed = u.dot(n)
          if (speed >= 0) continue
          const hit = ((-(1 + BOUNCE) * speed) / weight) * share
          u.addScaledVector(n, -speed).multiplyScalar((-FRICTION / weight) * share).addScaledVector(n, hit)
          A.vel.add(u)
          B.vel.sub(u)
          A.spin.addScaledVector(t.crossVectors(ra, u), 1 / INERTIA)
          B.spin.addScaledVector(t.crossVectors(rb, u), -1 / INERTIA)
        }
      }
      return worst
    },
    // The mouse acts like a thin rod poking straight into the screen
    poke(count, origin, ray, radius, strength, drag, dt) {
      for (let i = 0; i < count; i++) {
        const A = bodies[i]
        rayOffset.subVectors(A.pos, origin)
        rayOffset.addScaledVector(ray, -rayOffset.dot(ray))
        const far = rayOffset.length()
        // A quick swipe also sends a gust through the pile, which shakes hooked knots loose
        const gust = drag.length() * Math.max(0, 1 - far / 2.6)
        if (gust > 2) A.vel.addScaledVector(rayOffset.normalize(), gust * 2.2 * dt)
        if (far > reach + radius) continue
        place(i)
        // Blend all the balls the mouse touches, so the push never jumps from one spot to another
        let sum = 0
        let deepest = 0
        n.set(0, 0, 0)
        ra.set(0, 0, 0)
        for (let k = 0; k < K; k++) {
          v.fromArray(w, (i * K + k) * 3)
          rayOffset.subVectors(v, origin)
          rayOffset.addScaledVector(ray, -rayOffset.dot(ray))
          const d = rayOffset.length()
          const overlap = radius + BALL - d
          if (overlap <= 0 || d < 1e-4) continue
          sum += overlap
          deepest = Math.max(deepest, overlap)
          n.addScaledVector(rayOffset, overlap / d)
          ra.addScaledVector(v.sub(A.pos), overlap)
        }
        if (!sum) continue
        n.divideScalar(sum)
        ra.divideScalar(sum)
        u.copy(n).multiplyScalar(deepest * strength * dt).addScaledVector(drag, dt * 2 * Math.min(1, deepest / 0.3))
        A.vel.add(u)
        A.spin.addScaledVector(t.crossVectors(ra, u), 0.5 / INERTIA)
      }
    },
  }
}
