/**
 * Desktop pet motion library.
 *
 * Every animation is a small choreography of Web Animations beats instead of a CSS
 * class, which lets one action stack several poses, cancel cleanly when another action
 * starts, and animate in more than one axis at a time. Each beat targets exactly one
 * layer, so no two animations ever fight over the same transform:
 *
 *   pet-body   — where the whole pet is (hops, lunges, spins)
 *   pet-squash — the pose inside it (lean, crouch, wobble); origin is the feet
 *   pet-shadow — the ground shadow, which shrinks and fades as the pet leaves the floor
 *
 * Actions with weight 0 are silent gestures: the chat model may ask for them with an
 * `[act:id]` marker, but the pet never performs them on its own.
 */

export type PetMotionLayer = 'body' | 'squash' | 'shadow'

export interface PetMotionBeat {
  layer: PetMotionLayer
  frames: Keyframe[]
  duration: number
  easing?: string
  /** Milliseconds to wait after the previous beat started before this one begins. */
  delay?: number
}

export interface PetAction {
  id: string
  /** Emoji the pet holds while performing the action. */
  prop?: string
  /** Suffix of the `pet.act.*` line spoken when the action starts by itself. */
  line?: string
  /** How long the prop and the bubble stay on screen. */
  holdMs: number
  /** Relative chance of being picked for an autonomous action; 0 keeps it silent. */
  weight: number
  beats: PetMotionBeat[]
}

const SOFT = 'cubic-bezier(0.33, 0.85, 0.4, 1)'
const SNAP = 'cubic-bezier(0.3, 1.45, 0.5, 1)'

const body = (frames: Keyframe[], duration: number, easing = SOFT, delay = 0): PetMotionBeat => ({
  layer: 'body',
  frames,
  duration,
  easing,
  delay
})

const squash = (frames: Keyframe[], duration: number, easing = SOFT, delay = 0): PetMotionBeat => ({
  layer: 'squash',
  frames,
  duration,
  easing,
  delay
})

const shadow = (frames: Keyframe[], duration: number, delay = 0): PetMotionBeat => ({
  layer: 'shadow',
  frames,
  duration,
  easing: 'ease-out',
  delay
})

/** A hop: the body goes up, the shadow shrinks, and the feet snap back on landing. */
const hopBeats = (height: number, duration: number): PetMotionBeat[] => [
  body(
    [
      { transform: 'translateY(0)' },
      { transform: `translateY(-${height}px)`, offset: 0.42 },
      { transform: 'translateY(0)' }
    ],
    duration,
    SOFT
  ),
  squash(
    [
      { transform: 'scale(1, 1)' },
      { transform: 'scale(0.95, 1.07)', offset: 0.14 },
      { transform: 'scale(1.06, 0.93)', offset: 0.46 },
      { transform: 'scale(1, 1)' }
    ],
    duration
  ),
  shadow(
    [
      { opacity: 0.32, transform: 'scale(1)' },
      { opacity: 0.14, transform: 'scale(0.74)', offset: 0.42 },
      { opacity: 0.34, transform: 'scale(1.05)', offset: 0.54 },
      { opacity: 0.32, transform: 'scale(1)' }
    ],
    duration
  )
]

/** Three little bobs, used by anything the pet does with its hands. */
const bobBeats = (degrees: number, rounds: number, beatMs: number): PetMotionBeat[] => {
  const frames: Keyframe[] = [{ transform: 'rotate(0deg)' }]
  for (let i = 0; i < rounds; i += 1) {
    frames.push({ transform: `rotate(${i % 2 === 0 ? -degrees : degrees}deg)`, offset: (i + 0.6) / rounds })
  }
  frames.push({ transform: 'rotate(0deg)' })
  return [squash(frames, beatMs)]
}

