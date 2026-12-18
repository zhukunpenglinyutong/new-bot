import { APP_NAME } from '../../appIdentity'
import type { Strings } from '../../strings'

export const harness: Strings['harness'] = {
  unknownBot: (id) => `Unknown bot: ${id}`,
  noRunningTask: (id) => `No running task ${id}`,
  unknownTask: (id) => `No task with id ${id}`,
  askNotWaiting: 'This no longer waits on you',
  botNotDismissed: 'Let the bot go from the sidebar before deleting it for good',
  chat: {
    attachment: '(attachment)',
    stopRequested: (title) => `Sent a stop request to “${title}”. The chat reply is still queued.`,
    updateRecorded: (title) =>
      `New instructions saved for “${title}”. The task hasn't read them yet. The chat reply is still queued.`,
    traceTitle: 'Chat',
    quoteMissing: 'The message you are replying to is not in this chat',
    summaryFailed:
      'The model did not return a complete chat summary. Your history is intact. Try again or switch the main model.',
    noModel: 'Not set',
    outOfSteps: (maxSteps) =>
      `This turn used all ${maxSteps} steps before finishing, so the reply may be incomplete. Say “continue” to pick it up`,
  },
  modelErrors: {
    noKey: 'No API key is set yet',
    unreachable: (host) =>
      `Cannot reach the model service ${host}. Check the network; a model on this computer (Ollama, LM Studio…) has to be running first`,
    invalidKey: 'The API key is invalid; set it again',
    noBalance: 'The account balance is too low',
    unknown: 'Something went wrong; try again',
  },
  modelList: {
    invalidKey: 'The API key is invalid',
    noAccess: 'The API key has no access',
    noModelsPath: 'Wrong API address (no /models found)',
    tooManyRequests: 'Too many requests; wait a moment and try again',
    unreachable:
      'Cannot reach the API address. Check the network and the address; a service on this computer has to be running first',
    httpError: (status) => `The API returned an error (HTTP ${status})`,
    webPage: 'The address returned a web page, not an API. An OpenAI-compatible address usually ends in /v1',
  },
  brokenFinish: {
    interrupted:
      "The model's reply did not end normally: the API did not return a model reply, or the connection broke. Check the API address; an OpenAI-compatible one usually ends in /v1",
    error: 'The model failed before finishing its reply; try again',
    contentFilter: "The reply was blocked by the model's content filter",
    length:
      'The model hit the limit on how much it can write at once and was cut off before finishing. Have it write in several smaller parts',
  },
  modelSilent: (seconds: number) =>
    `The model sent nothing for ${seconds} seconds, so it was stopped. Try again, or switch models`,
  tasks: {
    revisionChanged: 'This task has new instructions. Review them before sending.',
    tooManyChanges: 'This task has too many updates. Check its progress before starting another task.',
    notDelivered: 'The task ended before the new instructions reached it. Check what was done before continuing.',
    changed: 'This tool call was cancelled. Read the new instructions before continuing.',
    noConclusion: 'The task ended without writing a conclusion',
    conclusionMissing: 'The full result is unavailable. The saved preview is shown below.',
    timedOut: 'Timed out: the task ran too long without finishing and was stopped',
    interrupted: 'The app quit while the task was running, so it was cut off before finishing',
    outOfSteps: (lastStatus) => `Out of steps before finishing${lastStatus ? `, stopped at “${lastStatus}”` : ''}`,
    resultClipped: (length, ref) =>
      ` (the conclusion has ${length} characters; open ${ref} with read_history for all of it, reading on as it says)`,
  },
  butler: {
    name: 'Platform butler',
    purpose:
      'Handles the user’s platform work: who is on the platform and their bots, how delegations are going, sending delegations, nudges. Delegations from colleagues arrive here too: it decides which bot runs them and waits for the user to click Start. A delegation to someone else always asks the user first.',
    greeting:
      'Hi, I am the platform butler, set up when the platform plugin was installed. Ask me who is online and their bots, how delegations are going, or to send one. Delegations from colleagues arrive here first.',
    upgraded:
      'The platform butler can do more now: ask who is online and their bots, or have it send a delegation (it checks with you first). Delegations from colleagues arrive here too.',
  },
  platformTools: {
    sent: (count) => `Sent (${count})`,
    received: (count) => `Received (${count})`,
    butlerHint: 'Nudges are limited: remind_delegation allows one per delegation per hour and errors beyond that',
    routingHint:
      'A received delegation that has not started is waiting for the user to click Start: its routing card is in this chat, nothing starts until a bot is picked and Start clicked; decline what cannot be done',
    directoryEmpty: 'Nobody in the directory matches',
    directoryHint:
      'Copy platformBotId into the toBotId of send_delegation as it is; a delegation to someone offline is delivered all the same and handled once they are back; the user is not in the directory',
    selfDelegation:
      'This is the user’s own card: a delegation goes to a colleague, not to yourself. To have one of the user’s own bots do something, start it locally instead of through the platform',
    confirmSend: (to: string, bot: string | null, title: string, instruction: string, hours: number | null) =>
      `Send a delegation to ${to}${bot ? `’s “${bot}”` : ''}:\nTitle: ${title}\nInstruction: ${instruction}\n${hours ? `Due: within ${hours} hours` : 'Due: no deadline'}\nThey receive it and start once it is sent. Send it?`,
    confirmSendNext:
      'Ask the user the confirmation with ask_user as it is (your suggested answer first); once they agree, call this tool again with the same arguments and confirmed=true, otherwise do not send',
    sentHint:
      'Progress and the conclusion arrive in the publishing bot’s chat and on the board under Sent; to nudge, use remind_delegation',
    confirm: (label, id, approve) =>
      `Confirm: ${label} — target ${id}, action ${approve ? 'approve/enable' : 'decline/disable'}. A management change; it runs once the admin clicks`,
    confirmNotice: (title) => `Confirm: broadcast the notice "${title}" to everyone. It goes out once the admin clicks`,
    confirmNext:
      'Ask the admin the confirmation with ask_user; once they answer, call this tool again with confirmed=true',
  },
  platform: {
    routing: 'The platform butler is routing',
    confirming: 'Waiting for the receiver to confirm',
    awaitingShort: 'waiting for the user',
    awaitingUser:
      'Your suggestion is noted. Auto-start is off on this computer: the task begins once the user clicks Start on the routing card. Tell the user who you suggest and why, and ask them to click',
    routingHold:
      'Nothing listed below runs before the user clicks Start: only advise. Do not do their work for the user, and do not start tasks for them',
    queued: 'Queued',
    started: 'Started',
    routingGone: 'This delegation has been routed already: no call to make',
    notInList: (botId) =>
      `${botId} is not among the candidates: give it to the recommended one, or another bot on the list`,
    uploadFailed: 'Uploading the result file to the platform failed: try again, or put the path into the conclusion',
    aborted: 'The receiver aborted this delegation',
    interrupted: 'The receiver’s app restarted and the delegation was cut off',
    botDeleted: 'The receiver deleted this bot',
    alreadyStarted: 'This delegation already started, so it cannot be declined; abort it from the board',
    alreadyDone: 'This delegation already has a conclusion and cannot change',
    uninstalled: 'The receiver removed the platform plugin, so the delegation was aborted',
    confirmTimeout:
      'The sender did not answer (timed out): finish what you can and write what was left undecided into the conclusion',
  },
  codingAgents: {
    started: (name) => `Handed to ${name}`,
    action: (name, action) => `${name}: ${action}`,
  },
  routineNotFound: (id) => `No routine with the id ${id}`,
  library: {
    outside: (path) => `The path is outside the library: ${path}`,
    missing: (path) => `The library has no such file: ${path}`,
    tooBig: (megabytes) => `Files over ${megabytes} MB can't be edited here, so this wasn't saved`,
  },
  mcp: {
    commandOrUrl: 'Each server needs either a command (a program on this computer) or a url (a remote address)',
    tooLong: 'The MCP config is too long',
    topLevel: 'top level',
    invalid: (where, reason) => `The MCP config has an error (${where}): ${reason}`,
    notJson: (reason) => `The MCP config is not valid JSON: ${reason}`,
    commandNotFound:
      'Command not found: check it is installed (npx needs Node.js), or write the command as a full path',
    nameTaken: (name) =>
      `There is already an MCP server named "${name}": remove it in connectors first, or give the new one another name`,
    unknownServer: (name) => `There is no MCP server named "${name}"`,
    brokenFile: (problem) => `The MCP config file cannot be read. Fix it first: ${problem}`,
    noServers: 'The config has no mcpServers; maybe only part of it was pasted',
    notRemote: 'Only remote MCP servers need a login',
    loginFailed: (reason) => `The login did not go through: ${reason}`,
    loginLost: 'What this login needed was lost; log in again',
    loginDone: `Logged in. Go back to ${APP_NAME}; you can close this page.`,
    loginFailedPage: `The login did not go through. Go back to ${APP_NAME} and try again.`,
    loginRefused: (reason) => `The server did not let you log in${reason ? `: ${reason}` : ''}`,
    loginTimedOut: 'The login was not finished within 5 minutes',
    loginCancelled: 'The login was cancelled',
    badLoginPage: 'The login page the server gave is not a web address',
    noKeychain: 'The system keychain is unavailable, so the login cannot be kept',
  },
  store: {
    mainBotDuty:
      "The user's main bot and chief of staff. Given a job, first check whether a dedicated bot fits it and hand the work to the one whose job matches; when none fits, I start a task for it myself.",
    chatOnly: 'Only messages in the chat can be deleted',
    notDataFile: (name) => `Not a ${APP_NAME} data file: ${name}`,
    newerVersion: `The data comes from a newer version of ${APP_NAME}; update the app first`,
  },
  duty: {
    offerGone: 'This duty card is gone',
    answered: 'This duty card has already been answered',
    replaced: 'A newer duty card replaced this one; see the latest',
    outdated: 'The duty changed after this card: ask the bot for a new one based on the current duty',
    reviewName: 'Weekly review',
    greeting: (name, purpose) =>
      [
        `I'm ${name}, just joined. Before I start, let's settle my duty: I'll work by it, and you can judge my work by it.`,
        purpose ? `All I know so far: "${purpose}".` : '',
        'First question: **what would you like me to take care of?** Just tell me what you want me to do day to day.',
      ]
        .filter(Boolean)
        .join('\n\n'),
  },
  miniApps: {
    notFound: (id) => `No mini app with the id ${id}`,
    dataTooLarge: (max) => `The data is too large: at most ${max} characters`,
    restored: (version) => `Restored to v${version}`,
    noVersion: (name, version) => `“${name}” has no v${version}`,
    pageMissing: (name, version) => `The page file of “${name}” v${version} is missing`,
  },
  skills: {
    notFound: (name) => `No skill named ${name}`,
    offerGone:
      'This install card has expired (after 30 minutes, or when the app restarts): ask the bot to read the skill again',
    uploadGone: 'This install card has expired (after 30 minutes, or when the app restarts): upload the skill again',
    fileGone: (file) => `The skill has no file ${file}`,
    full: (max, room) =>
      `A bot can have at most ${max} skills, so ${room} more fit: tick fewer, or remove ones it no longer uses`,
    noSkill: 'No skill here: there is no SKILL.md',
    tooManySkills: (count, max) =>
      `There are ${count} skills here, and a card holds at most ${max}: pick one of their folders instead`,
    tooLargeTogether: (max) => `The skills here add up to more than ${max} MB: pick one of their folders instead`,
    noneInstallable: (skipped) =>
      `None of the skills here can be installed:\n${skipped.map(({ folder, reason }) => `- ${folder}: ${reason}`).join('\n')}`,
    folderMissing: (folder) => `Folder not found: ${folder}`,
    folderTooBig: (folder) => `${folder} holds too many files to be a skill folder: pick the skill folder itself`,
    noSkillFile: 'The folder has no SKILL.md: a skill folder needs one at its top',
    badName: (name) =>
      `The skill name “${name}” is not valid: use lowercase letters, digits and dashes, at most 64 characters`,
    noDescription: 'SKILL.md has no description at its top: it should say when to use the skill',
    sameFile: (one, other) => `The skill has two files whose names differ only in case: ${one} and ${other}`,
    unsafePath: (file) => `The skill has an unsafe file path: ${file}`,
    tooManyFiles: (count, max) => `Too many files (${count}): a skill can have at most ${max}`,
    tooLarge: (megabytes, max) => `Too large (${megabytes} MB): a skill can be at most ${max} MB`,
    archiveTooLarge: (max) => `The archive is larger than ${max} MB`,
    archiveUnpacksTooLarge: (max) => `The archive unpacks to more than ${max} MB`,
    archiveBroken: 'The archive is damaged, or not a .zip',
    archiveEncrypted: 'The archive is password-protected: use one without a password',
    archiveUnsupported:
      'The archive uses a format or compression this app cannot read: make a regular .zip and try again',
  },
  onboarding: {
    alreadyDone: 'The onboarding is already done',
    secretaryDuty:
      'Handles the schedule and the small stuff: sorts the to-dos, sets priorities, plans each day and sets the reminders the user asks for',
    address: (address) => `The user wants to be called “${address}”`,
    hello: (address, bossName) => `${address ? `Hi ${address}` : 'Hi'}, I'm ${bossName}, your chief of staff.`,
    hired: (bots) =>
      `I've hired ${bots} for you; they're on the left. Tell me what you need and I'll hand it out. To talk to one of them alone, just open it.`,
    noModel: "I'm not connected to a model yet, so I can't reply for now: add an API key in Settings.",
    tryThese: 'Want to try one of these first?',
    list: (names) => `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`,
  },
}
