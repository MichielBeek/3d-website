// Calm, smooth movement for a pile of boxy machines.
// Each machine is one or two boxes with slightly rounded, soft edges. Points on the surface of
// one machine are checked against the boxes of another, and touching machines push each other apart.
import * as THREE from 'three'

const GAP = 0.1 // air kept between machines
const SPACING = 0.2 // distance between the test points on a surface
const ROUNDS = 6
const SOFT = 0.12 // share of an overlap undone per step; lower is calmer
const FRICTION = 0.35
const PULL = 7 // how strongly machines return to the middle
const DRAG = 2.6
const SPIN_DRAG = 3.2
const MAX_CONTACTS = 4000

const v = new THREE.Vector3()
const t = new THREE.Vector3()
const q = new THREE.Quaternion()

// boxes: list of { c: middle, h: half size }
function surfacePoints(boxes) {
  const points = []
  const p = new THREE.Vector3()
  boxes.forEach(({ c, h }, self) => {
    const n = [0, 1, 2].map((a) => Math.max(1, Math.ceil((h.getComponent(a) * 2) / SPACING)))
    for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let k = 0; k <= n[2]; k++) {
      if (i > 0 && i < n[0] && j > 0 && j < n[1] && k > 0 && k < n[2]) continue
      p.set(c.x + h.x * ((2 * i) / n[0] - 1), c.y + h.y * ((2 * j) / n[1] - 1), c.z + h.z * ((2 * k) / n[2] - 1))
      const hidden = boxes.some((b, o) => o !== self && Math.abs(p.x - b.c.x) <= b.h.x && Math.abs(p.y - b.c.y) <= b.h.y && Math.abs(p.z - b.c.z) <= b.h.z)
      if (!hidden) points.push(p.x, p.y, p.z)
    }
  })
  return Float32Array.from(points)
}

export function createShape(boxes) {
  let reach = 0
  let volume = 0
  for (const { c, h } of boxes) {
    reach = Math.max(reach, Math.hypot(Math.abs(c.x) + h.x, Math.abs(c.y) + h.y, Math.abs(c.z) + h.z))
    volume += 8 * h.x * h.y * h.z
  }
  // Big machines are heavier, but not so much that they bully the small ones
  const mass = 0.4 + Math.sqrt(volume)
  return { boxes, points: surfacePoints(boxes), reach, mass, inertia: mass * reach * reach * 0.4 }
}

