import AppMarkSmall from '@renderer/assets/images/logo-mark-small.png'
import AppLogo from '@renderer/assets/images/logo.png'
import { cn } from '@renderer/utils/style'

export const APP_ICON_AVATAR_SRC = AppLogo

/** Avatars render at 16–32px, where the detailed app mark collapses into mush, so use the simplified one. */
export const APP_ICON_AVATAR_SMALL_SRC = AppMarkSmall

const SMALL_MARK_MAX_SIZE = 48

export type AppIconAvatarProps = {
  size?: number
  className?: string
}

/**
 * The app's own mark used as the avatar of the built-in assistant.
 * Rendered as an image (not an emoji glyph) so the bundled assistant reads as part of 天枢
 * rather than as a user-configured emoji agent.
 */
export function AppIconAvatar({ size = 24, className }: AppIconAvatarProps) {
  return (
    <img
      alt=""
      draggable={false}
      src={size <= SMALL_MARK_MAX_SIZE ? AppMarkSmall : AppLogo}
      className={cn('shrink-0 rounded-full object-cover', className)}
      style={{ width: size, height: size }}
    />
  )
}