export const PET_ACTIONS: PetAction[] = [
  // Silent gestures: the chat model picks these with [act:id].
  {
    id: 'hop',
    holdMs: 900,
    weight: 0,
    beats: hopBeats(26, 560)
  },
  {
    id: 'wave',
    holdMs: 1100,
    weight: 0,
    beats: bobBeats(9, 3, 900)
  },
  {
    id: 'tilt',
    holdMs: 1000,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-12deg)', offset: 0.35 },
          { transform: 'rotate(-12deg)', offset: 0.72 },
          { transform: 'rotate(0deg)' }
        ],
        800
      )
    ]
  },
  {
    id: 'peek',
    holdMs: 1200,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'scale(1, 1) translateX(0)' },
          { transform: 'scale(0.88, 0.94) translateX(9px)', offset: 0.4 },
          { transform: 'scale(0.88, 0.94) translateX(9px)', offset: 0.72 },
          { transform: 'scale(1, 1) translateX(0)' }
        ],
        1100
      )
    ]
  },
  {
    id: 'squish',
    holdMs: 800,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(1.11, 0.86)', offset: 0.35 },
          { transform: 'scale(0.96, 1.04)', offset: 0.68 },
          { transform: 'scale(1, 1)' }
        ],
        620,
        SNAP
      )
    ]
  },
  {
    id: 'stretch',
    holdMs: 1400,
    weight: 0,
    beats: [
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-7px)', offset: 0.45 },
          { transform: 'translateY(0)' }
        ],
        1100
      ),
      squash(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.9, 1.16)', offset: 0.42 },
          { transform: 'scale(0.9, 1.16)', offset: 0.68 },
          { transform: 'scale(1, 1)' }
        ],
        1100
      )
    ]
  },
  {
    id: 'sway',
    holdMs: 1300,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-6deg)', offset: 0.3 },
          { transform: 'rotate(6deg)', offset: 0.62 },
          { transform: 'rotate(0deg)' }
        ],
        1200
      )
    ]
  },
  {
    id: 'look',
    holdMs: 1500,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-9deg)', offset: 0.28 },
          { transform: 'rotate(-9deg)', offset: 0.46 },
          { transform: 'rotate(9deg)', offset: 0.7 },
          { transform: 'rotate(0deg)' }
        ],
        1400
      )
    ]
  },

  // Daily life: props, lines and heavier beats.
  {
    id: 'eat',
    prop: '🍚',
    line: 'eat',
    holdMs: 3400,
    weight: 3,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-3deg) scale(0.98, 1.02)', offset: 0.5 },
          { transform: 'rotate(0deg)' }
        ],
        420
      ),
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-3deg) scale(0.98, 1.02)', offset: 0.5 },
          { transform: 'rotate(0deg)' }
        ],
        420,
        SOFT,
        240
      ),
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-3deg) scale(0.98, 1.02)', offset: 0.5 },
          { transform: 'rotate(0deg)' }
        ],
        420,
        SOFT,
        240
      ),
      squash(
        [{ transform: 'scale(1, 1)' }, { transform: 'scale(1.08, 0.92)', offset: 0.4 }, { transform: 'scale(1, 1)' }],
        520,
        SOFT,
        200
      )
    ]
  },
  {
    id: 'read',
    prop: '📖',
    line: 'read',
    holdMs: 4400,
    weight: 3,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-4deg)', offset: 0.25 },
          { transform: 'rotate(3deg)', offset: 0.55 },
          { transform: 'rotate(-2deg)', offset: 0.8 },
          { transform: 'rotate(0deg)' }
        ],
        2600
      ),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-3px)', offset: 0.5 },
          { transform: 'translateY(0)' }
        ],
        2600
      )
    ]
  },
  {
    id: 'diary',
    prop: '✍️',
    line: 'diary',
    holdMs: 4400,
    weight: 2,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-5deg)', offset: 0.2 },
          { transform: 'rotate(-1deg)', offset: 0.4 },
          { transform: 'rotate(-6deg)', offset: 0.6 },
          { transform: 'rotate(-2deg)', offset: 0.8 },
          { transform: 'rotate(0deg)' }
        ],
        3000
      )
    ]
  },
  {
    id: 'coffee',
    prop: '☕',
    line: 'coffee',
    holdMs: 3400,
    weight: 3,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-8deg)', offset: 0.4 },
          { transform: 'rotate(-8deg)', offset: 0.72 },
          { transform: 'rotate(0deg)' }
        ],
        2800
      )
    ]
  },
  {
    id: 'yawn',
    prop: '🥱',
    line: 'yawn',
    holdMs: 3000,
    weight: 3,
    beats: [
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-9px)', offset: 0.45 },
          { transform: 'translateY(0)' }
        ],
        2400
      ),
      squash(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.93, 1.13)', offset: 0.4 },
          { transform: 'scale(0.93, 1.13)', offset: 0.66 },
          { transform: 'scale(1, 1)' }
        ],
        2400
      )
    ]
  },
  {
    id: 'groom',
    prop: '🫧',
    line: 'groom',
    holdMs: 3200,
    weight: 2,
    beats: bobBeats(7, 3, 2400)
  },
  {
    id: 'wipe',
    prop: '🧻',
    line: 'wipe',
    holdMs: 2600,
    weight: 1,
    beats: bobBeats(4, 5, 1800)
  },
  {
    id: 'clock',
    prop: '⏰',
    line: 'clock',
    holdMs: 3000,
    weight: 1,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-11deg)', offset: 0.3 },
          { transform: 'rotate(-11deg)', offset: 0.75 },
          { transform: 'rotate(0deg)' }
        ],
        2400
      )
    ]
  },
  {
    id: 'water',
    prop: '🪴',
    line: 'water',
    holdMs: 3400,
    weight: 1,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(9deg) translateY(4px)', offset: 0.35 },
          { transform: 'rotate(9deg) translateY(4px)', offset: 0.75 },
          { transform: 'rotate(0deg)' }
        ],
        2600
      )
    ]
  },
  {
    id: 'clean',
    prop: '🧽',
    line: 'clean',
    holdMs: 3000,
    weight: 2,
    beats: [
      body(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-9px)', offset: 0.28 },
          { transform: 'translateX(9px)', offset: 0.58 },
          { transform: 'translateX(0)' }
        ],
        2200
      ),
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-5deg)', offset: 0.3 },
          { transform: 'rotate(5deg)', offset: 0.62 },
          { transform: 'rotate(0deg)' }
        ],
        2200
      )
    ]
  },
  {
    id: 'spin',
    prop: '🌀',
    line: 'spin',
    holdMs: 1600,
    weight: 1,
    beats: [
      body(
        [
          { transform: 'rotate(0deg) translateY(0)' },
          { transform: 'rotate(360deg) translateY(-12px)', offset: 0.55 },
          { transform: 'rotate(360deg) translateY(0)' }
        ],
        1100
      ),
      squash(
        [{ transform: 'scale(1, 1)' }, { transform: 'scale(0.9, 1.08)', offset: 0.5 }, { transform: 'scale(1, 1)' }],
        1100
      )
    ]
  },
  {
    id: 'roll',
    prop: '🧶',
    line: 'roll',
    holdMs: 1800,
    weight: 1,
    beats: [
      body(
        [
          { transform: 'translate(0, 0) rotate(0deg)' },
          { transform: 'translate(26px, -6px) rotate(18deg)', offset: 0.5 },
          { transform: 'translate(0, 0) rotate(0deg)' }
        ],
        1400
      )
    ]
  },
  {
    id: 'swing',
    prop: '🌳',
    line: 'swing',
    holdMs: 2000,
    weight: 1,
    beats: [
      body(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-13deg)', offset: 0.2 },
          { transform: 'rotate(12deg)', offset: 0.45 },
          { transform: 'rotate(-9deg)', offset: 0.68 },
          { transform: 'rotate(0deg)' }
        ],
        1800
      )
    ]
  },
  {
    id: 'rope',
    prop: '🪢',
    line: 'rope',
    holdMs: 1600,
    weight: 1,
    beats: [
      ...hopBeats(11, 320),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-11px)', offset: 0.42 },
          { transform: 'translateY(0)' }
        ],
        320,
        SOFT,
        180
      ),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-11px)', offset: 0.42 },
          { transform: 'translateY(0)' }
        ],
        320,
        SOFT,
        180
      )
    ]
  },
  {
    id: 'dance',
    prop: '🎵',
    line: 'dance',
    holdMs: 3000,
    weight: 2,
    beats: [
      ...hopBeats(16, 460),
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-10deg)', offset: 0.3 },
          { transform: 'rotate(10deg)', offset: 0.62 },
          { transform: 'rotate(0deg)' }
        ],
        900,
        SOFT,
        120
      ),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-16px)', offset: 0.42 },
          { transform: 'translateY(0)' }
        ],
        460,
        SOFT,
        260
      )
    ]
  },
  {
    id: 'cheer',
    prop: '🙌',
    line: 'cheer',
    holdMs: 1400,
    weight: 2,
    beats: hopBeats(30, 760)
  },
  {
    // Applause is its own action, not a second name for cheer: clapping is a short
    // rhythmic squash on the spot, so it reads as "well done" instead of a jump.
    id: 'clap',
    prop: '👏',
    line: 'clap',
    holdMs: 2600,
    weight: 3,
    beats: [
      ...hopBeats(5, 240),
      ...hopBeats(5, 240),
      ...hopBeats(5, 240),
      squash(
        [{ transform: 'scale(1, 1)' }, { transform: 'scale(1.07, 0.94)', offset: 0.5 }, { transform: 'scale(1, 1)' }],
        420
      )
    ]
  },
  {
    id: 'shrug',
    prop: '🤷',
    line: 'shrug',
    holdMs: 1800,
    weight: 2,
    beats: [
      squash(
        [
          { transform: 'scale(1, 1) rotate(0deg)' },
          { transform: 'scale(1.02, 0.93) rotate(-5deg)', offset: 0.35 },
          { transform: 'scale(1.02, 0.93) rotate(-5deg)', offset: 0.72 },
          { transform: 'scale(1, 1) rotate(0deg)' }
        ],
        1500
      )
    ]
  },
  {
    id: 'jog',
    prop: '🏃',
    line: 'jog',
    holdMs: 1400,
    weight: 2,
    beats: [
      ...hopBeats(9, 280),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-9px)', offset: 0.42 },
          { transform: 'translateY(0)' }
        ],
        280,
        SOFT,
        140
      ),
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-9px)', offset: 0.42 },
          { transform: 'translateY(0)' }
        ],
        280,
        SOFT,
        140
      )
    ]
  },
  {
    id: 'lookAround',
    prop: '👀',
    line: 'lookAround',
    holdMs: 3000,
    weight: 3,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-11deg)', offset: 0.22 },
          { transform: 'rotate(-11deg)', offset: 0.44 },
          { transform: 'rotate(11deg)', offset: 0.66 },
          { transform: 'rotate(11deg)', offset: 0.84 },
          { transform: 'rotate(0deg)' }
        ],
        2600
      )
    ]
  },
  {
    id: 'stare',
    prop: '✨',
    line: 'stare',
    holdMs: 2600,
    weight: 3,
    beats: [
      squash(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.97, 1.02)', offset: 0.4 },
          { transform: 'scale(0.97, 1.02)', offset: 0.7 },
          { transform: 'scale(1, 1)' }
        ],
        2400
      )
    ]
  },
  {
    id: 'greet',
    prop: '🙋',
    line: 'greet',
    holdMs: 1600,
    weight: 1,
    beats: [
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-10px)', offset: 0.4 },
          { transform: 'translateY(0)' }
        ],
        820
      ),
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-8deg)', offset: 0.3 },
          { transform: 'rotate(6deg)', offset: 0.62 },
          { transform: 'rotate(0deg)' }
        ],
        820
      )
    ]
  },

  // Reactions to something the user did; never picked on their own.
  {
    id: 'surprise',
    holdMs: 800,
    weight: 0,
    beats: [
      body(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-16px)', offset: 0.35 },
          { transform: 'translateY(0)' }
        ],
        620,
        SNAP
      ),
      squash(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.9, 1.1)', offset: 0.3 },
          { transform: 'scale(1.04, 0.96)', offset: 0.62 },
          { transform: 'scale(1, 1)' }
        ],
        620,
        SNAP
      )
    ]
  },
  {
    // 「吃 Token」：把一枚硬币抛起来啃一口，纯粹是个彩蛋，没有余额含义。
    id: 'token',
    prop: '🪙',
    line: 'token',
    holdMs: 1600,
    weight: 2,
    beats: [
      squash(
        [
          { transform: 'translateY(0) scale(1, 1)' },
          { transform: 'translateY(-4%) scale(1.02, 0.98)', offset: 0.35 },
          { transform: 'translateY(0) scale(1, 1)' }
        ],
        320
      ),
      squash(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(6deg)', offset: 0.5 }, { transform: 'rotate(0deg)' }],
        320,
        SOFT,
        60
      )
    ]
  },
  {
    id: 'dizzy',
    holdMs: 2000,
    weight: 0,
    beats: [
      squash(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-13deg)', offset: 0.18 },
          { transform: 'rotate(12deg)', offset: 0.36 },
          { transform: 'rotate(-10deg)', offset: 0.54 },
          { transform: 'rotate(8deg)', offset: 0.72 },
          { transform: 'rotate(0deg)' }
        ],
        1700
      )
    ]
  }
]

