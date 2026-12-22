import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MobileView } from '../shared/mobile'
import type { AppBridge, HarnessEvent } from '../shared/bridge'

// The only surface the page gets: no Node, no raw ipcRenderer.
const bridge: AppBridge = {
  mobileAccess:
    process.platform === 'darwin'
      ? {
          read: () => ipcRenderer.invoke('app:mobileRead'),
          setEnabled: (enabled) => ipcRenderer.invoke('app:mobileEnable', enabled),
          invite: () => ipcRenderer.invoke('app:mobileInvite'),
          cancel: () => ipcRenderer.invoke('app:mobileCancel'),
          answer: (requestId, approval) => ipcRenderer.invoke('app:mobileAnswer', requestId, approval),
          revoke: (id) => ipcRenderer.invoke('app:mobileRevoke', id),
          subscribe: (callback) => {
            const listener = (_event: IpcRendererEvent, view: MobileView) => callback(view)
            ipcRenderer.on('mobile:changed', listener)
            return () => ipcRenderer.removeListener('mobile:changed', listener)
          },
        }
      : undefined,
  isMac: process.platform === 'darwin',
  getLanguage: () => ipcRenderer.invoke('app:getLanguage'),
  setLanguage: (language) => ipcRenderer.invoke('app:setLanguage', language),
  send: (botId, text, attachments, quoteSeq, miniAppId) =>
    ipcRenderer.invoke('app:send', botId, text, attachments, quoteSeq, miniAppId),
  // the scheme main.ts serves from the library (ATTACHMENT_SCHEME)
  attachmentUrl: (path) => `new-bot-attachment://library/${path.split('/').map(encodeURIComponent).join('/')}`,
  pickChatImage: (path) => ipcRenderer.invoke('app:pickChatImage', path),
  // the scheme main.ts serves mini apps' pages from (MINI_APP_SCHEME); dataAt only makes a new URL once the data changes
  miniAppUrl: (botId, miniAppId, version, dataAt) =>
    `new-bot-app://page/${encodeURIComponent(botId)}/${encodeURIComponent(miniAppId)}/${version}?data=${dataAt ?? 0}`,
  askFromMiniApp: (botId, miniAppId, text) => ipcRenderer.invoke('app:askFromMiniApp', botId, miniAppId, text),
  saveMiniAppData: (botId, miniAppId, data) => ipcRenderer.invoke('app:saveMiniAppData', botId, miniAppId, data),
  restoreMiniApp: (botId, miniAppId, version) => ipcRenderer.invoke('app:restoreMiniApp', botId, miniAppId, version),
  deleteMiniApp: (botId, miniAppId) => ipcRenderer.invoke('app:deleteMiniApp', botId, miniAppId),
  miniAppHtml: (botId, miniAppId, version) => ipcRenderer.invoke('app:miniAppHtml', botId, miniAppId, version),
  history: (botId) => ipcRenderer.invoke('app:history', botId),
  reviewRoutineReports: (botId, seqs) => ipcRenderer.invoke('app:reviewRoutineReports', botId, seqs),
  taskConclusion: (botId, resultSeq) => ipcRenderer.invoke('app:taskConclusion', botId, resultSeq),
  searchChats: (request) => ipcRenderer.invoke('app:searchChats', request),
  deleteMessages: (botId, seqs) => ipcRenderer.invoke('app:deleteMessages', botId, seqs),
  previews: () => ipcRenderer.invoke('app:previews'),
  panel: (botId) => ipcRenderer.invoke('app:panel', botId),
  getCustomPrompt: (botId) => ipcRenderer.invoke('app:getCustomPrompt', botId),
  setCustomPrompt: (botId, text) => ipcRenderer.invoke('app:setCustomPrompt', botId, text),
  setBotModel: (botId, target, choice) => ipcRenderer.invoke('app:setBotModel', botId, target, choice),
  tasksAndRoutines: () => ipcRenderer.invoke('app:tasksAndRoutines'),
  decisionCounts: () => ipcRenderer.invoke('app:decisionCounts'),
  context: (botId) => ipcRenderer.invoke('app:context', botId),
  setDebug: (isOn) => ipcRenderer.invoke('app:setDebug', isOn),
  setRoutineEnabled: (botId, routineId, isEnabled) =>
    ipcRenderer.invoke('app:setRoutineEnabled', botId, routineId, isEnabled),
  openLibraryItem: (path) => ipcRenderer.invoke('app:openLibraryItem', path),
  revealLibraryItem: (path) => ipcRenderer.invoke('app:revealLibraryItem', path),
  readLibraryFile: (path) => ipcRenderer.invoke('app:readLibraryFile', path),
  saveLibraryFile: (botId, path, content, modifiedAt) =>
    ipcRenderer.invoke('app:saveLibraryFile', botId, path, content, modifiedAt),
  libraryVersions: (botId, path) => ipcRenderer.invoke('app:libraryVersions', botId, path),
  stopReply: (botId, runId) => ipcRenderer.invoke('app:stopReply', botId, runId),
  stopTask: (botId, taskId) => ipcRenderer.invoke('app:stopTask', botId, taskId),
  amendTask: (botId, taskId, text, revision) => ipcRenderer.invoke('app:amendTask', botId, taskId, text, revision),
  taskProcess: (botId, taskId) => ipcRenderer.invoke('app:taskProcess', botId, taskId),
  answerSkillOffer: (botId, offer, names) => ipcRenderer.invoke('app:answerSkillOffer', botId, offer, names),
  answerDutyOffer: (botId, offer, isAccepted, isReviewOn) =>
    ipcRenderer.invoke('app:answerDutyOffer', botId, offer, isAccepted, isReviewOn),
  setDutyReview: (botId, isOn) => ipcRenderer.invoke('app:setDutyReview', botId, isOn),
  ignoreAsk: (botId, seq, isIgnored) => ipcRenderer.invoke('app:ignoreAsk', botId, seq, isIgnored),
  uploadSkill: (botId, kind) => ipcRenderer.invoke('app:uploadSkill', botId, kind),
  answerSkillUpload: (botId, offer, names) => ipcRenderer.invoke('app:answerSkillUpload', botId, offer, names),
  removeSkills: (botId, names) => ipcRenderer.invoke('app:removeSkills', botId, names),
  skillFiles: (ref) => ipcRenderer.invoke('app:skillFiles', ref),
  skillFile: (ref, path) => ipcRenderer.invoke('app:skillFile', ref, path),
  revealSkill: (botId, name) => ipcRenderer.invoke('app:revealSkill', botId, name),
  getSidebar: () => ipcRenderer.invoke('app:getSidebar'),
  needsOnboarding: () => ipcRenderer.invoke('app:needsOnboarding'),
  saveSidebar: (sidebar) => ipcRenderer.invoke('app:saveSidebar', sidebar),
  deleteBot: (botId) => ipcRenderer.invoke('app:deleteBot', botId),
  getDataDir: () => ipcRenderer.invoke('app:getDataDir'),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  moveDataDir: () => ipcRenderer.invoke('app:moveDataDir'),
  exportData: () => ipcRenderer.invoke('app:exportData'),
  importData: () => ipcRenderer.invoke('app:importData'),
  getBackup: () => ipcRenderer.invoke('app:getBackup'),
  runBackup: () => ipcRenderer.invoke('app:runBackup'),
  openBackupDir: () => ipcRenderer.invoke('app:openBackupDir'),
  moveBackupDir: () => ipcRenderer.invoke('app:moveBackupDir'),
  saveBackupTarget: (input, password) => ipcRenderer.invoke('app:saveBackupTarget', input, password),
  removeBackupTarget: (id) => ipcRenderer.invoke('app:removeBackupTarget', id),
  pauseBackupTarget: (id, isPaused) => ipcRenderer.invoke('app:pauseBackupTarget', id, isPaused),
  changeBackupPassword: (current, next) => ipcRenderer.invoke('app:changeBackupPassword', current, next),
  backupSnapshots: (source) => ipcRenderer.invoke('app:backupSnapshots', source),
  restoreBackup: (source, snapshotId) => ipcRenderer.invoke('app:restoreBackup', source, snapshotId),
  getModelServices: () => ipcRenderer.invoke('app:getModelServices'),
  listModels: (accountId) => ipcRenderer.invoke('app:listModels', accountId),
  previewAccount: (input) => ipcRenderer.invoke('app:previewAccount', input),
  testAccount: (input, model) => ipcRenderer.invoke('app:testAccount', input, model),
  saveAccount: (input, use) => ipcRenderer.invoke('app:saveAccount', input, use),
  removeAccount: (accountId) => ipcRenderer.invoke('app:removeAccount', accountId),
  setChatModel: (choice) => ipcRenderer.invoke('app:setChatModel', choice),
  setSearchProvider: (provider) => ipcRenderer.invoke('app:setSearchProvider', provider),
  saveTavily: (input) => ipcRenderer.invoke('app:saveTavily', input),
  removeTavily: () => ipcRenderer.invoke('app:removeTavily'),
  getCodingAgents: () => ipcRenderer.invoke('app:getCodingAgents'),
  getMcpConfig: () => ipcRenderer.invoke('app:getMcpConfig'),
  setCodingAgentAdded: (id, isAdded) => ipcRenderer.invoke('app:setCodingAgentAdded', id, isAdded),
  getCliTools: () => ipcRenderer.invoke('app:getCliTools'),
  setCliToolAdded: (id, isAdded) => ipcRenderer.invoke('app:setCliToolAdded', id, isAdded),
  addMcpServers: (config) => ipcRenderer.invoke('app:addMcpServers', config),
  removeMcpServer: (name) => ipcRenderer.invoke('app:removeMcpServer', name),
  reconnectMcpServer: (name) => ipcRenderer.invoke('app:reconnectMcpServer', name),
  loginMcpServer: (name) => ipcRenderer.invoke('app:loginMcpServer', name),
  cancelMcpLogin: () => ipcRenderer.invoke('app:cancelMcpLogin'),
  getLimits: () => ipcRenderer.invoke('app:getLimits'),
  getOkrMode: () => ipcRenderer.invoke('app:getOkrMode'),
  setOkrMode: (isOn) => ipcRenderer.invoke('app:setOkrMode', isOn),
  setLimits: (limits) => ipcRenderer.invoke('app:setLimits', limits),
  usage: () => ipcRenderer.invoke('app:usage'),
  setModelPrice: (model, price) => ipcRenderer.invoke('app:setModelPrice', model, price),
  onboard: (choices) => ipcRenderer.invoke('app:onboard', choices),
  openRepository: () => ipcRenderer.invoke('app:openRepository'),
  getDevices: () => ipcRenderer.invoke('app:getDevices'),
  setLanAccess: (isOn) => ipcRenderer.invoke('app:setLanAccess', isOn),
  removeDevice: (deviceId) => ipcRenderer.invoke('app:removeDevice', deviceId),
  answerPairing: (requestId, code) => ipcRenderer.invoke('app:answerPairing', requestId, code),
  checkForUpdate: () => ipcRenderer.invoke('app:checkForUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  onEvent: (cb) => {
    const listener = (_e: IpcRendererEvent, event: HarnessEvent) => cb(event)
    ipcRenderer.on('app:event', listener)
    return () => ipcRenderer.removeListener('app:event', listener)
  },
}

contextBridge.exposeInMainWorld('appBridge', bridge)
