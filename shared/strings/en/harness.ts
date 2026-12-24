import { APP_NAME } from '../../appIdentity'
import type { Strings } from '../../strings'

export const harness: Strings['harness'] = {
  unknownBot: (id) => `Unknown bot: ${id}`,
  customPromptTooLong: (limit) => `The custom prompt can contain up to ${limit} characters.`,
  noRunningTask: (id) => `No running task ${id}`,
  unknownTask: (id) => `No task with id ${id}`,
  askNotWaiting: 'This no longer waits on you',
  botNotDismissed: 'Let the bot go from the sidebar before deleting it for good',
  collaboration: {
    receipt:
      'Check the handoff records in Activity on your computer. Pending items need your approval before they take effect.',
    invalid: 'The original request is unavailable, was superseded, or a bot has left. Check and request again.',
    stale: 'This request has changed. Check the latest record.',
    interrupted: 'The app closed during drafting. Neither flow changed. Please request again.',
    missing:
      'No confirmation card was created. Check the bot, flow name or trigger in the activity panel and try again.',
    incomplete: 'You marked the task incomplete. Check what has run before arranging more work.',
    changed: 'The requesting bot’s flow has changed. Neither flow was updated. Please request again.',
  },
  chat: {
    attachment: '(attachment)',
    stopRequested: (title) => `Sent a stop request to “${title}”. The chat reply is still queued.`,
    updateRecorded: (title) =>
      `New instructions saved for “${title}”. The task hasn't read them yet. The chat reply is still queued.`,
    traceTitle: 'Chat',
    quoteMissing: 'The message you are replying to is not in this chat',
    reviewBusy: 'These reports are already being reviewed. Please wait.',
    reviewFailed: 'The model returned an incomplete review. Reports are still visible. Try again.',
    reviewUnavailable: 'These reports changed or were already reviewed. Reopen the chat to see them.',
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
    protocolMismatch: (name) => `This service requires ${name}. Change the API protocol in Settings → Model services.`,
    invalidResponse: 'The model service returned an unexpected response. Check the API address and protocol.',
    checkEndpoint: (status) =>
      `Check the API address, protocol and model ID in Settings → Model services (HTTP ${status}).`,
    unknown: 'Something went wrong; try again',
  },
  modelList: {
    superseded: 'A newer model choice replaced this change.',
    missingAccount: (id, accounts) =>
      `No account with ID ${id}. Connected accounts: ${accounts.map((account) => `${account.name} (${account.id})`).join(', ') || 'none'}. Add an account in Settings → Model Services.`,
    missingModel: (id, model, available) =>
      `Account ${id} does not offer ${model}. Available models: ${available.join(', ') || 'none'}.`,
    invalidKey: 'The API key is invalid. Check that the key matches the API address.',
    noAccess: 'The API key has no access',
    noModelsPath: 'Wrong API address (no /models found)',
    tooManyRequests: 'Too many requests; wait a moment and try again',
    unreachable:
      'Cannot reach the API address. Check the network and the address; a service on this computer has to be running first',
    httpError: (status) => `The API returned an error (HTTP ${status})`,
    webPage: 'The address returned a web page, not an API. An OpenAI-compatible address usually ends in /v1',
  },
  webSearch: {
    invalidKey: 'The search API key is invalid. Check that the key matches the endpoint.',
    noBalance: 'Your search account balance is too low. Add funds and try again.',
    noAccess: 'This API key does not have search access. Check your account settings.',
    notFound: 'Search endpoint not found. Check the full endpoint URL.',
    tooManyRequests: 'Too many searches. Please try again later.',
    quotaExceeded: 'Search quota reached. Check your account usage limits.',
    httpError: (status) => `The search service returned an error (HTTP ${status}).`,
    unreachable: 'Cannot reach the search service. Check your network and endpoint URL.',
    timeout: 'The search service timed out. Please try again later.',
    invalidResponse: 'The search service returned unexpected data. Check the endpoint URL.',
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
  followUps: {
    sourceMissing: 'The original message was deleted or a bot left the team. This follow-up did not run.',
    taskMissing: 'The linked task is unavailable. Check it before scheduling again.',
    reviewMissing:
      'The bot that requested the previous task was deleted before its result was confirmed. Check the result before scheduling again.',
    taskFailed: 'The previous task did not finish successfully. This follow-up did not run.',
    releaseError: 'Could not check the GitHub release. Will retry automatically.',
  },
  tasks: {
    revisionChanged: 'This task has new instructions. Review them before sending.',
    tooManyChanges: 'This task has too many updates. Check its progress before starting another task.',
    notDelivered: 'The task ended before the new instructions reached it. Check what was done before continuing.',
    changed: 'This tool call was cancelled. Read the new instructions before continuing.',
    noConclusion: 'The task ended without writing a conclusion',
    conclusionMissing: 'The full result is unavailable. The saved preview is shown below.',
    quitting: 'The app is quitting and cannot start another task.',
    stopFailed: 'Could not confirm the command stopped. Check for running processes.',
    timedOut: 'Timed out: the task ran too long without finishing and was stopped',
    interrupted: 'The app quit while the task was running, so it was cut off before finishing',
    outOfSteps: (lastStatus) => `Out of steps before finishing${lastStatus ? `, stopped at “${lastStatus}”` : ''}`,
    resultClipped: (length, ref) =>
      ` (the conclusion has ${length} characters; open ${ref} with read_history for all of it, reading on as it says)`,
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
    workingDirectory: 'Cannot open the MCP working directory. Check cwd and its permissions.',
    multiline:
      'MCP commands and arguments on Windows must be single lines. Save the script in a file and pass its path.',
    disconnected: 'The MCP server closed during connection. Check its arguments and configuration.',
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
    noProposal:
      'The bot couldn’t create a duty card. Try “Plan its duty” again or tell it one thing you want it to handle regularly.',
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
  flowChange: {
    unmatched: 'Could not identify a single flow. Check the recipient’s flow name and responsibilities.',
    invalid: 'The proposed flow change is incomplete. Request a new draft.',
    unchanged: 'The draft matches the existing flow. Review the current steps.',
    outdated: 'The recipient’s flow has changed. Request a new draft based on the latest flow.',
    notSaved: 'Could not verify the saved flow. The change was rolled back. Try again.',
    tooLong: (limit) => `The flows exceed ${limit} characters in total. Shorten or remove unused flows.`,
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
