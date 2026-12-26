import { useState } from 'react'
import type { AppBridge } from '../shared/bridge'
import type { AccountView, ModelServicesView } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { ipcErrorMessage, type Loaded, settle } from './ipcErrorMessage'
import { useReadOnMount } from './ui/useReadOnMount'

export interface ModelRequest {
  key: number
  result: ReturnType<typeof readModelLists>
}

interface AccountList {
  account: AccountView
  label: string
  models?: Loaded<string[]>
}

export function useModelLists(request: ModelRequest, onOpen: () => void) {
  const menu = strings().models.menu
  const [lists, setLists] = useState<AccountList[]>([])
  const [error, setError] = useState<string>()
  useReadOnMount(
    () => {
      onOpen()
      return request.result
    },
    ({ accounts, credentialIssue }) => {
      if (credentialIssue) setError(strings().models.credentials[credentialIssue])
      else if (!accounts.length) return setError(menu.noAccounts)
      setLists(accounts.map(({ account, label }) => ({ account, label })))
      for (const { account, models } of accounts) {
        models.then((result) =>
          setLists((current) => current.map((list) => (list.account === account ? { ...list, models: result } : list))),
        )
      }
    },
    (error) => setError(menu.loadFailed(ipcErrorMessage(error))),
  )
  return { lists, error }
}

export async function readModelLists(
  bridge: Pick<AppBridge, 'listModels'>,
  { accounts, credentialIssue }: ModelServicesView,
) {
  return {
    credentialIssue,
    accounts: accounts.map((account) => ({
      account,
      label: accountLabel(account, accounts),
      models: settle(Promise.resolve().then(() => bridge.listModels(account.id))),
    })),
  }
}

function accountLabel(account: AccountView, accounts: AccountView[]) {
  const same = accounts.filter((other) => other.name === account.name)
  if (same.length === 1) return account.name
  const suffix =
    account.keyHint && same.every((other) => other === account || account.keyHint !== other.keyHint)
      ? account.keyHint
      : `#${same.indexOf(account) + 1}`
  return `${account.name} · ${suffix}`
}
