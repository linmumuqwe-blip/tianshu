/**
 * 「吃白饭」小游戏的纯逻辑：不碰 DOM，也不知道 React 的存在。
 *
 * 游戏期间主进程把桌宠窗口拉成屏幕底部的横条舞台，这一层只负责推进
 * 「饭从上面掉 → 宠物横着跑 → 碰到就吃 → 吃完收场」。把数值和判定抽出来
 * 是为了能在没有 Electron 的环境里直接跑单测。
 */

export type BaifanRiceKind = 'bowl' | 'ball'

export interface BaifanRice {
  id: number
  kind: BaifanRiceKind
  /** 横向中心（窗口内的 px）。 */
  x: number
  /** 距舞台上沿的纵向位置（px）。 */
  y: number
  vy: number
}

/** 舞台几何由渲染端按窗口实际尺寸量出来传进来，逻辑层不猜像素。 */
export interface BaifanArena {
  /** 宠物静止时的中心 x。 */
  centerX: number
  /** 宠物能离开中心的距离，同时也是饭粒生成的横向范围。 */
  halfSpan: number
  /** 地面线 y（宠物脚底）。 */
  groundY: number
  /** 咬到的横向半径。 */
  eatPx: number
}

export interface BaifanRound {
  rice: BaifanRice[]
  score: number
  spawned: number
  /** 掉到地上没接住的个数。 */
  missed: number
  elapsed: number
  nextSpawnAt: number
  /** 咀嚼剩余秒数：大于 0 时宠物原地不动。 */
  chewLeft: number
  petX: number
  facing: 1 | -1
  phase: 'playing' | 'done'
  doneFor: number
  seq: number
}

export interface BaifanStepResult {
  /** 本帧吃到的饭，用来放吃的声音/气泡。 */
  ate: BaifanRiceKind | null
  /** 本帧漏掉的个数。 */
  dropped: number
  /** 收尾动画也播完了，调用方该关掉舞台。 */
  finished: boolean
}

export const BAIFAN_RULES = {
  /** 一碗饭的总数。 */
  totalRice: 6,
  firstSpawnDelay: 1.1,
  spawnGap: 1.15,
  gravity: 1100,
  terminalVy: 900,
  petSpeed: 760,
  chewSeconds: 0.24,
  /** 掉到地面以下多少算漏掉。 */
  missSlack: 12,
  /** 能咬到的纵向窗口（相对地面，向上）。 */
  biteTop: 84,
  /** 生成时是「碗饭」的概率，其余是饭团。 */
  bowlChance: 0.38,
  /** 吃完后收尾停留的秒数。 */
  doneHold: 1.6,
  /** 单帧步长上限：窗口被拖动或掉帧时不让饭瞬移。 */
  maxStep: 0.05
} as const

export function createBaifanRound(arena: BaifanArena): BaifanRound {
  return {
    rice: [],
    score: 0,
    spawned: 0,
    missed: 0,
    elapsed: 0,
    nextSpawnAt: BAIFAN_RULES.firstSpawnDelay,
    chewLeft: 0,
    petX: arena.centerX,
    facing: 1,
    phase: 'playing',
    doneFor: 0,
    seq: 1
  }
}

/**
 * 推进一帧。`dtSeconds` 是真实经过的秒数，内部会夹到 `maxStep`。
 */
export function stepBaifan(round: BaifanRound, arena: BaifanArena, dtSeconds: number): BaifanStepResult {
  const rules = BAIFAN_RULES
  const dt = Math.min(rules.maxStep, Math.max(0, dtSeconds))
  const result: BaifanStepResult = { ate: null, dropped: 0, finished: false }

  round.elapsed += dt

  // 掉落节奏：只在游戏阶段生成。
  if (round.phase === 'playing' && round.spawned < rules.totalRice && round.elapsed >= round.nextSpawnAt) {
    round.spawned += 1
    round.nextSpawnAt = round.elapsed + rules.spawnGap
    round.rice.push({
      id: round.seq++,
      kind: Math.random() < rules.bowlChance ? 'bowl' : 'ball',
      x: arena.centerX + (Math.random() * 2 - 1) * arena.halfSpan,
      y: -28,
      vy: 0
    })
  }

  for (const item of round.rice) {
    item.vy = Math.min(rules.terminalVy, item.vy + rules.gravity * dt)
    item.y += item.vy * dt
  }

  if (round.phase === 'playing') {
    if (round.chewLeft > 0) {
      round.chewLeft = Math.max(0, round.chewLeft - dt)
    } else {
      // 追最近地面的那粒饭；没有饭就慢慢回到中间。
      let target: BaifanRice | null = null
      for (const item of round.rice) {
        if (item.y > arena.groundY - 10) continue
        if (!target || item.y > target.y) target = item
      }
      if (target) {
        const dx = target.x - round.petX
        if (Math.abs(dx) > 2) {
          round.petX += Math.sign(dx) * Math.min(Math.abs(dx), rules.petSpeed * dt)
          round.facing = dx >= 0 ? 1 : -1
        }
      } else {
        const drift = arena.centerX - round.petX
        if (Math.abs(drift) > 1) {
          round.petX += Math.sign(drift) * Math.min(Math.abs(drift), rules.petSpeed * 0.4 * dt)
          round.facing = drift >= 0 ? 1 : -1
        }
      }
      const low = arena.centerX - arena.halfSpan
      const high = arena.centerX + arena.halfSpan
      round.petX = Math.min(high, Math.max(low, round.petX))
    }

    const remaining: BaifanRice[] = []
    for (const item of round.rice) {
      const inBiteZone = item.y >= arena.groundY - rules.biteTop && item.y <= arena.groundY + 6
      if (inBiteZone && Math.abs(item.x - round.petX) <= arena.eatPx) {
        round.score += 1
        round.chewLeft = rules.chewSeconds
        result.ate = item.kind
        continue
      }
      if (item.y > arena.groundY + rules.missSlack) {
        round.missed += 1
        result.dropped += 1
        continue
      }
      remaining.push(item)
    }
    round.rice = remaining

    if (round.spawned >= rules.totalRice && round.rice.length === 0) {
      round.phase = 'done'
      round.doneFor = 0
    }
  } else {
    round.doneFor += dt
    if (round.doneFor >= rules.doneHold) result.finished = true
  }

  return result
}
