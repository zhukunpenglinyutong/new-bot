import { APP_NAME } from '../../appIdentity'
import { plural } from '../../language'
import type { Strings } from '../../strings'

export const settings: Strings['settings'] = {
  general: {
    title: 'General',
    appearance: 'Appearance',
    theme: 'Theme',
    fontSize: 'Font size',
    accent: 'Accent color',
    accentHint: 'The color of the bubbles you send',
    chat: 'Chat',
    sendKey: 'Enter for a new line',
    sendKeyHint: 'When on, send with ⌘↵ instead.',
    region: 'Region',
    language: 'Language',
    timezone: 'Time zone',
    timezoneHint: 'Bots tell the time, routines run and the interface shows times in it',
    beijingTime: 'Beijing Time (UTC+8)',
    developer: 'Developer',
    debug: 'Debug mode',
    debugHint:
      "Shows the context, each turn's trace and memory changes on the island. You can also switch it from the island.",
    okrMode: 'OKR mode',
    okrModeHint:
      'Give bots an OKR in their duty (quarterly by default) and weekly progress reports. Turning it off keeps the OKRs and their progress.',
    okrGuide: {
      title: 'How OKR mode works',
      intro:
        'An OKR is how a bot lives up to its duty: the O (objective) is the result wanted this cycle, the KRs (key results) are the numbers that tell it is reached. It suits bots with a clear result to chase; one that just helps you out needs none.',
      steps: [
        {
          title: 'Set an OKR',
          text: 'Tell the bot what result you want this cycle: quarterly by default, or monthly, or up to a given day. It drafts 1–3 Os, each with 2–4 countable KRs, on a card; it counts once you agree.',
        },
        {
          title: 'Weekly progress',
          text: 'With the weekly review on, every Monday it updates each KR from the data and tells you which are behind or at risk.',
        },
      ],
      note: 'Once on, every bot gets an OKR card under its duty; open it to see each objective and KR. Turning it off only folds it away: the OKRs and progress stay, and weekly reviews pause.',
      gotIt: 'Got it',
      notNow: 'Not now',
      turnOn: 'Turn on OKR mode',
    },
  },
  dismissed: {
    title: 'Bot recycle bin',
    intro: (days) =>
      `A bot you let go sits in the recycle bin for ${plural(days, 'day')} and can be restored any time: back in its section, with its memories, chats and routines. You can also delete it for good, with its data; after ${plural(days, 'day')} it is gone anyway.`,
    empty: 'The recycle bin is empty.',
    daysLeft: (days) => `${plural(days, 'day')} left`,
    restore: 'Restore',
    restoreBot: (name) => `Restore ${name}`,
    delete: 'Delete for good',
    deleteBot: (name) => `Delete ${name} for good`,
    deleteTitle: (name) => `Delete “${name}” for good?`,
    deleteBody:
      'Its memories, chats, tasks, routines, flows, skills and mini apps are deleted. Files it wrote in the library stay. This cannot be undone.',
  },
  data: {
    exported: (path) => `Exported to ${path}`,
    title: 'Data',
    intro:
      'Bots, memories, chats, the sidebar and the library all live in the data folder: moving or backing up takes just this one folder.',
    location: 'Location',
    dataDir: 'Data folder',
    open: 'Open',
    change: 'Change…',
    backup: 'Backup',
    export: 'Export',
    exportHint: 'Copies the whole data folder to a place you choose',
    exportButton: 'Export…',
    import: 'Import',
    importHint: 'Replaces the current data with an exported backup; the current data is kept under a new name',
    importButton: 'Import…',
  },
  dialog: {
    pages: {
      general: 'General',
      model: 'Model services',
      connectors: 'Connectors',
      devices: 'Devices',
      data: 'Data',
      dismissed: 'Bot recycle bin',
      usage: 'Usage',
      hostedKey: `${APP_NAME} Key`,
      limits: 'Limits',
    },
    debugTag: 'Debug',
    updates: 'Updates',
    hasUpdate: 'Update available',
    close: 'Close',
  },
  hostedKey: {
    intro: 'No sign-up. One key for the major models.',
    comingSoon: 'Coming soon',
    stepsTitle: 'How it will work',
    steps: [
      { title: 'Buy a key', text: 'Pay and get it right away, no sign-up' },
      { title: 'Paste it here', text: "It stays in this computer's system keychain" },
      { title: 'Start chatting', text: 'Bots reply right away; balance and spending show on this page' },
    ],
  },
  update: {
    check: 'Check for updates',
    install: 'Update now',
    later: 'Later',
    retry: 'Try again',
    close: 'Close',
    gotIt: 'Got it',
    openNotes: 'See what changed',
    whatsNew: "See what's new",
    current: (version) => `Current version ${version}`,
    checking: 'Checking for updates…',
    latest: "You're up to date",
    checkFailed: (reason) => `Couldn't check: ${reason}`,
    found: (version) => `Version ${version} is available`,
    foundDetail: (current, day) => `You have ${current} · Released ${day}`,
    foundOn: (version, day) => `Version ${version} is available (released ${day})`,
    downloading: (version, percent) => `Downloading ${version}… ${percent}%`,
    downloadingHint: 'Restarts on its own when done',
    size: (done, total) => `${done} MB / ${total} MB`,
    restarting: 'Downloaded. Restarting…',
    restartingHint: 'The new version opens in a few seconds',
    installFailed: "Couldn't update",
    installFailedBecause: (reason) => `Couldn't update: ${reason}`,
    updated: (version) => `Updated to ${version}`,
    busy: (name, count) =>
      count === 1
        ? `${name} is at work. Updating restarts the app and stops it.`
        : `${name} and ${plural(count - 1, 'other bot')} are at work. Updating restarts the app and stops them.`,
  },
  releaseNotes: {
    title: 'Updates',
    current: 'Current',
    earlier: (count) => `Earlier versions · ${count}`,
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    otherImprovements: 'Other improvements',
    enlarge: (alt) => `Enlarge: ${alt}`,
    shrink: 'Shrink',
  },
  limits: {
    title: 'Limits',
    intro:
      "The limits of a bot's work. A value is saved when you leave its field, and applies from the next reply or task.",
    saved: 'Saved',
    restoreDefaults: 'Restore defaults',
    hintEnd: '. ',
    range: (fallback, min, max) => `Default ${fallback}, from ${min} to ${max}`,
    groups: {
      chat: 'Chat',
      tasks: 'Background tasks',
      reading: 'Reading',
      memory: 'Memory and routines',
      attachments: 'Attachments and MCP',
    },
    fields: {
      chatSteps: {
        label: 'Steps per turn',
        unit: 'steps',
        hint: 'How many rounds of tools one reply may use before it stops',
      },
      modelSilenceSeconds: {
        label: 'Model silence timeout',
        unit: 'seconds',
        hint: 'A reply or task whose model sends nothing for this long ends as failed',
      },
      recentEntries: {
        label: 'Entries sent as they are',
        unit: 'items',
        hint: 'Older ones are summarized, once twice as many have piled up',
      },
      taskSteps: {
        label: 'Steps per task',
        unit: 'steps',
        hint: 'How many rounds of tools one task may use; past that it ends as failed',
      },
      runningTasks: {
        label: 'Running at once',
        unit: 'tasks',
        hint: 'The rest wait in a queue until earlier ones end',
      },
      taskTimeoutMinutes: {
        label: 'Task timeout',
        unit: 'min',
        hint: 'A task running longer is stopped and ends as failed',
      },
      commandTimeoutMinutes: {
        label: 'Command timeout',
        unit: 'min',
        hint: 'A command in a task running longer is stopped; the task goes on',
      },
      taskResultChars: {
        label: 'Conclusion length',
        unit: 'chars',
        hint: 'The rest is cut when it comes back to the chat; the bot can read it all with read_history',
      },
      endedTasksShown: {
        label: 'Ended tasks remembered',
        unit: 'tasks',
        hint: 'How many recently ended tasks the bot is told about in chat',
      },
      readWindowChars: {
        label: 'Per read',
        unit: 'chars',
        hint: 'How much of a file, web page or history one read returns; longer ones are read in parts',
      },
      searchPreviewChars: {
        label: 'Search result preview',
        unit: 'chars',
        hint: 'How much of each result a history search returns',
      },
      fileMegabytes: {
        label: 'File size',
        unit: 'MB',
        hint: 'Larger files are not read',
      },
      webMegabytes: {
        label: 'Web page size',
        unit: 'MB',
        hint: 'The rest is not downloaded',
      },
      webTimeoutSeconds: {
        label: 'Web page timeout',
        unit: 'sec',
        hint: 'A page that takes longer to open is given up',
      },
      maxFacts: {
        label: 'Memories',
        unit: 'items',
        hint: 'At most this many about you and as many per bot; a new one replaces the oldest',
      },
      maxRoutines: {
        label: 'Routines',
        unit: 'items',
        hint: 'At most this many per bot',
      },
      maxFlows: {
        label: 'Flows',
        unit: 'items',
        hint: 'At most this many per bot, all written into its system prompt',
      },
      attachmentsPerMessage: {
        label: 'Attachments per message',
        unit: 'files',
        hint: 'At most this many at once',
      },
      attachmentMegabytes: {
        label: 'Attachment size',
        unit: 'MB',
        hint: 'The limit for one attachment',
      },
      mcpConnectSeconds: {
        label: 'MCP connection timeout',
        unit: 'sec',
        hint: 'Applies from the next connection: save the MCP config or restart the app',
      },
    },
  },
}
