import { useMemo } from 'react'

import type { MessageListMeta } from '@renderer/components/chat/messages/types'
import useAvatar from '@renderer/hooks/useAvatar'

/**
 * The user message header shows the avatar only: this fork has no identity editor, so the avatar is
 * not a link and `openUserProfile` is deliberately not provided.
 */
export function useMessageHeaderCapabilities(): Pick<MessageListMeta, 'userProfile'> {
  const avatar = useAvatar()

  return useMemo(
    () => ({
      userProfile: {
        avatar
      }
    }),
    [avatar]
  )
}
