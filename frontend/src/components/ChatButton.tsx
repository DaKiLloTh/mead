import { useTranslation } from 'react-i18next'
import { chatEnabledSignal, panelOpenSignal, togglePanel } from '../context/AssistantChatSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { ChatIcon } from './Icons'

/** The toolbar's button for the chat panel. Only there once the chat is turned on in Settings. */
export default function ChatButton() {
  const { t } = useTranslation()
  if (!chatEnabledSignal.value) return null
  const label = t('assistant.toolbarLabel', { name: ASSISTANT_NAME })
  return (
    <button
      data-guide="toolbar-assistant"
      type="button"
      className={`btn btn-sm btn-square no-drag ${panelOpenSignal.value ? 'btn-primary' : 'btn-outline'}`}
      aria-label={label}
      title={label}
      aria-expanded={panelOpenSignal.value}
      aria-controls="assistant-panel"
      onClick={togglePanel}
    >
      <ChatIcon className="size-4" />
    </button>
  )
}
