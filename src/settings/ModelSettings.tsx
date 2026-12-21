import { AnimatePresence } from 'motion/react'
import { type ReactNode, useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import {
  type AccountUse,
  type AccountView,
  canSearch,
  type ModelChoice,
  type ModelServicesView,
  type SearchProvider,
} from '../../shared/modelServices'
import { ipcErrorMessage, settle } from '../ipcErrorMessage'
import type { MenuEntry } from '../ui/ContextMenu'
import { Icon } from '../ui/Icon'
import { useFlash } from '../ui/useFlash'
import { AccountDialog, type AccountDrafts, type AccountStep } from './AccountDialog'
import { ServiceLogo } from './ModelLogo'
import { type ModelList, modelMenu } from './modelMenu'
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
    | 'removeAccount'
  >
  services: ModelServicesView
  onServicesChange: (services: ModelServicesView) => void
}

const LOADING: ModelList = { kind: 'loading' }

const CONNECT_DEEPSEEK: AccountStep = { kind: 'form', service: 'deepseek', account: null, isFromList: false }

/** The 模型服务 page: the main model and what web search uses, then the accounts they can use. Every change applies at once. */
export function ModelSettings({ bridge, services, onServicesChange }: Props) {
  const words = strings().models.page
  const [editing, setEditing] = useState<{ start: AccountStep; use: AccountUse | null } | null>(
    services.accounts.length === 0 && !services.tavily ? { start: CONNECT_DEEPSEEK, use: 'chat' } : null,
  )
  const [isManagingTavily, setIsManagingTavily] = useState(false)
  const [accountDrafts, setAccountDrafts] = useState<AccountDrafts>({})
  const [tavilyDraft, setTavilyDraft] = useState<TavilyDraft>()
  const [said, say] = useFlash<{ use: AccountUse; text: string }>()
  const [failure, setFailure] = useState<{ use: AccountUse; message: string } | null>(null)
  const [lists, setLists] = useState<Record<string, ModelList>>({})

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
  const addFor = (use: AccountUse) => setEditing({ start: { kind: 'list' }, use })

  const chatAccount = services.accounts.find((account) => account.id === services.chat?.accountId)
  const deepseek = services.accounts.find((account) => account.service === 'deepseek')
  const { searchProvider, tavily } = services

  const readLists = () => {
    setLists({})
    for (const account of services.accounts)
      settle(bridge.listModels(account.id)).then((list) => setLists((current) => ({ ...current, [account.id]: list })))
  }
  const pickChat = (choice: ModelChoice) => change('chat', () => bridge.setChatModel(choice), words.saved)
  const chatItems: MenuEntry[] = [
    ...modelMenu(
      services.accounts.map((account) => ({ account, list: lists[account.id] ?? LOADING })),
      services.chat,
      pickChat,
    ),
    'separator',
    { label: words.addProvider, icon: 'plus', onSelect: () => addFor('chat') },
  ]
  const pickSearch = (provider: SearchProvider | null) =>
    change('search', () => bridge.setSearchProvider(provider), provider ? words.saved : words.turnedOff)
  const isDeepSeekUnavailable = deepseek !== undefined && !canSearch(deepseek)
  const searchItems: MenuEntry[] = [
    {
      label: isDeepSeekUnavailable ? words.searchNeedsOfficial : words.deepSeekSearch,
      checked: searchProvider === 'deepseek',
      disabled: isDeepSeekUnavailable,
      detail: deepseek ? undefined : words.connectSearch,
      onSelect: () => (deepseek ? pickSearch('deepseek') : setEditing({ start: CONNECT_DEEPSEEK, use: 'search' })),
    },
    {
      label: strings().models.tavily.name,
      checked: searchProvider === 'tavily',
      detail: tavily ? undefined : words.connectSearch,
      onSelect: () => (tavily ? pickSearch('tavily') : setIsManagingTavily(true)),
    },
    {
      label: words.turnOffSearch,
      checked: searchProvider === null,
      onSelect: () => pickSearch(null),
    },
  ]
  if (tavily) searchItems.push('separator', { label: words.manageTavily, onSelect: () => setIsManagingTavily(true) })

  return (
    <SettingsPage title={words.title} intro={words.intro}>
      <SettingsSection title={words.inUse}>
        <SettingsRow label={words.mainModel} hint={hintOf('chat', chatHintOf(services))}>
          <PickerButton menuLabel={words.mainModel} items={chatItems} onOpen={readLists}>
            {chatAccount && services.chat ? (
              <>
                <ServiceLogo service={chatAccount.service} name={chatAccount.name} size={20} />
                <span className="truncate font-mono">{services.chat.model}</span>
              </>
            ) : (
              <span className="px-1 text-soft">{words.notSet}</span>
            )}
          </PickerButton>
        </SettingsRow>
        <SettingsRow label={words.search} hint={hintOf('search', words.searchHint)}>
          <PickerButton menuLabel={words.search} items={searchItems}>
            {searchProvider === 'tavily' ? (
              <>
                <Icon name="search" size={18} />
                <span>{strings().models.tavily.name}</span>
              </>
            ) : searchProvider === 'deepseek' && deepseek ? (
              <>
                <ServiceLogo service={deepseek.service} name={deepseek.name} size={20} />
                <span className="truncate">{words.deepSeekSearch}</span>
              </>
            ) : (
              <span className="px-1 text-soft">{words.off}</span>
            )}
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

      <AnimatePresence>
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
          <span className="block text-xs text-muted">{strings().models.page.usedFor(usedFor)}</span>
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
