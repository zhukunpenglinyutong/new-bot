import { APP_NAME, LEGACY_NAME } from '../../appIdentity'
import { plural } from '../../language'
import type { Strings } from '../../strings'

export const main: Strings['main'] = {
  menu: {
    settings: 'Settings…',
    openLibrary: 'Open Library',
    openDataDir: 'Open Data Folder',
    openApp: `Open ${APP_NAME}`,
    quit: `Quit ${APP_NAME}`,
  },
  cannotOpenData: `${APP_NAME} cannot open its data`,
  migration: {
    title: `${LEGACY_NAME} is now ${APP_NAME}`,
    progress: 'Moving and checking your data. Your original files will be kept.',
    done: 'Your chats and settings are ready to use.',
    stillRunning: (name) => `${name} is still running`,
    quitPrevious: (name) =>
      `Wait for any tasks to finish, press ⌘Q to quit ${name}, then open ${APP_NAME} from Applications.`,
    cleanup: (name) => `Move the old ${name} app to the Trash?`,
    cleanupDetail: (file) =>
      `Only the old app will move. Your chats, settings and backups will stay in place.\n\n${file}\n\nIf the old icon is pinned to the Dock, remove it. Right-click ${APP_NAME} and choose Options → Keep in Dock.`,
    keep: 'Keep old app',
    trash: 'Move to Trash',
    cleanupFailed: 'Could not move the old app to the Trash',
    cleanupHelp: `You can keep using ${APP_NAME}. Quit the old app, then check its location and permissions in Finder before trying again.`,
    fileChanged: (file) =>
      `The copy of ${file} differs from the original. Close any app editing it and try again. The original file was kept.`,
    credentials: (file) =>
      'Could not unlock ' +
      file +
      '. Sign in as the original user, unlock the keychain and allow access, then reopen the app. Your original file was kept.',
    backupSettings: (file) =>
      'Could not read backup settings in ' + file + '. Check the file and try again. Your original file was kept.',
    conflict: (home, previous) =>
      `Two sets of data were found. Choose one to open this time. The other will be left alone.\n\n${APP_NAME}  ${home}\n${LEGACY_NAME}  ${previous}`,
    current: `Open ${APP_NAME} data`,
    interruptedImport: (saved) =>
      `The import was interrupted. Check the saved data in ${saved}. After confirming its contents, rename the folder back to data and try again.`,
    previousChanged: (file) =>
      `The old database at ${file} changed after the upgrade. Both copies were kept. Back up the entire data folder, then move the old database and its journals to a separate folder and retry to continue using app.db.`,
    previous: `Open ${LEGACY_NAME} data`,
    unavailable: (dir) =>
      'Could not safely migrate ' +
      dir +
      '. Check that it contains a complete database, has enough free space and is writable, then try again.',
    exists: (dir) =>
      dir +
      ' already exists. Check its contents and move it aside before trying again to prevent overwriting your data.',
    retry: 'Retry',
    quit: 'Quit',
  },
  homeInUse: {
    detail: (home) =>
      `Another copy is using ${home}. The one that opens second would take the first one's running tasks for interrupted ones, and their results would never come back. Quit the copy that is open; when developing, point NEW_BOT_HOME at another home.`,
  },
  data: {
    missing: (moved, file) =>
      `Cannot find the data folder ${moved}. If it is on an external drive, connect it and open the app again; if you no longer need it, delete ${file} to start over in the default location.`,
    notAbsolute: (file) =>
      `${file} should hold the full path of the data folder: correct it, or delete it to start over in the default location`,
    folderName: `${APP_NAME} Data`,
    moveInside: 'Cannot move it inside the current data folder',
    exportInside: 'Choose a backup location outside the current data folder.',
    insideApp: `Cannot go inside the ${APP_NAME} install folder: uninstalling deletes everything in it`,
    folderExists: (target) => `A folder with that name already exists: ${target}`,
    moveFailed: (reason) => `Moving failed; the data is unchanged: ${reason}`,
    backupName: (stamp) => `${APP_NAME} Backup ${stamp}`,
    backupExists: (target) => `A backup with that name already exists: ${target}`,
    importInUse: 'Cannot import the data folder in use right now',
    noData: (file) => `This folder has no ${APP_NAME} data (${file})`,
    importFailed: (reason) => `Importing failed; the data is unchanged: ${reason}`,
    importRollbackFailed: (kept, reason) =>
      `Import failed and the original data could not be put back (${reason}). Your original data is in ${kept}.`,
    copyFailed: (reason) => `Copying the data failed: ${reason}`,
  },
  dataLeftApp: {
    title: 'Your data moved out of the install folder',
    detail: (from, to) =>
      `Your data was in the ${APP_NAME} install folder (${from}), which uninstalling deletes. It is now in ${to} and opens from there.`,
  },
  dataInApp: {
    title: 'Your data is still in the install folder',
    detail: (dataDir, reason) =>
      `Your data is in the ${APP_NAME} install folder (${dataDir}), which uninstalling deletes, and moving it out failed: ${reason}. Change its location in Settings · Data.`,
  },
  dataDialogs: {
    cancel: 'Cancel',
    cannotOpen: (error) => `Cannot open the data folder: ${error}`,
    movePick: 'Choose a new place for the data folder',
    movePickButton: 'Move here',
    moveDetail: (target, dataDir) =>
      `The data is copied to ${target}, and ${dataDir} is deleted once the copy checks out. With a lot of data this takes a while.`,
    moveConfirm: 'Move the data to the new place and restart?',
    moveButton: 'Move and restart',
    moveFailed: 'Could not move the data; the app will open again',
    exportPick: 'Choose where to keep the backup',
    exportPickButton: 'Export here',
    importPick: 'Choose the backup folder to import',
    importPickButton: 'Import',
    importDetail: (dataDir) =>
      `Importing replaces all current data. The current data is kept next to ${dataDir}, renamed with before-import.`,
    importConfirm: 'Replace the current data with this backup and restart?',
    importButton: 'Import and restart',
    importFailed: 'Could not import the data; the app will open again',
  },
  lan: {
    ownAddressOnly: "Only this computer's local network address is accepted",
    sameOriginOnly: 'Requests from other web pages are not accepted',
    badDeviceName: 'The device name is not valid',
    notPaired: 'This device is not connected to the computer yet',
    desktopOnly: 'This can only be done on the computer',
    noSuchPath: 'No such address',
    portInUse: (port) => `Port ${port} is in use by another program`,
    cannotStart: (reason) => `Cannot turn on LAN access: ${reason}`,
    tooLarge: 'Too much to send at once',
  },
  pairing: {
    expired: 'This connection request has expired',
    wrongCode: 'Wrong pairing code; enter it again as the phone shows it',
  },
  library: {
    cannotOpen: (name, reason) => `Cannot open ${name}: ${reason}`,
    desktopOnly: 'This file opens only on the computer',
    missing: 'The library has no such file',
  },
  chatImage: {
    title: 'Choose an image to preview in chat',
    show: 'Preview image',
    invalid: 'Choose a PNG, JPEG, GIF or WebP image on this computer.',
    unreadable: 'Cannot read the image. Check the file and its permissions.',
    tooLarge: (megabytes) => `Choose an image no larger than ${megabytes} MB.`,
  },
  send: {
    attachmentTooLarge: 'The attachment is too large',
    tooLong: (max) => `The message is too long: at most ${max} characters`,
    tooManyAttachments: (max) => `At most ${plural(max, 'attachment')} at a time`,
    empty: 'The message is empty',
  },
  accounts: {
    cannotSave: (file) =>
      `Could not safely save ${file}. The original file was kept. Check the keychain, free space and write permissions, then try again.`,
    cannotRead: (file) =>
      `Could not read ${file}, or the file has changed. The app left it untouched to protect your credentials. Use the original system account and check access to system credentials and permission to read the file. Quit the app completely and reopen it. Closing the window may leave it running. If the problem persists, make sure you can obtain the keys or other credentials again and back up the file separately before considering reconfiguration. Never post credential files, backups or keys in a public issue.`,
    noKeychain: 'The system keychain is unavailable, so the key cannot be saved safely',
    superseded: 'Settings changed during the check. Connect again to apply this change.',
    searchNeedsDeepSeek: 'DeepSeek search requires an account at the official DeepSeek address',
    searchNeedsTavily: 'Connect Tavily first',
    invalidInput: 'The input is not valid',
    serviceMismatch: 'The account does not match the provider',
    needKey: 'Enter the API key',
    needName: 'Give this API a name',
    keyInField: 'Keep the API key out of the name and model ID',
    testPrompt: 'Reply only with OK.',
    noReply: 'No valid reply. Check the protocol and model ID.',
    timeout: 'The test timed out. Check the network and endpoint.',
    noChatModels: 'Connected, but it lists no chat models. A service on this computer needs a model downloaded first',
    disconnected: 'This account has been disconnected',
  },
  emptyReply: 'This reply has no text; open it to see',
  update: {
    cannotCheck: "Couldn't reach GitHub Releases. Try again later",
    cannotInstallHere: "This copy can't update itself. Download the new version from GitHub Releases",
    cannotDownload: "The new version didn't finish downloading. Try again later",
    cannotInstall: "The new version couldn't be installed. Download it from GitHub Releases",
    moveToApplications: `Move ${APP_NAME} to the Applications folder first: an app opened from its disk image or Downloads can't update itself`,
  },
}
