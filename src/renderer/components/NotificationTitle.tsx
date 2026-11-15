import { EmojiIcon } from '@cherrystudio/ui'
import { useQuery } from '@data/hooks/useDataApi'
import { AppIconAvatar } from '@renderer/components/Avatar/AppIconAvatar'
import { getAgentAvatarForDisplay, getAssistantAvatarForDisplay } from '@renderer/utils/agent'
import { isEmoji } from '@renderer/utils/naming'
import type { NotificationRecord } from '@shared/data/types/notification'

import { notificationPreview } from './notificationPresentation'

function NotificationIdentity({ name, avatar }: { name: string; avatar: string }) {
  return (
    <span
      className="flex min-w-0 max-w-[40%] shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"
      title={name}>
      {avatar && isEmoji(avatar) ? (
        <EmojiIcon emoji={avatar} size={14} className="shrink-0" />
      ) : (
        <AppIconAvatar size={14} />
      )}
      <span className="truncate">{name}</span>
    </span>
  )
}

function AgentNotificationLabel({ sessionId }: { sessionId: string }) {
  const { data: session, error: sessionError } = useQuery('/agent-sessions/:sessionId', {
    params: { sessionId },
    swrOptions: { shouldRetryOnError: false }
  })
  const { data: agent, error: agentError } = useQuery('/agents/:agentId', {
    params: { agentId: session?.agentId ?? '' },
    enabled: !!session?.agentId && !sessionError,
    swrOptions: { shouldRetryOnError: false }
  })
  if (sessionError || agentError || !agent?.name) return null

  return <NotificationIdentity name={agent.name} avatar={getAgentAvatarForDisplay(agent.configuration)} />
}

function AssistantNotificationLabel({ topicId }: { topicId: string }) {
  const { data: topic, error: topicError } = useQuery('/topics/:id', {
    params: { id: topicId },
    swrOptions: { shouldRetryOnError: false }
  })
  const { data: assistant, error: assistantError } = useQuery('/assistants/:id', {
    params: { id: topic?.assistantId ?? '' },
    enabled: !!topic?.assistantId && !topicError,
    swrOptions: { shouldRetryOnError: false }
  })
  if (topicError || assistantError || !assistant?.name) return null

  return <NotificationIdentity name={assistant.name} avatar={getAssistantAvatarForDisplay(assistant) ?? ''} />
}

export function NotificationTitle({ record }: { record: NotificationRecord }) {
  const result = record.target?.result
  const target =
    (record.kind === 'task-completion' || record.kind === 'queue-completion' || result) &&
    record.target?.kind === 'conversation'
      ? record.target
      : undefined
  if (!target && !result?.actor) return notificationPreview(record.title, true)

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate">{notificationPreview(record.title, true)}</span>
      {result?.actor ? (
        <NotificationIdentity name={result.actor.name} avatar={result.actor.emoji} />
      ) : target?.conversationType === 'agent' ? (
        <AgentNotificationLabel sessionId={target.conversationId} />
      ) : target ? (
        <AssistantNotificationLabel topicId={target.conversationId} />
      ) : null}
    </span>
  )
}
