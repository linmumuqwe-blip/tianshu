import { defaultServiceInstances } from '@test-mocks/main/application'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BaseService } from '@main/core/lifecycle'

import { RuntimeActivityService } from '../RuntimeActivityService'

describe('RuntimeActivityService', () => {
  const sleepHolds = new Set<symbol>()

  beforeEach(() => {
    BaseService.resetInstances()
    sleepHolds.clear()
    vi.spyOn(defaultServiceInstances.PowerService, 'preventSleep').mockImplementation(() => {
      const token = Symbol()
      sleepHolds.add(token)
      return {
        dispose: vi.fn(() => {
          sleepHolds.delete(token)
        })
      }
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it('keeps concurrent tasks active until their own handles are released', () => {
    const activity = new RuntimeActivityService()
    expect(activity.hasActiveTasks()).toBe(false)
    const first = activity.begin('first')
    const second = activity.begin('second')
    expect(activity.hasActiveTasks()).toBe(true)
    expect(sleepHolds.size).toBe(2)
    first.dispose()
    first.dispose()
    expect(activity.hasActiveTasks()).toBe(true)
    expect(sleepHolds.size).toBe(1)
    second.dispose()
    expect(activity.hasActiveTasks()).toBe(false)
    expect(sleepHolds.size).toBe(0)
  })

  it('tracks tasks independently of whether power prevention takes effect', () => {
    vi.mocked(defaultServiceInstances.PowerService.preventSleep).mockReturnValue({ dispose: vi.fn() })
    const activity = new RuntimeActivityService()
    const hold = activity.begin('without-power-blocker')
    expect(sleepHolds.size).toBe(0)
    expect(activity.hasActiveTasks()).toBe(true)
    hold.dispose()
    expect(activity.hasActiveTasks()).toBe(false)
  })

  it('reports the busy/idle edge once, with the reason that flipped it', () => {
    const activity = new RuntimeActivityService()
    const changes: { active: boolean; reason: string }[] = []
    const subscription = activity.onActivityChanged((change) => changes.push(change))

    const first = activity.begin('ai:stream:topic:model')
    // Nested work must not announce a second "started".
    const second = activity.begin('agent:runtime')
    expect(changes).toEqual([{ active: true, reason: 'ai:stream:topic:model' }])

    first.dispose()
    expect(changes).toHaveLength(1)
    second.dispose()
    expect(changes).toEqual([
      { active: true, reason: 'ai:stream:topic:model' },
      { active: false, reason: 'agent:runtime' }
    ])

    subscription.dispose()
    activity.begin('ignored').dispose()
    expect(changes).toHaveLength(2)
  })

  it('releases outstanding power holds when the service stops', () => {
    const activity = new RuntimeActivityService()
    const hold = activity.begin('pending')
    activity['onStop']()
    expect(activity.hasActiveTasks()).toBe(false)
    expect(sleepHolds.size).toBe(0)
    hold.dispose()
    expect(sleepHolds.size).toBe(0)
  })
})
