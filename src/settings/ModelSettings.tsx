import { AnimatePresence } from 'motion/react'
import { type ReactNode, useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import {
  type AccountUse,
  type AccountView,
  canSearch,
  MODEL_PROTOCOLS,
  type ModelServicesView,
  type SearchProvider,
} from '../../shared/modelServices'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { ModelCredentialNotice } from '../ModelCredentialNotice'
import { type MenuEntry, MenuIcon } from '../ui/ContextMenu'
import { Icon } from '../ui/Icon'
import { useFlash } from '../ui/useFlash'
import { type ModelRequest, readModelLists } from '../useModelLists'
import { AccountDialog, type AccountDrafts, type AccountStep } from './AccountDialog'
import { ModelMark, ServiceLogo } from './ModelLogo'
import { MainModelPicker } from './MainModelPicker'
import { PickerButton } from './PickerButton'
import { SettingsPage, SettingsRow, SettingsSection } from './SettingsSection'
import { TavilyDialog, type TavilyDraft } from './TavilyDialog'
import { usesOf } from './usesOf'
import { strings } from '../../shared/strings'

interface Props {
  bridge: Pick<
    AppBridge,
    | 'listModels'
    | 'setChatModel'
    | 'setSearchProvider'
    | 'saveTavily'
    | 'removeTavily'
    | 'saveAccount'
    | 'previewAccount'
    | 'testAccount'
    | 'removeAccount'
  >
  services: ModelServicesView
  onServicesChange: (services: ModelServicesView) => void
}

const CONNECT_DEEPSEEK: AccountStep = { kind: 'form', service: 'deepseek', account: null, isFromList: false }

/** The 模型服务 page: the main model and what web search uses, then the accounts they can use. Every change applies at once. */
export function ModelSettings(props: Props) {
  const { credentialIssue, chat } = props.services
  const [isReconfiguring, setIsReconfiguring] = useState(false)
  if (!credentialIssue || (credentialIssue === 'damaged' && isReconfiguring)) return <ModelConfiguration {...props} />
  return (
    <SettingsPage title={strings().models.page.title}>
      <div className="mt-7">
        <ModelCredentialNotice
          issue={credentialIssue}
          hasFallback={!!chat}
          onReconfigure={() => setIsReconfiguring(true)}
        />
      </div>
    </SettingsPage>
  )
}

function ModelConfiguration({ bridge, services, onServicesChange }: Props) {
  const words = strings().models.page
  const [editing, setEditing] = useState<{ start: AccountStep; use: AccountUse | null } | null>(
    services.accounts.length === 0 && !services.tavily
      ? { start: services.credentialIssue ? { kind: 'list' } : CONNECT_DEEPSEEK, use: 'chat' }
      : null,
  )
  const [isManagingTavily, setIsManagingTavily] = useState(false)
  const [picker, setPicker] = useState<ModelRequest | 'after-save'>()
  const openPicker = () => setPicker({ key: performance.now(), result: readModelLists(bridge, services) })
  const [accountDrafts, setAccountDrafts] = useState<AccountDrafts>({})
  const [tavilyDraft, setTavilyDraft] = useState<TavilyDraft>()
  const [said, say] = useFlash<{ use: AccountUse; text: string }>()
  const [failure, setFailure] = useState<{ use: AccountUse; message: string } | null>(null)

  const change = async (use: AccountUse, request: () => Promise<ModelServicesView>, text: string) => {
    setFailure(null)
    try {
      onServicesChange(await request())
      say({ use, text })
    } catch (error) {
      setFailure({ use, message: ipcErrorMessage(error) })
    }
  }
  const hintOf = (use: AccountUse, usual: ReactNode) => {
    if (failure?.use === use) return <span className="text-danger">{failure.message}</span>
    if (said?.use === use) return <span className="text-ink">{said.text}</span>
    return usual
  }
  const deepseek = services.accounts.find((account) => account.service === 'deepseek')
  const { searchProvider, tavily } = services

  const pickSearch = (provider: SearchProvider | null) =>
    change('search', () => bridge.setSearchProvider(provider), provider ? words.saved : words.turnedOff)
  const isDeepSeekUnavailable = deepseek !== undefined && !canSearch(deepseek)
  const searchChoices = {
    deepseek: { label: words.deepSeekSearch, icon: <ModelMark model="deepseek" size={18} /> },
    tavily: { label: strings().models.tavily.name, icon: 'search' },
    off: { label: words.off, icon: 'ban' },
  } as const
  const activeSearch =
    searchProvider === 'deepseek' && !deepseek ? searchChoices.off : searchChoices[searchProvider ?? 'off']
  const searchItems: MenuEntry[] = [
    {
      label: isDeepSeekUnavailable ? words.searchNeedsOfficial : searchChoices.deepseek.label,
      icon: searchChoices.deepseek.icon,
      checked: searchProvider === 'deepseek',
      disabled: isDeepSeekUnavailable,
      detail: deepseek ? undefined : words.connectSearch,
      onSelect: () => (deepseek ? pickSearch('deepseek') : setEditing({ start: CONNECT_DEEPSEEK, use: 'search' })),
    },
    {
      ...searchChoices.tavily,
      checked: searchProvider === 'tavily',
      detail: tavily ? undefined : words.connectSearch,
      onSelect: () => (tavily ? pickSearch('tavily') : setIsManagingTavily(true)),
    },
    {
      label: words.turnOffSearch,
      icon: searchChoices.off.icon,
      checked: searchProvider === null,
      onSelect: () => pickSearch(null),
    },
  ]
  if (tavily)
    searchItems.push('separator', {
      label: words.manageTavily,
      icon: 'gear',
      onSelect: () => setIsManagingTavily(true),
    })

  return (
    <SettingsPage
      title={words.title}
      intro={services.credentialIssue ? strings().models.credentials.damagedHint : words.intro}
    >
      <SettingsSection title={words.inUse}>
        <SettingsRow label={words.mainModel} hint={hintOf('chat', chatHintOf(services))}>
          <MainModelPicker
            request={picker === 'after-save' ? undefined : picker}
            onOpen={openPicker}
            onClose={() => setPicker(undefined)}
            services={services}
            onPick={(choice) => change('chat', () => bridge.setChatModel(choice), words.saved)}
            onAdd={() => setEditing({ start: { kind: 'list' }, use: 'chat' })}
          />
        </SettingsRow>
        <SettingsRow label={words.search} hint={hintOf('search', words.searchHint)}>
          <PickerButton menuLabel={words.search} items={searchItems}>
            <MenuIcon icon={activeSearch.icon} />
            <span className="truncate">{activeSearch.label}</span>
          </PickerButton>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={words.accounts}>
        {services.accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            usedFor={usesOf(services, account)}
            onOpen={() =>
              setEditing({
                start: { kind: 'form', service: account.service, account, isFromList: false },
                use: null,
              })
            }
          />
        ))}
        <div className="p-1.5">
          <button
            type="button"
            onClick={() => setEditing({ start: { kind: 'list' }, use: null })}
            className="flex w-full items-center gap-3 rounded-md px-3.5 py-1.5 text-left text-md"
          >
            <span className="grid size-8 place-items-center rounded-full bg-bubble text-soft">
              <Icon name="plus" size={16} />
            </span>
            <span className="flex-1">{words.addAccount}</span>
            <span className="text-muted">
              <Icon name="chevron" size={16} />
            </span>
          </button>
        </div>
      </SettingsSection>

      <AnimatePresence
        onExitComplete={() => {
          if (picker === 'after-save') openPicker()
        }}
      >
        {editing && (
          <AccountDialog
            start={editing.start}
            use={editing.use}
            drafts={accountDrafts}
            onDraftsChange={setAccountDrafts}
            services={services}
            bridge={bridge}
            onDone={(next) => {
              onServicesChange(next)
              setEditing(null)
              setFailure(null)
              if (
                services.chat &&
                !next.chat &&
                next.accounts.some((account) => account.id === services.chat?.accountId)
              )
                setPicker('after-save')
              if (editing.use) say({ use: editing.use, text: connectedText(editing.use, services, next) })
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isManagingTavily && (
          <TavilyDialog
            bridge={bridge}
            tavily={tavily}
            draft={tavilyDraft}
            onDraftChange={setTavilyDraft}
            isActive={searchProvider === 'tavily'}
            onDone={(next) => {
              onServicesChange(next)
              setIsManagingTavily(false)
              setFailure(null)
              say({ use: 'search', text: !next.tavily ? words.disconnected : tavily ? words.saved : words.turnedOn })
            }}
            onClose={() => setIsManagingTavily(false)}
          />
        )}
      </AnimatePresence>
    </SettingsPage>
  )
}

function chatHintOf({ chat }: ModelServicesView): ReactNode {
  if (!chat) return <span className="text-danger">{strings().models.page.noModel}</span>
  return strings().models.page.mainModelHint
}

function AccountRow({ account, usedFor, onOpen }: { account: AccountView; usedFor: string[]; onOpen: () => void }) {
  return (
    <div className="p-1.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-md px-3.5 py-1.5 text-left"
      >
        <ServiceLogo service={account.service} name={account.name} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-md">{account.name}</span>
          <span className="block text-xs text-muted">
            {account.service === 'custom' && `${MODEL_PROTOCOLS[account.protocol ?? 'chat'].name} · `}
            {strings().models.page.usedFor(usedFor)}
          </span>
        </span>
        <span className="font-mono text-xs text-muted">{account.keyHint}</span>
        <span className="text-muted">
          <Icon name="chevron" size={16} />
        </span>
      </button>
    </div>
  )
}

/** What the row an account was connected from says afterwards: what it now uses, or what is left to do. */
function connectedText(use: AccountUse, before: ModelServicesView, after: ModelServicesView): string {
  const words = strings().models.page
  if (use === 'search') return after.searchProvider === 'deepseek' ? words.turnedOn : words.connected
  const isSwitched = after.chat?.accountId !== before.chat?.accountId || after.chat?.model !== before.chat?.model
  if (after.chat && isSwitched) return words.switchedTo(after.chat.model)
  return words.pickModel
}
