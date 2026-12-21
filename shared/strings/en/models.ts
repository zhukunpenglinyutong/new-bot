import { APP_NAME } from '../../appIdentity'
import type { Strings } from '../../strings'

export const models: Strings['models'] = {
  useNames: {
    chat: 'main model',
    search: 'web search',
  },
  page: {
    saved: 'Saved',
    addProvider: 'Add another provider…',
    connectSearch: 'Connect…',
    searchNeedsOfficial: 'DeepSeek built-in search (requires official URL)',
    deepSeekSearch: 'DeepSeek built-in search',
    manageTavily: 'Manage Tavily…',
    turnedOn: 'Turned on',
    turnOffSearch: 'Turn off web search',
    turnedOff: 'Turned off',
    title: 'Model services',
    intro: 'Which model the bots think with, and who searches the web for them.',
    inUse: 'In use',
    mainModel: 'Main model',
    notSet: 'Not set',
    off: 'Off',
    search: 'Web search',
    searchHint: 'Used when bots search the web. Search providers may charge separately.',
    accounts: 'Accounts',
    addAccount: 'Add account',
    noModel: "No model chosen yet, so the bots can't reply",
    mainModelHint: 'Every bot uses it by default. To switch models for one bot, open Customize or ask it in chat.',
    usedFor: (uses) => (uses.length ? `In use: ${uses.join(', ')}` : 'Not used for the main model or web search'),
    connected: 'Connected',
    disconnected: 'Tavily disconnected',
    switchedTo: (model) => `Switched to ${model}`,
    pickModel: 'Connected; pick a model on the right',
  },
  tavily: {
    name: 'Tavily',
    disconnectWarning: (isActive) =>
      isActive
        ? 'Disconnecting will turn off web search.'
        : 'Disconnecting Tavily will leave your current search settings unchanged.',
    keySaved: (hint) => `Saved ${hint}. Enter a new key to replace it.`,
    addressHint: 'Enter the full HTTPS search URL. HTTP is allowed only for services running on this computer.',
    checkHint: 'The check sends your key to this URL and searches for “Tavily” once. You may be charged.',
  },
  account: {
    hideKey: 'Hide key',
    showKey: 'Show key',
    address: 'API address',
    back: 'Back',
    close: 'Close',
    name: 'Name',
    namePlaceholder: 'e.g. Office intranet',
    openLocalFirst: (name) => `Open ${name} on this computer first so the bots can reach it.`,
    getKeyAt: (host) => `Get one at ${host} ↗`,
    customAddress: 'Custom API address',
    disconnectWarning: (uses, canFallBack) => {
      const disabled = uses.length ? `Disconnecting will turn off ${uses.join(' and ')}.` : ''
      if (!canFallBack) return disabled || 'No main model is set. Choose one to chat or run tasks.'
      return `${disabled ? `${disabled} ` : ''}Chats and tasks set to use this account will switch to the main model.`
    },
    disconnectTitle: (name) => `Disconnect ${name}?`,
    disconnect: 'Disconnect',
    cancel: 'Cancel',
    checking: 'Checking…',
    keyKept: (keyHint) => `Saved ${keyHint}; leave empty to keep it`,
    keyAgain: 'The address changed, so enter the key again',
    pasteKey: 'Paste the API key',
    keyOptional: 'Leave empty if none',
    addCompatible: 'Add a compatible API',
    connectService: (name) => `Connect ${name}`,
    save: 'Save',
    connect: 'Connect',
    attach: 'Connect',
    add: 'Add',
    apiKey: 'API key',
  },
  services: {
    addAccount: 'Add account',
    close: 'Close',
    search: 'Search providers',
    noMatch: (query, customName) =>
      `No match for “${query}”. Anything OpenAI-compatible can connect through “${customName}”`,
    localHint: 'Models on this computer; the key is optional',
    hostedKeyHint: `From ${APP_NAME}, no sign-up`,
    customHint: 'Relays, company intranets and self-hosted services',
  },
  menu: {
    noAccounts: 'No accounts yet',
    accountChanged: 'This account changed. Choose a model again.',
    loading: 'Loading models…',
    loadFailed: (reason) => `Could not load models: ${reason}`,
    noModels: 'This account lists no models',
  },
}
