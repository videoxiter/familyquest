import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Group, Vector3 } from 'three'
import { workshop } from '../src/pages/villageActivities.ts'

test('Все восемь занятий меняют позу предметов, повторяются и следуют за питомцем', () => {
  for (let job = 0; job < 8; job++) {
    const scene = new Scene()
    const { bench, work } = workshop(scene, job)
    const root = new Group()
    const hand = new Vector3()
    root.position.set(-6, 0.1, 2)
    root.rotation.y = Math.PI / 2
    function frame(t) {
      work({root, reach: point => hand.copy(point)}, t)
      assert.ok(Math.abs(bench.position.x - root.position.x - 0.74) < 1e-6)
      assert.ok(hand.distanceTo(root.position) < 2)
      scene.updateMatrixWorld()
      const pose = []
      bench.traverse(node => { if (node.isMesh) pose.push(...node.matrixWorld.elements) })
      assert.ok(pose.length > 0 && pose.every(Number.isFinite))
      return pose
    }
    const start = frame(0)
    assert.notDeepEqual(frame(0.37), start, 'Занятие ' + job)
    assert.deepEqual(frame(0), start)
    root.position.set(6, 0.1, 8)
    frame(1.5)
  }
})
