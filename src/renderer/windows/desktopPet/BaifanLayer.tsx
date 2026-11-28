import { useEffect, useRef, useState } from 'react'

import bowlEmptyUrl from '@renderer/assets/images/desktopPet/baifan/bowl-empty.png'
import bowlFullUrl from '@renderer/assets/images/desktopPet/baifan/bowl-full.png'
import riceBallUrl from '@renderer/assets/images/desktopPet/baifan/rice-ball.png'

import { createBaifanRound, stepBaifan, type BaifanArena, type BaifanRice, type BaifanRiceKind } from './petBaifan'

interface BaifanLayerProps {
  /** 宠物所在的舞台节点：横向位移直接写在这个元素的 transform 上。 */
  stageRef: React.RefObject<HTMLDivElement | null>
  /** 顶部提示文案。 */
  hint: string
  onEat: (kind: BaifanRiceKind) => void
  onFinish: (score: number) => void
}

/** 每帧最多重绘一次饭粒的间隔（毫秒）；逻辑仍按 rAF 的频率推进。 */
const PAINT_INTERVAL_MS = 33

function measure(stage: HTMLDivElement): BaifanArena {
  const rect = stage.getBoundingClientRect()
  const centerX = rect.left + rect.width / 2
  // 舞台被拉成整屏宽，但宠物一次跑不了那么远，所以活动范围收窄到中间一段，
  // 饭也只落在这一段里——每一粒都是够得着的。
  const halfSpan = Math.max(60, Math.min(rect.width / 2 - 80, 460))
  return {
    centerX,
    halfSpan,
    groundY: rect.bottom - Math.max(4, rect.height * 0.02),
    eatPx: Math.max(34, Math.min(72, rect.width * 0.05))
  }
}

/**
 * 舞台上的饭粒层：自己跑 rAF 模拟，只把「吃到 / 结束」两件事抛给外面。
 *
 * 宠物本体仍由 DesktopPet 的既有渲染层负责，这里只改它的横向 transform，
 * 所以父组件不需要每帧重渲染。
 */
export function BaifanLayer({ stageRef, hint, onEat, onFinish }: BaifanLayerProps): React.ReactElement {
  const [rice, setRice] = useState<BaifanRice[]>([])
  const [score, setScore] = useState(0)
  const eatRef = useRef(onEat)
  const finishRef = useRef(onFinish)
  eatRef.current = onEat
  finishRef.current = onFinish

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const arena = measure(stage)
    const round = createBaifanRound(arena)
    const originalTransform = stage.style.transform
    let frame = 0
    let last = performance.now()
    let painted = last

    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      const result = stepBaifan(round, arena, dt)
      stage.style.transform = `translateX(${(round.petX - arena.centerX).toFixed(1)}px) scaleX(${round.facing})`
      if (result.ate) {
        setScore(round.score)
        eatRef.current(result.ate)
      }
      if (now - painted >= PAINT_INTERVAL_MS) {
        painted = now
        setRice(round.rice.map((item) => ({ ...item })))
      }
      if (result.finished) {
        stage.style.transform = originalTransform
        setRice([])
        finishRef.current(round.score)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      stage.style.transform = originalTransform
    }
  }, [stageRef])

  return (
    <div className="pet-baifan" aria-hidden="true">
      <div className="pet-baifan-bar">
        <span className="pet-baifan-score">
          <img src={bowlEmptyUrl} alt="" className="pet-baifan-badge" draggable={false} />× {score}
        </span>
        <span className="pet-baifan-hint">{hint}</span>
      </div>
      {rice.map((item) => (
        <img
          key={item.id}
          src={item.kind === 'bowl' ? bowlFullUrl : riceBallUrl}
          alt=""
          draggable={false}
          className={item.kind === 'bowl' ? 'pet-baifan-rice pet-baifan-bowl' : 'pet-baifan-rice'}
          style={{ transform: `translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px) translate(-50%, -50%)` }}
        />
      ))}
    </div>
  )
}
