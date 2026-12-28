import { useTranslation } from 'react-i18next'
import { askMeadow, chatEnabledSignal, type AskItem } from '../context/AssistantChatSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { ChatIcon } from './Icons'

interface Props {
  /** What the question is about: shown in the panel, and sent to the agent with the next message. */
  item: AskItem
  /** The question put in the message box. The user can change it before sending. */
  question: string
  /** An icon only, for a table row. The name is still there for screen readers. */
  compact?: boolean
  className?: string
}

/** Ask Meadow about a failed job, a warning, an error or an update. Only there when Meadow is on (#450). */
export default function AskMeadowButton({ item, question, compact = false, className = '' }: Props) {
  const { t } = useTranslation()
  if (!chatEnabledSignal.value) return null
  const label = t('assistant.askAbout', { name: ASSISTANT_NAME, what: item.label })
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-xs ${compact ? 'btn-square' : ''} ${className}`.trim()}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        askMeadow(item, question)
      }}
    >
      <ChatIcon className="size-3.5" />
      {!compact && t('assistant.ask', { name: ASSISTANT_NAME })}
    </button>
  )
}
