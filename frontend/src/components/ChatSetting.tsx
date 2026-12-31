import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import {
  chatAgentSignal,
  chatAgentsSignal,
  chatEnabledSignal,
  chatSettingsErrorSignal,
  customAssistantsSignal,
  loadAgents,
  loadChatSettings,
  loadCustomAssistants,
  reloadAssistants,
  removeCustomAssistant,
  saveChatSettings,
} from '../context/AssistantChatSignal'
import { screenSharingSignal, setScreenSharing } from '../context/ScreenContextSignal'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { api, type AssistantInstall, type ChatAgent, type CustomAgent } from '../lib/api'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { ACP_AGENTS_URL, CLAUDE_ACP_URL } from './AssistantPanel'
import CustomAssistantDialog from './CustomAssistantDialog'
import ErrorAlert from './ErrorAlert'
import ExternalLink from './ExternalLink'
import SettingCard, { InfoDisclosure } from './SettingCard'

/** Where the assistant came from, in the picker. */
function useAgentLabel() {
  const { t } = useTranslation()
  return (a: ChatAgent) =>
    a.source === 'zed'
      ? t('settings.chatFromZed', { name: a.name })
      : a.source === 'custom'
        ? t('settings.chatCustomTag', { name: a.name })
        : a.name
}

/** Settings card for the chat with the assistant (docs/assistant.md). Off until the user turns it on. */
export default function ChatSetting() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const agentLabel = useAgentLabel()
  const id = useId()
  /** The form: null is closed, {agent: null} adds one. */
  const form = useSignal<{ agent: CustomAgent | null } | null>(null)
  const installs = useSignal<AssistantInstall[]>([])
  const installing = useSignal('')
  useSignalEffect(() =>
    untracked(() => {
      void loadChatSettings()
      void loadAgents()
      void loadCustomAssistants()
      api
        .assistantInstallOptions()
        .then((o) => (installs.value = o))
        .catch((e) => console.error('Failed to load the assistants mead can install:', e))
    })
  )
  const enabled = chatEnabledSignal.value
  const agents = chatAgentsSignal.value
  const agent = chatAgentSignal.value
  const custom = customAssistantsSignal.value
  const none = agents !== null && agents.length === 0
  // What is saved may no longer be installed: the picker then shows the first one, which is what the chat uses.
  const selected = agents?.some((a) => a.id === agent) ? agent : (agents?.[0]?.id ?? '')

  async function install(o: AssistantInstall) {
    const { ok } = await confirm({
      title: t('settings.chatInstallConfirmTitle', { name: o.name }),
      body: t('settings.chatInstallConfirmBody', { name: o.name, formula: o.formula }),
      confirmLabel: t('settings.chatInstallConfirmLabel'),
    })
    if (!ok) return
    installing.value = o.id
    const job = await runAction(() => api.installAssistant(o.id))
    installing.value = ''
    if (job.status === 'success') await reloadAssistants()
  }

  async function remove(c: CustomAgent) {
    const { ok } = await confirm({
      title: t('settings.chatRemoveTitle', { name: c.name }),
      body: t('settings.chatRemoveBody'),
      confirmLabel: t('settings.chatRemove'),
      danger: true,
    })
    if (ok) await removeCustomAssistant(c.id)
  }

  const addButton = (
    <button type="button" className="btn btn-sm w-fit" onClick={() => (form.value = { agent: null })}>
      {t('settings.chatAdd')}
    </button>
  )

  return (
    <>
      <SettingCard
        guide="settings-chat"
        title={t('settings.chatTitle', { name: ASSISTANT_NAME })}
        help={t('settings.chatHelp')}
        info={
          <>
            <p>{t('settings.chatDescription', { name: ASSISTANT_NAME })}</p>
            <p data-testid="chat-privacy">{t('settings.chatPrivacy')}</p>
          </>
        }
      >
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
        {enabled && (
          <div>
            <label
              data-guide="settings-screen-context"
              className="grid grid-cols-[auto_1fr] items-center gap-x-3 py-1 cursor-pointer w-fit max-w-full"
            >
              <input
                type="checkbox"
                className="toggle toggle-primary toggle-sm"
                checked={screenSharingSignal.value}
                onChange={(e) => setScreenSharing(e.currentTarget.checked)}
              />
              <span className="text-sm">{t('settings.screenContextTitle', { name: ASSISTANT_NAME })}</span>
            </label>
            <p className="text-sm text-base-content/70">{t('settings.screenContextHelp', { name: ASSISTANT_NAME })}</p>
            <InfoDisclosure about={t('settings.screenContextTitle', { name: ASSISTANT_NAME })}>
              <p data-testid="screen-context-body">{t('settings.screenContextBody', { name: ASSISTANT_NAME })}</p>
            </InfoDisclosure>
          </div>
        )}
        {none ? (
          <div
            className="rounded-box border border-base-300 p-3 text-sm space-y-2"
            data-testid="chat-no-agents-setting"
          >
            <p className="font-medium">{t('settings.chatNoAgentTitle')}</p>
            <p className="text-base-content/70">{t('settings.chatNoAgentBody')}</p>
            {installs.value.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={t('settings.chatInstallTitle')}>
                {installs.value.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={installing.value !== ''}
                      onClick={() => void install(o)}
                    >
                      {installing.value === o.id && <span className="loading loading-spinner loading-xs" />}
                      {t('settings.chatInstallButton', { name: o.name })}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-base-content/70">{t('settings.chatClaudeHint')}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {addButton}
              <ExternalLink className="link" href={CLAUDE_ACP_URL}>
                claude-agent-acp
              </ExternalLink>
              <ExternalLink className="link" href={ACP_AGENTS_URL}>
                {t('settings.chatNoAgentLink')}
              </ExternalLink>
            </div>
          </div>
        ) : (
          agents && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={id} className="text-sm">
                {t('settings.chatAgent')}
              </label>
              <select
                id={id}
                className="select select-sm w-fit max-w-full"
                value={selected}
                onChange={(e) => void saveChatSettings(enabled, e.currentTarget.value)}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {agentLabel(a)}
                  </option>
                ))}
              </select>
              {addButton}
            </div>
          )
        )}
        {custom.length > 0 && (
          <div className="space-y-1" data-testid="custom-assistants">
            <h3 className="text-xs font-medium uppercase text-base-content/60">{t('settings.chatYours')}</h3>
            <ul className="divide-y divide-base-300 rounded-box border border-base-300">
              {custom.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2 text-sm">
                  <span className="font-medium">{c.name}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-base-content/60" title={c.command}>
                    {c.command}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    aria-label={`${t('settings.chatEdit')}: ${c.name}`}
                    onClick={() => (form.value = { agent: c })}
                  >
                    {t('settings.chatEdit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-error"
                    aria-label={`${t('settings.chatRemove')}: ${c.name}`}
                    onClick={() => void remove(c)}
                  >
                    {t('settings.chatRemove')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {chatSettingsErrorSignal.value && (
          <ErrorAlert
            title={t('settings.chatFailed')}
            message={chatSettingsErrorSignal.value}
            className="text-sm"
            bee={false}
          />
        )}
      </SettingCard>
      {form.value && (
        <CustomAssistantDialog
          key={form.value.agent?.id ?? 'new'}
          agent={form.value.agent}
          onClose={() => (form.value = null)}
          onSaved={(savedId, name) => {
            notify('success', t('settings.chatSaved', { name }))
            void reloadAssistants()
          }}
        />
      )}
    </>
  )
}
