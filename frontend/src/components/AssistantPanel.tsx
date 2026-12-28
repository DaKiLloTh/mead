import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import type { TargetedKeyboardEvent } from 'preact'
import { useTranslation } from 'react-i18next'
import {
  agentNameSignal,
  cancelTurn,
  chatAgentSignal,
  attachedSignal,
  chatAgentsSignal,
  chatDraftSignal,
  chatEnabledSignal,
  chatErrorSignal,
  chatSignal,
  closePanel,
  loadAgents,
  sendMessage,
  startChat,
} from '../context/AssistantChatSignal'
import { houseRulesInUseSignal, loadHouseRules, showHouseRules } from '../context/HouseRulesSignal'
import {
  captureScreen,
  chipText,
  screenFiltersSignal,
  screenPackageSignal,
  screenSharingSignal,
  screenViewSignal,
  setScreenSharing,
} from '../context/ScreenContextSignal'
import { lastIsBad, type ChatItem, type ChatTool, type PlanEntry } from '../lib/assistantChat'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { chooseProjectFolder, projectSetupSignal } from '../context/ProjectSetupSignal'
import ChatMarkdown from './ChatMarkdown'
import ErrorAlert from './ErrorAlert'
import ExternalLink from './ExternalLink'
import { BrewfileIcon, CheckIcon, ChatIcon, ClockIcon, SquareIcon, XIcon } from './Icons'
import PixelBee from './PixelBee'
import ProjectSetupCard from './ProjectSetupCard'

export const ACP_AGENTS_URL = 'https://agentclientprotocol.com/overview/agents'
export const CLAUDE_ACP_URL = 'https://github.com/zed-industries/claude-agent-acp'

const STARTERS = ['pdf', 'vulnerable'] as const

function Spinner() {
  return <span className="loading loading-spinner loading-xs text-primary" aria-hidden="true" />
}

/** Colour is never the only signal: each status has its own shape and a text label. */
function ToolStatusIcon({ status }: { status: ChatTool['status'] }) {
  const { t } = useTranslation()
  const label = t(`assistant.toolStatus.${status}`)
  const icon =
    status === 'completed' ? (
      <CheckIcon className="size-3.5 text-success" />
    ) : status === 'failed' ? (
      <XIcon className="size-3.5 text-error" />
    ) : status === 'in_progress' ? (
      <Spinner />
    ) : (
      <ClockIcon className="size-3.5 opacity-60" />
    )
  return (
    <span className="inline-flex shrink-0" role="img" aria-label={label}>
      {icon}
    </span>
  )
}

function ToolRow({ tool }: { tool: ChatTool }) {
  return (
    <div
      className="flex items-center gap-2 text-xs text-base-content/70 rounded-field bg-base-300/40 px-2 py-1"
      data-testid="chat-tool"
    >
      <ToolStatusIcon status={tool.status} />
      <span className="min-w-0 truncate" title={tool.title}>
        {tool.title}
      </span>
    </div>
  )
}

