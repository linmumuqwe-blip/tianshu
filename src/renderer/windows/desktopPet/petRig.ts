/**
 * Paper-doll rig for the desktop pet.
 *
 * A pet ships as one flat PNG, so limbs cannot move on their own. The rig slices the
 * sprite into a body with holes plus a few masked duplicates that sit exactly over the
 * holes at rest: rotating a duplicate therefore swings that limb while the body behind it
 * stays still, and the hole is invisible until the limb leaves it. Eyes are handled the
 * other way round: the sprite keeps them, and a skin coloured lid scales over them, which
 * is what a blink looks like at this size.
 *
 * Coordinates are sprite pixels (the manifest art is 600x700). `pivot` is the joint the
 * limb rotates around, so it usually sits inside the body rather than at the ellipse centre.
 */

export type PetRigMotion = 'blink' | 'flutter' | 'sway'

export interface PetRigPart {
  id: string
  kind: 'eye' | 'limb'
  cx: number
  cy: number
  rx: number
  ry: number
  pivotX: number
  pivotY: number
  motion: PetRigMotion
  /** Peak rotation in degrees; ignored for eyes. */
  amplitude: number
}

export interface PetRig {
  width: number
  height: number
  parts: PetRigPart[]
}

const WHALE_RIG: PetRig = {
  width: 600,
  height: 700,
  parts: [
    // Eyes detected in the sprite as the only mirrored pair of small high contrast blobs
    // inside the face area (they sit just above the mouth, around y = 210).
    {
      id: 'eyeL',
      kind: 'eye',
      cx: 270,
      cy: 210,
      rx: 12,
      ry: 10,
      pivotX: 270,
      pivotY: 210,
      motion: 'blink',
      amplitude: 0
    },
    {
      id: 'eyeR',
      kind: 'eye',
      cx: 304,
      cy: 218,
      rx: 12,
      ry: 10,
      pivotX: 304,
      pivotY: 218,
      motion: 'blink',
      amplitude: 0
    },
    // Hood fins on both sides of the head; they twitch instead of rotating far.
    {
      id: 'earL',
      kind: 'limb',
      cx: 140,
      cy: 250,
      rx: 30,
      ry: 34,
      pivotX: 176,
      pivotY: 306,
      motion: 'flutter',
      amplitude: 6
    },
    {
      id: 'earR',
      kind: 'limb',
      cx: 419,
      cy: 226,
      rx: 26,
      ry: 44,
      pivotX: 392,
      pivotY: 300,
      motion: 'flutter',
      amplitude: 6
    },
    // Hands / side fins, pivoting at the shoulder so the swing keeps them attached.
    {
      id: 'handL',
      kind: 'limb',
      cx: 184,
      cy: 474,
      rx: 50,
      ry: 52,
      pivotX: 224,
      pivotY: 428,
      motion: 'flutter',
      amplitude: 9
    },
    {
      id: 'handR',
      kind: 'limb',
      cx: 349,
      cy: 498,
      rx: 48,
      ry: 50,
      pivotX: 312,
      pivotY: 452,
      motion: 'flutter',
      amplitude: 9
    },
    // Tail: a slow side to side sway reads as breathing rather than as a second animal.
    {
      id: 'tail',
      kind: 'limb',
      cx: 298,
      cy: 608,
      rx: 86,
      ry: 64,
      pivotX: 296,
      pivotY: 524,
      motion: 'sway',
      amplitude: 4
    }
  ]
}

export const PET_RIGS: Record<string, PetRig> = {
  whale: WHALE_RIG
}

export function getPetRig(petId: string): PetRig | null {
  return PET_RIGS[petId] ?? null
}

/** Limb ids grouped by motion, so an action can pick the limbs it needs. */
export function rigLimbIds(rig: PetRig, motion: PetRigMotion): string[] {
  return rig.parts.filter((part) => part.kind === 'limb' && part.motion === motion).map((part) => part.id)
}

/** Fraction of the sprite box, used for CSS percentages. */
export function rigFraction(rig: PetRig, part: PetRigPart) {
  return {
    left: (part.cx / rig.width) * 100,
    top: (part.cy / rig.height) * 100,
    width: ((part.rx * 2) / rig.width) * 100,
    height: ((part.ry * 2) / rig.height) * 100,
    pivotX: (part.pivotX / rig.width) * 100,
    pivotY: (part.pivotY / rig.height) * 100
  }
}
