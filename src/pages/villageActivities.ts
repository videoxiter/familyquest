import * as T from 'three'
import type { createPet } from '../components/petModel'
import type { RoomState } from './LivingRoom'

export type Visitor = Pick<RoomState['guests'][number], 'kind' | 'look' | 'token'>
export type Activity = 'walk' | 'ball' | 'work'

// Снаряжение создаём один раз на выбор профессии. Все предметы остаются в дереве сцены для общей очистки.
export function workshop(scene: T.Scene, job: number | null) {
  const bench = new T.Group()
  const ball = new T.Group()
  scene.add(bench, ball)
  function item(
    parent: T.Group,
    shape: 'box' | 'round' | 'tube',
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const geo =
      shape === 'box'
        ? new T.BoxGeometry()
        : shape === 'round'
          ? new T.SphereGeometry(0.5, 16, 12)
          : new T.CylinderGeometry(0.5, 0.5, 1, 16)
    const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color }))
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  const red = 0xff4b54,
    gold = 0xffb52c,
    blue = 0x2184cb,
    white = 0xffefce,
    wood = 0x92442a,
    green = 0x41ad50,
    ink = 0x273055
  item(ball, 'round', red, 0, 0, 0, 0.54, 0.54, 0.54)
  item(ball, 'tube', white, 0, 0, 0, 0.55, 0.13, 0.55)
  const tool = new T.Group()
  bench.add(tool)
  const handle = new T.Vector3()
  let animate = (t: number) => {
    tool.rotation.z = 0.23 * Math.sin(t * 4)
  }
  switch (job) {
    case 0: {
      item(tool, 'tube', ink, 0, 0, 0.24, 0.87, 0.13, 0.87)
      item(tool, 'box', wood, 0, 0, -0.17, 0.12, 0.1, 0.56)
      const cake = item(tool, 'tube', gold, 0, 0.1, 0.24, 0.7, 0.07, 0.7)
      animate = (t) => {
        const a = Math.max(0, Math.sin(t * 3))
        tool.rotation.x = 0.18 * Math.sin(t * 3)
        cake.position.y = 0.12 + 0.83 * a
        cake.rotation.x = Math.PI * 2 * Math.min(1, ((t * 3) % (2 * Math.PI)) / Math.PI)
      }
      break
    }
    case 1: {
      item(tool, 'tube', wood, 0, -0.28, 0, 0.58, 0.48, 0.58)
      const flower = new T.Group()
      tool.add(flower)
      item(flower, 'tube', green, 0, 0.34, 0, 0.07, 0.8, 0.07)
      for (let i = 0; i < 6; i++)
        item(
          flower,
          'round',
          red,
          0.2 * Math.sin(i * 1.047),
          0.76 + 0.2 * Math.cos(i * 1.047),
          0,
          0.28,
          0.28,
          0.18,
        )
      item(flower, 'round', gold, 0, 0.76, 0.1, 0.26, 0.26, 0.18)
      animate = (t) => {
        flower.scale.setScalar(0.7 + 0.3 * Math.sin(t * 2))
        flower.rotation.z = 0.16 * Math.sin(t * 3)
      }
      break
    }
    case 2: {
      item(tool, 'tube', wood, 0, 0, 0, 0.08, 1.22, 0.08)
      item(tool, 'box', gold, 0, -0.61, 0, 0.68, 0.22, 0.21)
      for (let i = 0; i < 5; i++) item(tool, 'box', white, (i - 2) * 0.13, -0.76, 0, 0.09, 0.16, 0.17)
      animate = (t) => {
        tool.rotation.z = 0.65 * Math.sin(4 * t)
        tool.position.y = 0.84 * Math.cos(tool.rotation.z)
      }
      break
    }
    case 3: {
      item(tool, 'round', 0x36decb, 0, 0, 0, 0.72, 0.7, 0.72)
      item(tool, 'tube', blue, 0, 0.41, 0, 0.28, 0.42, 0.28)
      item(tool, 'tube', white, 0, 0.63, 0, 0.35, 0.08, 0.35)
      const bubbles = Array.from({ length: 5 }, () => item(tool, 'round', 0x82ffeb, 0, 0, 0, 0.14, 0.14, 0.14))
      animate = (t) => {
        tool.rotation.z = 0.27 * Math.sin(t * 2)
        bubbles.forEach((v, i) => {
          const a = (t + i * 0.2) % 1
          v.position.set(0.19 * Math.sin(i + a * 5), 0.68 + a, 0.05)
          v.scale.setScalar(0.18 * (1 - a))
        })
      }
      break
    }
    case 4: {
      item(bench, 'box', wood, 0.6, 0.73, 0, 0.94, 1.08, 0.14)
      item(bench, 'box', white, 0.6, 0.73, 0.08, 0.82, 0.96, 0.04)
      const paint = [red, gold, blue].map((c, i) =>
        item(bench, 'box', c, 0.6, 0.95 - i * 0.22, 0.12, 0.65, 0.13, 0.035),
      )
      item(tool, 'tube', wood, 0, 0, 0, 0.08, 0.7, 0.08)
      item(tool, 'round', red, 0, 0.38, 0, 0.16, 0.24, 0.13)
      animate = (t) => {
        const a = (t * 1.3) % 3
        tool.position.set(0.3 + 0.6 * (a % 1), 0.6 - Math.floor(a) * 0.22, 0.21)
        paint.forEach((v, i) => {
          v.scale.x = 0.65 * T.MathUtils.clamp(a - i, 0, 1)
          v.position.x = 0.28 + v.scale.x / 2
        })
      }
      break
    }
    case 5: {
      item(tool, 'tube', wood, 0, 0.19, 0, 0.1, 0.68, 0.1)
      item(tool, 'box', ink, 0, 0.55, 0, 0.42, 0.23, 0.24)
      for (let i = 0; i < 3; i++)
        item(bench, 'box', i === 1 ? gold : wood, 0.52, 0.11 + i * 0.21, 0, 0.64, 0.2, 0.53)
      animate = (t) => {
        tool.rotation.z = -1.52 * Math.abs(Math.sin(t * 4))
      }
      break
    }
    case 6: {
      item(tool, 'tube', red, 0, -0.16, 0, 0.8, 0.45, 0.8)
      item(tool, 'tube', white, 0, 0.09, 0, 0.85, 0.07, 0.85)
      const sticks = [-1, 1].map((s) => item(tool, 'tube', gold, s * 0.21, 0.37, 0, 0.075, 0.52, 0.075))
      animate = (t) =>
        sticks.forEach((v, i) => {
          v.position.y = 0.48 + 0.13 * Math.sin(t * 10 + i * Math.PI)
          v.rotation.z = (i ? 1 : -1) * 0.32
        })
      break
    }
    case 7: {
      for (const x of [-0.21, 0.21]) {
        item(tool, 'tube', ink, x, 0, 0, 0.4, 0.6, 0.4).rotation.x = Math.PI / 2
        item(tool, 'tube', blue, x, 0, 0.31, 0.34, 0.05, 0.34).rotation.x = Math.PI / 2
      }
      animate = (t) => {
        tool.position.y = 1.19
        tool.rotation.y = 0.72 * Math.sin(t * 2)
      }
      break
    }
  }
  return {
    ball,
    bench,
    work(pet: ReturnType<typeof createPet>, t: number) {
      bench.position.copy(pet.root.position)
      bench.rotation.y = pet.root.rotation.y
      bench.translateZ(0.74)
      tool.position.set(0, 0.71, 0)
      animate(t)
      pet.reach(tool.getWorldPosition(handle))
    },
  }
}