// "pull" is how strongly they return to the middle; the end of the page steers them itself
export function createPhysics(bodies, pull = PULL) {
  const N = bodies.length
  const E = bodies.map(() => new Float32Array(9))
  const contacts = Array.from({ length: MAX_CONTACTS }, () => ({ a: 0, b: 0, nx: 0, ny: 0, nz: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, depth: 0, w: 0, sum: 0 }))
  let found = 0
  // How far each body is nudged this step, without changing its speed
  const nudge = bodies.map(() => ({ p: new THREE.Vector3(), r: new THREE.Vector3() }))

  function touch(i, j) {
    const A = bodies[i], B = bodies[j]
    const a = E[i], b = E[j]
    const { points } = A.shape
    const dx = A.pos.x - B.pos.x, dy = A.pos.y - B.pos.y, dz = A.pos.z - B.pos.z
    for (let k = 0; k < points.length; k += 3) {
      const px = points[k], py = points[k + 1], pz = points[k + 2]
      // The point relative to the middle of A, in world directions
      const ax = a[0] * px + a[3] * py + a[6] * pz, ay = a[1] * px + a[4] * py + a[7] * pz, az = a[2] * px + a[5] * py + a[8] * pz
      const wx = ax + dx, wy = ay + dy, wz = az + dz
      if (wx * wx + wy * wy + wz * wz > (B.shape.reach + GAP) ** 2) continue
      // The same point as B sees it
      const lx = b[0] * wx + b[1] * wy + b[2] * wz, ly = b[3] * wx + b[4] * wy + b[5] * wz, lz = b[6] * wx + b[7] * wy + b[8] * wz
      for (const { c, h } of B.shape.boxes) {
        const x = lx - c.x, y = ly - c.y, z = lz - c.z
        const ex = Math.abs(x) - h.x + GAP, ey = Math.abs(y) - h.y + GAP, ez = Math.abs(z) - h.z + GAP
        // Box with rounded edges: smooth directions, so contacts never flip suddenly
        const ox = Math.max(ex, 0), oy = Math.max(ey, 0), oz = Math.max(ez, 0)
        const out = Math.sqrt(ox * ox + oy * oy + oz * oz)
        const most = Math.max(ex, ey, ez)
        const depth = GAP * 2 - (out + Math.min(most, 0))
        if (depth <= 0 || found >= MAX_CONTACTS) continue
        let nx, ny, nz
        if (out > 1e-5) { nx = (Math.sign(x) * ox) / out; ny = (Math.sign(y) * oy) / out; nz = (Math.sign(z) * oz) / out }
        else { nx = most === ex ? Math.sign(x) || 1 : 0; ny = !nx && most === ey ? Math.sign(y) || 1 : 0; nz = !nx && !ny ? Math.sign(z) || 1 : 0 }
        const s = contacts[found++]
        s.a = i
        s.b = j
        s.nx = b[0] * nx + b[3] * ny + b[6] * nz
        s.ny = b[1] * nx + b[4] * ny + b[7] * nz
        s.nz = b[2] * nx + b[5] * ny + b[8] * nz
        s.ax = ax; s.ay = ay; s.az = az
        s.bx = wx; s.by = wy; s.bz = wz
        s.depth = depth
        s.sum = 0
        const cax = ay * s.nz - az * s.ny, cay = az * s.nx - ax * s.nz, caz = ax * s.ny - ay * s.nx
        const cbx = wy * s.nz - wz * s.ny, cby = wz * s.nx - wx * s.nz, cbz = wx * s.ny - wy * s.nx
        s.w = 1 / (1 / A.shape.mass + 1 / B.shape.mass + (cax * cax + cay * cay + caz * caz) / A.shape.inertia + (cbx * cbx + cby * cby + cbz * cbz) / B.shape.inertia)
      }
    }
  }

  // Push along (x, y, z) at the touching point
  function push(p, r, shape, ox, oy, oz, x, y, z) {
    const m = 1 / shape.mass, k = 1 / shape.inertia
    p.x += x * m; p.y += y * m; p.z += z * m
    r.x += (oy * z - oz * y) * k; r.y += (oz * x - ox * z) * k; r.z += (ox * y - oy * x) * k
  }

  function turn(body, axis) {
    const angle = axis.length()
    if (angle > 1e-7) body.rot.premultiply(q.setFromAxisAngle(t.copy(axis).divideScalar(angle), angle)).normalize()
  }

  return {
    get contacts() { return found },
    step(dt) {
      const slow = Math.exp(-DRAG * dt)
      const slowSpin = Math.exp(-SPIN_DRAG * dt)
      for (let i = 0; i < N; i++) {
        const A = bodies[i]
        // The pull eases off near the middle, so nothing keeps grinding there
        const d = A.pos.length()
        A.vel.addScaledVector(A.pos, (-pull * dt) / Math.max(1, d * 0.5))
        A.vel.multiplyScalar(slow).clampLength(0, 7)
        A.spin.multiplyScalar(slowSpin).clampLength(0, 3)
        q.copy(A.rot)
        const x = q.x, y = q.y, z = q.z, w = q.w, e = E[i]
        e[0] = 1 - 2 * (y * y + z * z); e[1] = 2 * (x * y + w * z); e[2] = 2 * (x * z - w * y)
        e[3] = 2 * (x * y - w * z); e[4] = 1 - 2 * (x * x + z * z); e[5] = 2 * (y * z + w * x)
        e[6] = 2 * (x * z + w * y); e[7] = 2 * (y * z - w * x); e[8] = 1 - 2 * (x * x + y * y)
        nudge[i].p.set(0, 0, 0)
        nudge[i].r.set(0, 0, 0)
      }
      found = 0
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const far = bodies[i].shape.reach + bodies[j].shape.reach + GAP
        if (bodies[i].pos.distanceToSquared(bodies[j].pos) > far * far) continue
        touch(i, j)
        touch(j, i)
      }
      for (let round = 0; round < ROUNDS; round++) {
        for (let c = 0; c < found; c++) {
          const s = contacts[c]
          const A = bodies[s.a], B = bodies[s.b]
          const P = A.vel, R = A.spin, Q = B.vel, S = B.spin
          // Speed of the two surfaces relative to each other
          const ux = P.x + R.y * s.az - R.z * s.ay - (Q.x + S.y * s.bz - S.z * s.by)
          const uy = P.y + R.z * s.ax - R.x * s.az - (Q.y + S.z * s.bx - S.x * s.bz)
          const uz = P.z + R.x * s.ay - R.y * s.ax - (Q.z + S.x * s.by - S.y * s.bx)
          const un = ux * s.nx + uy * s.ny + uz * s.nz
          // Stop them moving into each other, without any bounce. In the soft zone, only slow them.
          const firm = Math.min(1, s.depth / GAP)
          const before = s.sum
          s.sum = Math.max(0, before - un * s.w * firm)
          const hit = s.sum - before
          let fx = s.nx * hit, fy = s.ny * hit, fz = s.nz * hit
          // Friction
          const tx = ux - s.nx * un, ty = uy - s.ny * un, tz = uz - s.nz * un
          const ut = Math.sqrt(tx * tx + ty * ty + tz * tz)
          if (ut > 1e-4) {
            const f = -Math.min(ut * s.w * 0.3, FRICTION * s.sum / ROUNDS) / ut
            fx += tx * f; fy += ty * f; fz += tz * f
          }
          push(P, R, A.shape, s.ax, s.ay, s.az, fx, fy, fz)
          push(Q, S, B.shape, s.bx, s.by, s.bz, -fx, -fy, -fz)

          // Ease overlaps apart
          const na = nudge[s.a], nb = nudge[s.b]
          const gx = na.p.x + na.r.y * s.az - na.r.z * s.ay - (nb.p.x + nb.r.y * s.bz - nb.r.z * s.by)
          const gy = na.p.y + na.r.z * s.ax - na.r.x * s.az - (nb.p.y + nb.r.z * s.bx - nb.r.x * s.bz)
          const gz = na.p.z + na.r.x * s.ay - na.r.y * s.ax - (nb.p.z + nb.r.x * s.by - nb.r.y * s.bx)
          const left = Math.min((s.depth - GAP) * SOFT, 0.03) - (gx * s.nx + gy * s.ny + gz * s.nz)
          if (left <= 0) continue
          const g = left * s.w * 0.5
          push(na.p, na.r, A.shape, s.ax, s.ay, s.az, s.nx * g, s.ny * g, s.nz * g)
          push(nb.p, nb.r, B.shape, s.bx, s.by, s.bz, -s.nx * g, -s.ny * g, -s.nz * g)
        }
      }
      for (let i = 0; i < N; i++) {
        const A = bodies[i]
        A.pos.addScaledVector(A.vel, dt).add(nudge[i].p)
        turn(A, v.copy(A.spin).multiplyScalar(dt).add(nudge[i].r))
      }
    },
    // The mouse pushes like a soft, invisible pole sticking into the screen
    push(origin, ray, speed, dt) {
      for (let i = 0; i < N; i++) {
        const A = bodies[i]
        const off = v.subVectors(A.pos, origin)
        off.addScaledVector(ray, -off.dot(ray))
        const d = off.length()
        const range = A.shape.reach * 0.7 + 0.9
        if (d > range) continue
        const x = 1 - d / range
        const power = x * x * (3 - 2 * x)
        const light = 1.6 / (0.6 + A.shape.mass)
        // Spin a little, as if pushed off-centre
        t.crossVectors(ray, off).multiplyScalar((power * 1.4 * dt) / (d + 0.4))
        A.spin.add(t)
        off.multiplyScalar((power * 150 * light) / (d + 0.35)).addScaledVector(speed, power * 11 * light)
        A.vel.addScaledVector(off, dt)
      }
    },
  }
}
