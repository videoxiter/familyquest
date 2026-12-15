import * as T from 'three'
import { createPet, type Species } from '../components/petModel'

import { workshop, type Activity, type Visitor } from './villageActivities'

const sites = [
  [0, 0],
  [-6, 0],
  [6, 0],
  [-6, -6],
  [0, -6],
  [6, -6],
  [-6, 6],
  [0, 6],
  [6, 6],
]
const roofs = [0xe96545, 0x498881, 0xb13c58, 0x586cc6, 0x298d9e, 0x6eaf59, 0x99436c, 0x296784, 0x4abadd]
export function makeVillage(
  canvas: HTMLCanvasElement,
  species: Species,
  stars: number,
  unlocked: number,
  job: number | null,
  onPick: (i: number) => void,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio))
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-12, 12, 10, -10, 0.1, 120)
  const light = new T.DirectionalLight(0xffecc4, 2.4)
  light.position.set(-7, 12, 5)
  scene.add(light, new T.HemisphereLight(0xfffcfa, 0xb19cb8, 1.9))
  scene.background = new T.Color(0x71bfd0)
  const geometries = [
    new T.BoxGeometry(),
    new T.SphereGeometry(0.5, 12, 8),
    new T.CylinderGeometry(0.5, 0.5, 1, 16),
    new T.ConeGeometry(0.7, 1, 4),
    new T.ConeGeometry(0.55, 1, 10),
  ]
  const batches = new Map<number, T.Matrix4[]>()
  const dummy = new T.Object3D()
  // На крупном плане убираем целое здание перед героями, оставляя дорожки.
  let building = -1
  const owners = new Map<T.Matrix4, number>()
  function part(
    shape: number,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    tilt = 0,
  ) {
    dummy.position.set(x, y, z)
    dummy.scale.set(w, h, d)
    dummy.rotation.set(0, r, tilt)
    dummy.updateMatrix()
    const key = shape * 0x1000000 + c
    if (!batches.has(key)) batches.set(key, [])
    const matrix = dummy.matrix.clone()
    batches.get(key)!.push(matrix)
    if (building >= 0) owners.set(matrix, building)
  }
  type Dimensions = [
    color: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    rotation?: number,
    tilt?: number,
  ]
  const box = (...args: Dimensions) => part(0, ...args)
  const ball = (...args: Dimensions) => part(1, ...args)
  const tube = (...args: Dimensions) => part(2, ...args)
  const wood = 0x87513d,
    cream = 0xffefb7,
    grass = 0x94c56b,
    gold = 0xffbb39,
    ink = 0x29495b
  function tree(x: number, z: number, size: number, pine = false) {
    tube(wood, x, 0.52 * size, z, 0.22 * size, size, 0.22 * size)
    if (pine) {
      for (let i = 0; i < 3; i++)
        part(
          4,
          i === 1 ? 0x318476 : 0x226958,
          x,
          (1.1 + i * 0.54) * size,
          z,
          (1.55 - i * 0.3) * size,
          1.4 * size,
          (1.55 - i * 0.3) * size,
        )
    } else {
      ball(0x468858, x, 1.45 * size, z, 1.6 * size, 1.8 * size, 1.65 * size)
      ball(0x79af43, x - 0.22 * size, 1.86 * size, z + 0.12 * size, 1.26 * size, 1.3 * size, 1.3 * size)
      for (let i = 0; i < 4; i++)
        ball(
          0xf5793a,
          x + Math.cos(i * 1.9) * 0.54 * size,
          (1.46 + Math.sin(i * 1.9) * 0.41) * size,
          z + 0.61 * size,
          0.19,
          0.19,
          0.19,
        )
    }
    ball(0x6caa65, x + 0.24, 0.014, z, 1.8 * size, 0.05, 1.5 * size)
  }
  box(0xb88357, 0, -0.8, 0, 20, 1.4, 20)
  box(grass, 0, -0.16, 0, 20.2, 0.32, 20.2)
  for (let j = 0; j < 4; j++) {
    const n = j * 6 - 9
    box(0xf4d597, 0, 0.018, n, 19.5, 0.04, 1.14)
    box(0xf4d597, n, 0.022, 0, 1.14, 0.04, 19.5)
    for (let i = -9; i <= 9; i++) box(0xe9bc81, i, 0.048, n + 0.4, 0.49, 0.012, 0.12)
  }
  for (let i = 0; i < 54; i++) {
    const n = i * 1.74,
      r = 12 + (i % 7) * 0.94
    box(0xb8eddf, Math.sin(n) * r, -0.52, Math.cos(n) * r, 0.47 + (i % 4) * 0.29, 0.04, 0.12)
  }
  const targets: T.Mesh[] = []
  const targetMaterial = new T.MeshBasicMaterial({ visible: false })
  const targetGeo = new T.BoxGeometry(5.5, 2.8, 5.5)
  for (const [i, [x, z]] of sites.entries()) {
    const hit = new T.Mesh(targetGeo, targetMaterial)
    hit.position.set(x, 1.4, z)
    hit.userData.site = i
    targets.push(hit)
    hit.updateMatrixWorld()
    const roof = roofs[i]
    box(0xf4d597, x, 0.03, z + 1.85, 1.23, 0.035, 2.18)
    tube(unlocked >= i * 3 ? cream : ink, x, 0.055, z + 2.17, 1.04, 0.05, 1.04)
    building = i
    if (i === 1) {
      for (const [dx, dz] of [
        [-1.6, -1.3],
        [1.6, -1.4],
        [-1.85, 0.56],
        [1.89, 0.5],
      ])
        tree(x + dx, z + dz, 1.23, true)
      tube(0xf8e2b9, x, 0.24, z, 2.28, 0.45, 2.28)
      tube(0x49bfd1, x, 0.48, z, 2.05, 0.08, 2.05)
      tube(cream, x, 0.94, z, 0.36, 0.95, 0.36)
      tube(0xf8e2b9, x, 1.42, z, 1.1, 0.2, 1.1)
      ball(0x83dcf1, x, 1.7, z, 0.6, 0.5, 0.61)
    } else if (i === 5) {
      for (let row = 0; row < 3; row++) {
        box(wood, x, 0.11, z - 1.52 + row, 3.8, 0.22, 0.85)
        for (let k = 0; k < 6; k++) {
          const px = x - 1.5 + 0.6 * k,
            pz = z - 1.52 + row
          ball(0x357c4e, px, 0.32, pz, 0.49, 0.42, 0.49)
          ball([0xfc8867, gold, 0xb882c0][row], px, 0.55, pz, 0.36, 0.37, 0.36)
        }
      }
      tree(x + 2, z - 1.7, 1.3)
      for (let k = -2; k <= 2; k++) box(cream, x + k, 0.47, z - 2.24, 0.13, 0.98, 0.14)
      box(cream, x, 0.69, z - 2.24, 4.4, 0.15, 0.13)
    } else if (i === 8) {
      ball(0x42a3c4, x, 0.035, z, 5.3, 0.14, 4.45)
      for (let j = 0; j < 5; j++) box(wood, x, 0.15, z + 2 - j * 0.32, 1.03, 0.12, 0.28)
      tree(x - 2, z - 1.7, 1.24, true)
      for (let k = 0; k < 3; k++) {
        ball(cream, x + 0.56 * k, 0.21, z - 0.69 + 0.27 * k, 0.42, 0.25, 0.29)
        ball(gold, x + 0.56 * k + 0.14, 0.37, z - 0.69 + 0.27 * k, 0.23, 0.22, 0.23)
      }
    } else {
      const h = i === 3 ? 2.45 : i === 6 ? 2.28 : 1.88,
        w = i === 7 ? 4.1 : 3.26
      box(0x76ad64, x + 0.18, 0.034, z, 4.3, 0.05, 3.22)
      box(wood, x, 0.16, z, w + 0.19, 0.28, 2.46)
      box(i === 6 ? 0xffbe83 : cream, x, h / 2 + 0.24, z, w, h, 2.3)
      box(ink, x, h + 0.19, z, w + 0.44, 0.18, 2.72)
      part(3, roof, x, h + 0.96, z, w + 0.64, 1.51, 2.98, Math.PI / 4)
      box(wood, x, 0.81, z + 1.17, 0.75, 1.48, 0.13)
      ball(gold, x + 0.19, 0.75, z + 1.28, 0.12, 0.12, 0.12)
      for (const sign of [-1, 1]) {
        for (const j of [0, 1]) {
          const px = x + sign * (j ? w / 2 : 1.06),
            pz = z + (j ? 0 : 1.17)
          const pane = (c: number, y: number, b: number, a: number, off: number) =>
            box(c, px + (j ? sign * off : 0), y, pz + (j ? 0 : off), j ? 0.08 : b, a, j ? b : 0.08)
          pane(ink, 1.18, 0.78, 0.85, 0)
          pane(gold, 1.18, 0.61, 0.68, 0.055)
          pane(wood, 1.18, 0.06, 0.71, 0.12)
          pane(wood, 1.18, 0.7, 0.07, 0.12)
        }
      }
      if (i === 2 || i === 6) {
        for (let j = 0; j < 9; j++)
          box(j % 2 ? cream : roof, x - 1.44 + 0.36 * j, 1.89, z + 1.51, 0.36, 0.18, 0.84)
        if (i === 6) for (const sign of [-1, 1]) tube(cream, x + sign * 1.46, 0.92, z + 1.66, 0.15, 1.81, 0.15)
      } else if (i === 7) {
        tube(ink, x, 3.35, z, 0.63, 1.8, 0.63)
        part(4, roof, x, 4.46, z, 1.16, 0.81, 1.16)
        ball(cream, x, 3.76, z + 0.33, 0.6, 0.6, 0.08)
        box(ink, x, 3.85, z + 0.4, 0.04, 0.2, 0.05)
        box(ink, x + 0.08, 3.77, z + 0.4, 0.15, 0.04, 0.05)
        for (const d of [-0.22, 0.22]) box(ink, x, 0.073, z - 1.96 + d, 5, 0.11, 0.08)
      } else {
        box(wood, x + 1, h + 1.04, z - 0.41, 0.42, 1.34, 0.43)
        box(cream, x + 1, h + 1.7, z - 0.41, 0.52, 0.17, 0.51)
      }
      tree(x - 2.14, z - 0.96, 0.84, i === 3)
      if (i !== 7) tree(x + 2.01, z + 0.36, 0.71)
    }
    for (const sign of [-1, 1]) {
      const px = x + 2.22 * sign
      tube(ink, px, 0.74, z + 1.82, 0.095, 1.45, 0.095)
      ball(0xffde80, px, 1.55, z + 1.82, 0.39, 0.45, 0.39)
      part(4, ink, px, 1.84, z + 1.82, 0.54, 0.27, 0.54)
    }
    building = -1
    if (unlocked < i * 3) {
      box(ink, x, 0.55, z + 1.71, 1, 0.53, 0.18)
      box(cream, x, 0.55, z + 1.83, 0.56, 0.11, 0.07)
    }
  }
  for (let n = 0; n < Math.min(stars, 24); n++) {
    const x = -8.28 + 0.72 * n
    tube(wood, x, 0.42, 9.73, 0.052, 0.86, 0.052)
    box(n % 2 ? 0xf16a51 : gold, x + 0.15, 0.81, 9.73, 0.32, 0.28, 0.05)
  }
  const buildings = sites.map(() => ({
    hidden: false,
    parts: [] as { mesh: T.InstancedMesh; index: number; matrix: T.Matrix4 }[],
  }))
  const below = new T.Matrix4().makeTranslation(0, -20, 0)
  function clearView() {
    const dx = Math.sin(angle),
      dz = Math.cos(angle)
    sites.forEach(([x, z], i) => {
      const b = buildings[i],
        along = (x - p.x) * dx + (z - p.z) * dz,
        side = (x - p.x) * dz - (z - p.z) * dx
      const hide = zoom > 1 && along > 1 && along < 7 && Math.abs(side) < 4
      if (hide === b.hidden) return
      b.hidden = hide
      for (const { mesh, index, matrix } of b.parts) {
        mesh.setMatrixAt(index, hide ? below : matrix)
        mesh.instanceMatrix.needsUpdate = true
      }
    })
  }
  for (const [key, transforms] of batches) {
    const geo = geometries[Math.floor(key / 0x1000000)]
    const mesh = new T.InstancedMesh(
      geo,
      new T.MeshStandardMaterial({ color: key % 0x1000000, roughness: 0.84 }),
      transforms.length,
    )
    transforms.forEach((v, i) => {
      mesh.setMatrixAt(i, v)
      const owner = owners.get(v)
      if (owner !== undefined) buildings[owner].parts.push({ mesh, index: i, matrix: v })
    })
    mesh.computeBoundingSphere()
    scene.add(mesh)
  }
  const pet = createPet(species, 0, false, {})
  pet.root.scale.setScalar(0.76)
  const marker = new T.Mesh(new T.TorusGeometry(0.78, 0.08, 8, 36), new T.MeshBasicMaterial({ color: 0xfff185 }))
  marker.rotation.x = Math.PI / 2
  const pointer = new T.Mesh(
    new T.OctahedronGeometry(0.29),
    new T.MeshStandardMaterial({ color: 0xffbd31, emissive: 0x994a11 }),
  )
  const shadow = new T.Mesh(
    new T.CircleGeometry(0.51, 22),
    new T.MeshBasicMaterial({ color: 0x271e37, transparent: true, opacity: 0.26 }),
  )
  shadow.rotation.x = -Math.PI / 2
  scene.add(marker, pointer, pet.root, shadow)
  const props = workshop(scene, job)
  let mode: Activity = 'walk'
  const guests: { pet: ReturnType<typeof createPet>; shade: T.Mesh; path: T.Vector3[]; side: number }[] = []
  function clearGuests() {
    for (const g of guests) {
      scene.remove(g.pet.root, g.shade)
      g.pet.dispose()
    }
    guests.length = 0
  }
  function company(list: Visitor[]) {
    clearGuests()
    list.forEach(({ kind, look }, i) => {
      const friend = createPet(kind, 0, false, look || {})
      friend.root.scale.setScalar(0.61)
      const shade = shadow.clone()
      scene.add(friend.root, shade)
      const side = i ? 1 : -1
      friend.root.position.copy(marker.position).x += side * 1.38
      guests.push({ pet: friend, shade, path: [], side })
    })
    dirty = true
  }
  const ray = new T.Raycaster(),
    aim = new T.Vector3(),
    camAim = new T.Vector3()
  const p = new T.Vector3(0, 0.1, 2.17)
  let route: T.Vector3[] = [],
    active = 0,
    angle = 0.32,
    zoom = 1,
    paused = false,
    still = matchMedia('(prefers-reduced-motion: reduce)').matches,
    visible = true
  let stride = 0,
    turn = 0,
    time = 0,
    previous = 0,
    raf = 0,
    dirty = true
  function path(p: T.Vector3, x: number, z: number) {
    const end = new T.Vector3(x, 0.1, z + 2.17)
    const road = Math.round((p.z - 3) / 6) * 6 + 3
    const left = Math.floor((p.x - 3) / 6) * 6 + 3
    const across = Math.abs(p.x - left) < 0.01 || x < p.x ? left : left + 6
    const onVertical = Math.abs(across - p.x) < 0.01
    let route = onVertical ? [] : [new T.Vector3(p.x, 0.1, road), new T.Vector3(across, 0.1, road)]
    if (!onVertical && road === z + 3) route.pop()
    route.push(
      new T.Vector3(onVertical || road !== z + 3 ? across : p.x, 0.1, z + 3),
      new T.Vector3(x, 0.1, z + 3),
      end,
    )
    if (p.distanceTo(end) < 0.01) route = []
    if (still || paused) {
      p.copy(end)
      route = []
    }
    return route
  }
  function pick(i: number) {
    if (i < 0 || i >= sites.length || i * 3 > unlocked) return
    active = i
    const [x, z] = sites[i]
    const end = new T.Vector3(x, 0.1, z + 2.17)
    route = path(p, x, z)
    for (const g of guests) g.path = path(g.pet.root.position, x + 1.38 * g.side, z)
    marker.position.copy(end)
    pointer.position.set(x, 2.4, end.z)
    dirty = true
  }
  pick(0)
  route = []
  function resize() {
    const ratio = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight),
      h = Math.max(12, 14.7 / ratio) / zoom
    camera.top = h
    camera.bottom = -h
    camera.left = -h * ratio
    camera.right = h * ratio
    camera.updateProjectionMatrix()
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    dirty = true
  }
  function frame(stamp: number) {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden || (!dirty && (paused || still || stamp - previous < 32))) return
    const dt = paused || still ? 0 : Math.min(0.06, (stamp - previous) / 1000)
    previous = stamp
    time += dt
    const target = route[0]
    if (target && dt) {
      const dist = target.distanceTo(p)
      if (dist < dt * 4.6) {
        p.copy(target)
        route.shift()
      } else {
        turn = Math.atan2(target.x - p.x, target.z - p.z)
        p.lerp(target, (dt * 4.6) / dist)
        stride += dt * 13
      }
    } else if (!target) turn = angle
    pet.root.position.copy(p)
    shadow.position.set(p.x, 0.096, p.z)
    pet.pose(time, turn, 0, 0, target ? 0 : 0.25, false, 1, stride, target ? 1 : 0, target ? 0 : 0.38)
    const gathering = !!route.length || guests.some((g) => g.path.length)
    const playing = mode === 'ball' && !gathering
    const working = mode === 'work' && !gathering && job !== null
    props.ball.visible = playing
    props.bench.visible = working
    pointer.visible = !playing && !working
    if (working) {
      pet.pose(time, angle + 0.48, 0, 0.37, 0.16, false, 1)
      props.work(pet, time)
    }
    const beat = time * 1.18
    const cycle = guests.length === 2 ? [-1, 0, 1, 0] : guests.length ? [-1, 0] : [0]
    const from = cycle[Math.floor(beat) % cycle.length],
      to = cycle[(Math.floor(beat) + 1) % cycle.length]
    const f = beat % 1
    if (playing) {
      props.ball.position.set(p.x + 1.38 * (from + (to - from) * f), p.y + 0.7 + 4 * f * (1 - f), p.z + 0.64)
      props.ball.rotation.z = beat * 5
      pet.pose(time, 0, props.ball.position.x - p.x, -0.4, 0.31, false, 1, 0, 0, 0.8)
      pet.reach(props.ball.position)
    }
    for (const g of guests) {
      const pos = g.pet.root.position,
        next = g.path[0]
      let facing = -g.side * 0.77
      if (next) {
        facing = Math.atan2(next.x - pos.x, next.z - pos.z)
        const distance = pos.distanceTo(next)
        if (distance <= dt * 4.55) {
          pos.copy(next)
          g.path.shift()
        } else pos.lerp(next, (dt * 4.55) / distance)
      }
      const cheer = working || playing
      g.pet.pose(
        time,
        facing,
        0,
        playing ? -0.3 : 0,
        next ? 0 : 0.32,
        false,
        1,
        time * 14 + g.side,
        next ? 1 : 0,
        next ? 0 : 0.52,
      )
      if (!next && playing && (from === g.side || to === g.side)) g.pet.reach(props.ball.position)
      else if (!next && cheer) g.pet.clap(time)
      g.shade.position.set(pos.x, 0.096, pos.z)
    }
    pointer.rotation.y = time * 2
    pointer.position.y = 2.35 + 0.14 * Math.sin(time * 3)
    aim.set(p.x, 0.85, p.z).multiplyScalar(Math.min(1, (zoom - 1) * 0.84))
    camAim.lerp(aim, dirty || still ? 1 : 1 - Math.exp(-dt * 5))
    camera.position.set(Math.sin(angle) * 27, 25, Math.cos(angle) * 27).add(camAim)
    camera.lookAt(camAim)
    if (dirty || target) clearView()
    renderer.render(scene, camera)
    dirty = false
  }
  function tap(e: MouseEvent) {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      camera,
    )
    const hit = ray.intersectObjects(targets, false)[0]
    if (hit) onPick(hit.object.userData.site)
  }
  const resizeObserver = new ResizeObserver(resize)
  const observer = new IntersectionObserver((rows) => {
    visible = rows[rows.length - 1].isIntersecting
    dirty = true
  })
  observer.observe(canvas)
  resizeObserver.observe(canvas)
  resize()
  canvas.addEventListener('click', tap)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  function reduce() {
    still = motion.matches
    if (still) pick(active)
    dirty = true
  }
  motion.addEventListener('change', reduce)
  raf = requestAnimationFrame(frame)
  return {
    pick,
    company,
    activity(next: Activity) {
      mode = next
      dirty = true
    },
    view(delta: number, scale: number) {
      angle += delta
      zoom = scale
      resize()
    },
    pause(value: boolean) {
      paused = value
      dirty = true
    },
    dispose() {
      cancelAnimationFrame(raf)
      resizeObserver.disconnect()
      observer.disconnect()
      canvas.removeEventListener('click', tap)
      motion.removeEventListener('change', reduce)
      clearGuests()
      scene.remove(pet.root)
      pet.dispose()
      scene.traverse((m) => {
        if (m instanceof T.Mesh) {
          m.geometry.dispose()
          m.material.dispose()
          if (m instanceof T.InstancedMesh) m.dispose()
        }
      })
      targetGeo.dispose()
      targetMaterial.dispose()
      renderer.dispose()
    },
  }
}