const ACTIONS_BY_ID = new Map(PET_ACTIONS.map((action) => [action.id, action]))

export const PET_ACTION_IDS = PET_ACTIONS.map((action) => action.id)

export function getPetAction(id: string): PetAction | undefined {
  return ACTIONS_BY_ID.get(id)
}

/** Actions the autonomous scheduler may pick. */
export const AUTONOMOUS_ACTIONS = PET_ACTIONS.filter((action) => action.weight > 0)

export function pickAutonomousAction(random: () => number = Math.random): PetAction {
  const total = AUTONOMOUS_ACTIONS.reduce((sum, action) => sum + action.weight, 0)
  let roll = random() * total
  for (const action of AUTONOMOUS_ACTIONS) {
    roll -= action.weight
    if (roll <= 0) return action
  }
  return AUTONOMOUS_ACTIONS[AUTONOMOUS_ACTIONS.length - 1]
}

/** Gesture ids the chat model is allowed to request with an [act:id] marker. */
export const GESTURE_ACTION_IDS = ['hop', 'wave', 'tilt', 'peek', 'squish', 'stretch', 'sway', 'look'] as const

/** Actions used as a spontaneous reaction to a click. */
export const CLICK_ACTION_IDS = ['hop', 'peek', 'wave', 'squish', 'greet', 'tilt']

/** Quiet fidgets for an idle pet. */
export const FIDGET_ACTION_IDS = ['lookAround', 'stretch', 'sway', 'look', 'shrug']
