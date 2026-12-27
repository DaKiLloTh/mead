import { untracked, useSignalEffect } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import {
  chatAgentSignal,
  chatAgentsSignal,
  chatEnabledSignal,
  chatSettingsErrorSignal,
  loadAgents,
  loadChatSettings,
  saveChatSettings,
} from '../context/AssistantChatSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { ACP_AGENTS_URL, CLAUDE_ACP_URL } from './AssistantPanel'
import ErrorAlert from './ErrorAlert'
import ExternalLink from './ExternalLink'

/** Settings card for the chat with the assistant (docs/assistant.md). Off until the user turns it on. */
export default function ChatSetting() {
  const { t } = useTranslation()
  const id = useId()
  useSignalEffect(() =>
    untracked(() => {
      void loadChatSettings()
      void loadAgents()
    })
  )
  const enabled = chatEnabledSignal.value
  const agents = chatAgentsSignal.value
  const agent = chatAgentSignal.value
  const none = agents !== null && agents.length === 0
  // What is saved may no longer be installed: the picker then shows the first one, which is what the chat uses.
  const selected = agents?.some((a) => a.id === agent) ? agent : (agents?.[0]?.id ?? '')

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.chatTitle', { name: ASSISTANT_NAME })}</h3>
        <p className="text-sm text-base-content/70">{t('settings.chatDescription', { name: ASSISTANT_NAME })}</p>
        <p className="text-sm text-base-content/70" data-testid="chat-privacy">
          {t('settings.chatPrivacy')}
        </p>
        <label className="grid grid-cols-[auto_1fr] items-center gap-x-3 py-1 cursor-pointer w-fit max-w-full">
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm"
            checked={enabled}
            disabled={none && !enabled}
            onChange={(e) => void saveChatSettings(e.currentTarget.checked, selected)}
          />
          <span className="text-sm">{t('settings.chatEnabled', { name: ASSISTANT_NAME })}</span>
        </label>
        {none ? (
          <div
            className="rounded-box border border-base-300 p-3 text-sm space-y-1"
            data-testid="chat-no-agents-setting"
          >
            <p className="font-medium">{t('settings.chatNoAgentTitle')}</p>
            <p className="text-base-content/70">{t('settings.chatNoAgentBody')}</p>
            <p className="flex flex-wrap gap-x-4">
              <ExternalLink className="link" href={CLAUDE_ACP_URL}>
                claude-agent-acp
              </ExternalLink>
              <ExternalLink className="link" href={ACP_AGENTS_URL}>
                {t('settings.chatNoAgentLink')}
              </ExternalLink>
            </p>
          </div>
        ) : (
          agents && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={id} className="text-sm">
                {t('settings.chatAgent')}
              </label>
              <select
                id={id}
                className="select select-sm w-fit"
                value={selected}
                onChange={(e) => void saveChatSettings(enabled, e.currentTarget.value)}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )
        )}
        {chatSettingsErrorSignal.value && (
          <ErrorAlert
            title={t('settings.chatFailed')}
            message={chatSettingsErrorSignal.value}
            className="text-sm"
            bee={false}
          />
        )}
      </div>
    </div>
  )
}
