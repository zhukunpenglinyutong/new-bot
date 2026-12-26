import { APP_NAME, LEGACY_NAME } from '../../appIdentity'

export const main = {
  menu: {
    settings: '设置…',
    openLibrary: '打开本地资料库',
    openDataDir: '打开数据目录',
    openApp: `打开 ${APP_NAME}`,
    quit: `退出 ${APP_NAME}`,
  },
  cannotOpenData: `${APP_NAME} 无法打开数据`,
  migration: {
    title: `${LEGACY_NAME} 已更名为 ${APP_NAME}`,
    progress: '正在迁移并检查你的数据，请稍候。原有数据会保留。',
    done: '数据已迁移，聊天记录和设置可以继续使用。',
    stillRunning: (name: string) => `${name} 仍在运行`,
    quitPrevious: (name: string) => `请等旧版的任务结束，按 ⌘Q 退出 ${name}，再从「应用程序」打开 ${APP_NAME}。`,
    cleanup: (name: string) => `要将旧版 ${name} 移到废纸篓吗？`,
    cleanupDetail: (file: string) =>
      `只会移动旧应用，聊天、设置和备份都会保留。\n\n${file}\n\n如果 Dock 里固定了旧图标，请将它移除，再右键点 ${APP_NAME}，选择「选项」里的「在 Dock 中保留」。`,
    keep: '保留旧版',
    trash: '移到废纸篓',
    cleanupFailed: '未能将旧版移到废纸篓',
    cleanupHelp: `你可以继续使用 ${APP_NAME}。请在 Finder 中确认旧版已退出，检查应用位置和访问权限后再试。`,
    fileChanged: (file: string) => `迁移前后 ${file} 的内容不一致。请关闭正在编辑它的程序后重试，原文件已保留。`,
    credentials: (file: string) =>
      '无法解锁 ' + file + '。请在原来的系统账号下解锁钥匙串，允许访问后重新打开应用。原文件已保留。',
    backupSettings: (file: string) => '无法读取备份设置 ' + file + '。请检查文件后重试，原文件已保留。',
    conflict: (home: string, previous: string) =>
      `发现两份数据。选择本次要打开的目录，另一份不会被覆盖。\n\n${APP_NAME}  ${home}\n${LEGACY_NAME}  ${previous}`,
    current: `打开 ${APP_NAME} 数据`,
    interruptedImport: (saved: string) =>
      `导入没有完成。请先检查保留的原数据目录 ${saved}。确认内容后，将它改回 data 再重试。`,
    previousChanged: (file: string) =>
      `升级后旧库 ${file} 有变化。为防止漏掉聊天，两份数据都已保留。请先备份整个数据目录，再将旧库及其日志移到单独的文件夹，重试后可继续使用 app.db。`,
    previous: `打开 ${LEGACY_NAME} 数据`,
    unavailable: (dir: string) =>
      '无法安全迁移 ' + dir + '。请检查这里是否有完整的数据库、足够的空间和读写权限，然后重试。',
    exists: (dir: string) => '已存在 ' + dir + '。请先确认并移走这份数据再重试，以免覆盖。',
    retry: '重试',
    quit: '退出',
  },
  homeInUse: {
    detail: (home: string) =>
      `另一个 ${APP_NAME} 正在用 ${home}。后打开的会把前一个正在跑的后台任务当成中断，它们的结论也交不回来。先退出已经打开的那个；开发时用 NEW_BOT_HOME 换一个应用目录。`,
  },
  data: {
    missing: (moved: string, file: string) =>
      `找不到数据目录 ${moved}。它在移动硬盘上的话，接上后再打开；不要了就删掉 ${file}，会在默认位置从头开始。`,
    notAbsolute: (file: string) => `${file} 里应当是数据目录的完整路径，改正它，或删掉它在默认位置从头开始`,
    folderName: `${APP_NAME} 数据`,
    moveInside: '不能移到当前数据目录里面',
    exportInside: '请选择当前数据目录以外的备份位置。',
    insideApp: `不能放在 ${APP_NAME} 的安装目录里：卸载时那里的文件会被一起删掉`,
    folderExists: (target: string) => `已有同名的文件夹：${target}`,
    moveFailed: (reason: string) => `移动失败，数据没有改动：${reason}`,
    backupName: (stamp: string) => `${APP_NAME} 备份 ${stamp}`,
    backupExists: (target: string) => `已有同名的备份：${target}`,
    importInUse: '不能导入当前正在使用的数据目录',
    noData: (file: string) => `这个文件夹里没有 ${APP_NAME} 的数据（${file}）`,
    importFailed: (reason: string) => `导入失败，数据没有改动：${reason}`,
    importRollbackFailed: (kept: string, reason: string) =>
      `导入失败，没能把原数据放回原处（${reason}）。原数据保留在 ${kept}。`,
    copyFailed: (reason: string) => `复制数据失败：${reason}`,
  },
  dataLeftApp: {
    title: '数据已移出安装目录',
    detail: (from: string, to: string) =>
      `数据原来在 ${APP_NAME} 的安装目录里（${from}），卸载时会被一起删掉。现在移到了 ${to}，以后从这里打开。`,
  },
  dataInApp: {
    title: '数据还在安装目录里',
    detail: (dataDir: string, reason: string) =>
      `数据在 ${APP_NAME} 的安装目录里（${dataDir}），卸载时会被一起删掉，自动移出没有成功：${reason}。请在「设置 · 数据」里把存储位置改到别处。`,
  },
  dataDialogs: {
    cancel: '取消',
    cannotOpen: (error: string) => `打不开数据目录：${error}`,
    movePick: '选择数据目录的新位置',
    movePickButton: '移到这里',
    moveDetail: (target: string, dataDir: string) =>
      `数据会复制到 ${target}，确认完整后删除原来的 ${dataDir}。数据多的话要等一会儿。`,
    moveConfirm: '把数据移到新位置并重启？',
    moveButton: '移动并重启',
    moveFailed: '没能移动数据，应用会重新打开',
    exportPick: '选择备份存放的位置',
    exportPickButton: '导出到这里',
    importPick: '选择要导入的备份文件夹',
    importPickButton: '导入',
    importDetail: (dataDir: string) =>
      `导入会替换当前的全部数据。当前数据会改名保留在 ${dataDir} 旁边，名字带 before-import。`,
    importConfirm: '用这份备份替换当前数据并重启？',
    importButton: '导入并重启',
    importFailed: '没能导入数据，应用会重新打开',
  },
  lan: {
    ownAddressOnly: '只接受这台电脑的局域网地址',
    sameOriginOnly: '不接受别的网页发来的请求',
    badDeviceName: '设备名称不对',
    notPaired: '这台设备还没连上电脑',
    desktopOnly: '这件事只能在电脑上做',
    noSuchPath: '没有这个地址',
    portInUse: (port: number) => `端口 ${port} 被别的程序占用了`,
    cannotStart: (reason: string) => `开不了局域网访问：${reason}`,
    tooLarge: '一次发的东西太大了',
  },
  pairing: {
    expired: '这个连接请求已经过期了',
    wrongCode: '配对码不对，照手机上显示的再输一遍',
  },
  library: {
    cannotOpen: (name: string, reason: string) => `打不开 ${name}：${reason}`,
    desktopOnly: '这个文件只能在电脑上打开',
    missing: '资料库里没有这个文件',
  },
  chatImage: {
    title: '选择要在聊天中预览的图片',
    show: '预览图片',
    invalid: '请选择本机的 PNG、JPEG、GIF 或 WebP 图片。',
    unreadable: '无法读取图片，请检查文件和访问权限。',
    tooLarge: (megabytes: number) => `只能预览不超过 ${megabytes} MB 的图片。`,
  },
  send: {
    attachmentTooLarge: '附件太大',
    tooLong: (max: number) => `消息太长了：最多 ${max} 字`,
    tooManyAttachments: (max: number) => `一次最多发 ${max} 个附件`,
    empty: '消息是空的',
  },
  accounts: {
    cannotSave: (file: string) => `无法安全保存 ${file}，原文件已保留。请检查钥匙串、磁盘空间和写入权限后重试。`,
    cannotRead: (file: string) =>
      `无法读取 ${file}，或文件已变更。为保护原有凭据，本次未覆盖文件。请确认使用的是原来的系统账号，检查系统凭据访问授权和文件读取权限，然后彻底退出应用再打开。只关窗口可能不会退出。若仍无法恢复，请先确认能重新取得所需的 Key 或其他凭据，单独备份原文件后再考虑重新配置。请勿在公开 issue 中上传凭据文件、备份或 Key。`,
    noKeychain: '系统钥匙串不可用，无法安全保存 Key',
    superseded: '检测期间设置已更改，本次连接未生效。请重新连接。',
    searchNeedsDeepSeek: 'DeepSeek 搜索需要连接 DeepSeek 官方地址',
    searchNeedsTavily: '请先连接 Tavily',
    invalidInput: '输入不对',
    serviceMismatch: '账号和服务商对不上',
    needKey: '请填写 API Key',
    needName: '请给这个接口起个名字',
    keyInField: '请不要在名称或模型 ID 中填写 API Key',
    testPrompt: '请只回复 OK。',
    noReply: '未收到有效回复，请检查接口协议和模型 ID',
    timeout: '测试超时，请检查网络和接口地址',
    noChatModels: '连上了，但它没有列出可以对话的模型。本机的服务要先下载模型',
    disconnected: '这个账号已经断开了',
  },
  emptyReply: '这条回复没有文字，点开看看',
  update: {
    cannotCheck: '连不上 GitHub Releases，稍后再试',
    cannotInstallHere: '这份安装不能在应用里更新，到 GitHub Releases 下载新版本',
    cannotDownload: '新版本没下载完，稍后重试',
    cannotInstall: '新版本装不上，到 GitHub Releases 下载安装',
    moveToApplications: `先把 ${APP_NAME} 拖进「应用程序」文件夹再更新：从安装盘或「下载」里直接打开的应用不能更新自己`,
  },
}