function PlanList({ entries }: { entries: PlanEntry[] }) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('assistant.plan')} className="rounded-box border border-base-300 px-3 py-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-1">{t('assistant.plan')}</h3>
      <ul className="space-y-1">
        {entries.map((e, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            <span className="mt-0.5 inline-flex shrink-0" role="img" aria-label={t(`assistant.planStatus.${e.status}`)}>
              {e.status === 'completed' ? (
                <CheckIcon className="size-4 text-success" />
              ) : e.status === 'in_progress' ? (
                <Spinner />
              ) : (
                <span className="size-4 rounded-full border-2 border-base-content/40" />
              )}
            </span>
            <span className={e.status === 'completed' ? 'text-base-content/60 line-through' : ''}>{e.content}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Notice({ item }: { item: Extract<ChatItem, { kind: 'notice' }> }) {
  const { t } = useTranslation()
  const refused = item.decision === 'refused'
  return (
    <p
      className={`text-xs text-base-content/70 border-l-2 pl-2 ${refused ? 'border-warning' : 'border-base-300'}`}
      data-testid="chat-notice"
    >
      <span className="font-semibold">{refused ? t('assistant.refused') : t('assistant.allowedOnce')}</span> {item.text}
      {refused ? ` ${t('assistant.refusedNote')}` : ` ${t('assistant.allowedNote')}`}
    </p>
  )
}

function Item({ item, onRetry }: { item: ChatItem; onRetry?: () => void }) {
  const { t } = useTranslation()
  switch (item.kind) {
    case 'user':
      return (
        <div className="ml-auto max-w-[90%] rounded-box bg-primary text-primary-content px-3 py-2 text-sm whitespace-pre-wrap break-words select-text">
          {item.text}
        </div>
      )
    case 'reply':
      return <ChatMarkdown text={item.text} />
    case 'thought':
      return (
        <details className="text-xs text-base-content/70">
          <summary className="cursor-pointer w-fit">{t('assistant.thinking')}</summary>
          <p className="mt-1 pl-3 border-l-2 border-base-300 whitespace-pre-wrap select-text">{item.text}</p>
        </details>
      )
    case 'tool':
      return <ToolRow tool={item.tool} />
    case 'plan':
      return <PlanList entries={item.entries} />
    case 'notice':
      return <Notice item={item} />
    case 'end':
      return (
        <p className="text-xs text-base-content/60">{t(`assistant.end.${item.reason}`, { name: ASSISTANT_NAME })}</p>
      )
    case 'error':
      return (
        <ErrorAlert
          title={t('assistant.errorTitle', { name: ASSISTANT_NAME })}
          message={item.text}
          onRetry={onRetry}
          bee={false}
          className="text-sm"
        />
      )
  }
}

/** Text for the screen reader's live region: the reply in batches and anything the assistant refused. */
function announcement(items: ChatItem[]): string {
  const last = items[items.length - 1]
  if (!last) return ''
  if (last.kind === 'reply' || last.kind === 'notice') return last.text
  return ''
}

/** Says the user's house rules are in use, so they are never hidden, with a way to edit them. */
function HouseRulesNote() {
  const { t } = useTranslation()
  const n = houseRulesInUseSignal.value
  if (n === 0) return null
  return (
    <p className="flex items-center gap-2 text-xs text-base-content/70" data-testid="chat-house-rules">
      <span className="min-w-0 flex-1">{t('assistant.houseRulesUsing', { count: n })}</span>
      <button type="button" className="link shrink-0" onClick={showHouseRules}>
        {t('assistant.houseRulesEdit')}
      </button>
    </p>
  )
}

/** What Meadow can see, in plain words, with the switch that turns it off. Also the item asked about. */
function ContextChip() {
  const { t } = useTranslation()
  const sharing = screenSharingSignal.value
  const attached = attachedSignal.value
  void [screenViewSignal.value, screenPackageSignal.value, screenFiltersSignal.value]
  // The view, package and filters are signals, so the words follow them. The dialog and errors are read from
  // the page when the chip is drawn, which happens whenever the conversation or any of those changes.
  const words = sharing ? chipText(captureScreen(), t) : ''
  return (
    <div className="space-y-1" data-guide="assistant-context" data-testid="chat-context">
      {attached && (
        <p
          className="flex items-center gap-2 rounded-field border border-primary/50 bg-surface-hi px-2 py-1 text-xs"
          data-testid="chat-attached"
        >
          <span className="min-w-0 flex-1">{t('assistant.attached', { what: attached.label })}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => (attachedSignal.value = null)}>
            {t('assistant.attachedRemove')}
          </button>
        </p>
      )}
      <label className="flex items-center gap-2 text-xs text-base-content/70 cursor-pointer">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-xs"
          checked={sharing}
          aria-label={t('assistant.contextSwitch', { name: ASSISTANT_NAME })}
          onChange={(e) => setScreenSharing(e.currentTarget.checked)}
        />
        <span className="min-w-0 flex-1" data-testid="chat-context-text">
          {sharing
            ? t('assistant.contextOn', { name: ASSISTANT_NAME, what: words })
            : t('assistant.contextOff', { name: ASSISTANT_NAME })}
        </span>
      </label>
    </div>
  )
}

/**
 * The chat with the assistant, as a panel beside the page. It follows chatSignal (context/AssistantChatSignal.ts).
 * Escape closes it, and focus goes back to whatever opened it.
 */
export default function AssistantPanel() {
  const { t } = useTranslation()
  const chat = chatSignal.value
  const draft = chatDraftSignal
  const live = useSignal('')
  const panelEl = useSignalRef<HTMLElement | null>(null)
  const inputEl = useSignalRef<HTMLTextAreaElement | null>(null)
  const scrollEl = useSignalRef<HTMLDivElement | null>(null)
  const batch = useSignal<ReturnType<typeof setTimeout> | null>(null)
  const announced = useSignal(false)

  const items = chat.items
  const enabled = chatEnabledSignal.value
  const agents = chatAgentsSignal.value
  const noAgents = enabled && agents !== null && agents.length === 0 && chat.state === 'off'
  const agentLabel =
    agentNameSignal.value || agents?.find((a) => a.id === chatAgentSignal.value)?.name || agents?.[0]?.name || ''
  const ready = chat.state === 'ready'
  const busy = chat.state === 'busy'
  const pose = useComputed(() =>
    lastIsBad(chatSignal.value.items) || chatErrorSignal.value
      ? 'grumpy'
      : chatSignal.value.state === 'busy' || chatSignal.value.state === 'starting'
        ? 'busy'
        : 'idle'
  )
  const empty = items.length === 0

  // Focus goes into the panel when it opens and back where it was when it closes.
  useSignalEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    untracked(() => {
      // The input takes focus when there is one to type in, else the panel does.
      const input = inputEl.peek()
      ;(input && !input.disabled ? input : panelEl.peek())?.focus()
      void loadAgents()
      void loadHouseRules()
    })
    return () => {
      if (opener?.isConnected && opener !== document.body) opener.focus()
    }
  })

  useSignalEffect(() => () => clearTimeout(batch.peek() ?? undefined))

  // Keep the newest text in view while the reply streams.
  useSignalEffect(() => {
    void chatSignal.value.items
    untracked(() => {
      const el = scrollEl.peek()
      if (el) el.scrollTop = el.scrollHeight
    })
  })

  // The live region speaks a streaming reply in batches (at most every two seconds), so it is not read word
  // by word, and the whole of what is left when the turn ends. A conversation restored from earlier is not read out.
  useSignalEffect(() => {
    const text = announcement(chatSignal.value.items)
    const state = chatSignal.value.state
    untracked(() => {
      if (state === 'busy') announced.value = true
      if (!announced.peek()) return
      if (state !== 'busy') {
        clearTimeout(batch.peek() ?? undefined)
        batch.value = null
        live.value = text
        announced.value = false
      } else if (batch.peek() === null) {
        batch.value = setTimeout(() => {
          batch.value = null
          live.value = announcement(chatSignal.peek().items)
        }, 2000)
      }
    })
  })

  function onKeyDown(e: TargetedKeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closePanel()
    }
  }

  async function send(text: string) {
    const t = text.trim()
    if (!t || !ready) return
    if (await sendMessage(t)) draft.value = ''
  }

  function onInputKeyDown(e: TargetedKeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      void send(e.currentTarget.value)
    }
  }

  const provider = agentLabel || t('assistant.providerFallback')
  let body
  if (!enabled) {
    body = (
      <div className="px-4 py-8 text-center text-sm text-base-content/70" data-testid="chat-off">
        <p className="font-medium text-base-content">{t('assistant.offTitle', { name: ASSISTANT_NAME })}</p>
        <p className="mt-1">{t('assistant.offBody')}</p>
      </div>
    )
  } else if (noAgents) {
    body = (
      <div className="px-4 py-8 text-center text-sm text-base-content/70" data-testid="chat-no-agents">
        <p className="font-medium text-base-content">{t('assistant.noAgentTitle')}</p>
        <p className="mt-1">{t('assistant.noAgentBody')}</p>
        <p className="mt-2 flex flex-col gap-1">
          <ExternalLink className="link" href={CLAUDE_ACP_URL}>
            claude-agent-acp
          </ExternalLink>
          <ExternalLink className="link" href={ACP_AGENTS_URL}>
            {t('assistant.noAgentLink')}
          </ExternalLink>
        </p>
      </div>
    )
  } else if (chat.state === 'starting') {
    body = (
      <div className="px-4 py-8 text-center text-sm text-base-content/70" role="status" data-testid="chat-starting">
        <span className="loading loading-dots loading-sm text-primary" aria-hidden="true" />
        <p className="mt-1">{t('assistant.starting', { agent: agentLabel || ASSISTANT_NAME })}</p>
      </div>
    )
  } else if (empty && !chatErrorSignal.value) {
    body = (
      <div className="px-4 py-6 text-center" data-testid="chat-empty">
        <div className="relative mx-auto mb-3 grid place-items-center">
          <PixelBee pose="idle" scale={5} />
        </div>
        <p className="font-medium">{t('assistant.emptyTitle', { name: ASSISTANT_NAME })}</p>
        <p className="mt-1 text-sm text-base-content/70">{t('assistant.emptyBody', { name: ASSISTANT_NAME })}</p>
        <div className="mt-4 flex flex-col gap-2 items-stretch">
          {STARTERS.map((k) => (
            <button
              type="button"
              key={k}
              className="btn btn-sm btn-outline justify-start h-auto min-h-8 py-1.5 text-left font-normal"
              disabled={!ready}
              onClick={() => void send(t(`assistant.starters.${k}`))}
            >
              {t(`assistant.starters.${k}`)}
            </button>
          ))}
        </div>
      </div>
    )
  } else {
    body = (
      <div className="px-4 py-3 space-y-3">
        {items.map((item, i) => (
          <Item
            key={item.id}
            item={item}
            onRetry={i === items.length - 1 && chat.state === 'off' ? () => void startChat() : undefined}
          />
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-base-content/70" role="status" data-testid="chat-busy">
            <span className="loading loading-dots loading-xs text-primary" aria-hidden="true" />
            {t('assistant.working')}
          </div>
        )}
      </div>
    )
  }

  const startError = chatErrorSignal.value

  return (
    <aside
      ref={panelEl}
      tabIndex={-1}
      // A folder dropped here sets up a project (Go sends project:dropped).
      data-file-drop-target
      aria-label={t('assistant.panelLabel', { name: ASSISTANT_NAME })}
      onKeyDown={onKeyDown}
      className="assistant-panel flex flex-col w-full min-w-0 min-h-0 bg-base-200 border-l border-base-300 shadow-card focus-visible:outline-hidden"
    >
      <header className="flex items-center gap-2 px-4 h-12 shrink-0 border-b border-base-300 bg-floor">
        {!empty && enabled && <PixelBee pose={pose.value} scale={2} />}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-tight">{ASSISTANT_NAME}</h2>
          {agentLabel && enabled && <p className="text-xs text-base-content/60 truncate">{agentLabel}</p>}
        </div>
        <button
          type="button"
          data-guide="assistant-close"
          className="btn btn-ghost btn-sm btn-square"
          aria-label={t('assistant.close', { name: ASSISTANT_NAME })}
          onClick={closePanel}
        >
          <XIcon className="size-4" />
        </button>
      </header>

      <div
        ref={scrollEl}
        className="flex-1 min-h-0 overflow-y-auto"
        // A scrollable region has to be reachable from the keyboard.
        tabIndex={0}
        role="region"
        aria-label={t('assistant.conversation')}
      >
        {projectSetupSignal.value && (
          <div className="px-4 pt-3">
            <ProjectSetupCard />
          </div>
        )}
        {body}
        {startError && enabled && items[items.length - 1]?.kind !== 'error' && (
          <div className="px-4 pb-3">
            <ErrorAlert
              title={t('assistant.startFailed', { name: ASSISTANT_NAME })}
              message={startError}
              onRetry={() => void startChat()}
              bee={false}
              className="text-sm"
            />
          </div>
        )}
      </div>

      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="chat-live">
        {live.value}
      </div>

      <form
        className="shrink-0 border-t border-base-300 p-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send(draft.value)
        }}
      >
        {enabled && !noAgents && <HouseRulesNote />}
        {enabled && !noAgents && <ContextChip />}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputEl}
            data-guide="assistant-input"
            rows={2}
            className="textarea textarea-sm flex-1 resize-none"
            aria-label={t('assistant.inputLabel', { name: ASSISTANT_NAME })}
            placeholder={t('assistant.placeholder', { name: ASSISTANT_NAME })}
            value={draft.value}
            disabled={!enabled || noAgents}
            onInput={(e) => (draft.value = e.currentTarget.value)}
            onKeyDown={onInputKeyDown}
          />
          {busy ? (
            <button type="button" className="btn btn-sm btn-outline" onClick={cancelTurn}>
              <SquareIcon className="size-4" /> {t('assistant.stop')}
            </button>
          ) : (
            <button
              data-guide="assistant-send"
              type="submit"
              className="btn btn-sm btn-primary"
              disabled={!ready || draft.value.trim() === ''}
            >
              <ChatIcon className="size-4" /> {t('assistant.send')}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-guide="assistant-project"
            className="btn btn-ghost btn-xs shrink-0"
            onClick={() => void chooseProjectFolder()}
          >
            <BrewfileIcon className="size-3.5" /> {t('projectSetup.panelButton')}
          </button>
          <p className="min-w-0 text-xs text-base-content/60">{t('assistant.privacy', { provider })}</p>
        </div>
      </form>
    </aside>
  )
}
