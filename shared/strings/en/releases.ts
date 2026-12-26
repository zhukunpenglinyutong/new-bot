import { APP_NAME, LEGACY_NAME } from '../../appIdentity'
import type { Strings } from '../../strings'

export const releases: Strings['releases'] = {
  versions: {
    '1.0.3': {
      title: 'Bot handoffs and follow-ups',
      others: [
        'When you type a decision in chat, the bot can close the corresponding question. Choose “Reopen options” to bring it back. When a bot revises the choices, the old question shows “Replaced with new options”',
        'Delete a mini app directly from Library → Mini apps on desktop. Confirming deletes all its versions and data',
        'After a restore or data import, follow-ups waiting for a trigger need your approval again to avoid running twice. Restarting the app or moving the data folder keeps your approvals',
        'If moving the data folder, importing or exporting fails, the error appears below the relevant buttons',
        'A slim scrollbar helps you find your place in long chats',
        `Choose Website in Settings → Community & feedback to open the ${APP_NAME} website in your browser`,
      ],
    },
    '1.0.2': {
      title: 'More model APIs and file previews',
      others: [
        'With official URLs, new OpenAI accounts default to Responses and new Anthropic accounts default to Messages. Existing accounts keep using Chat Completions',
        'Choose Test connection in a model account, pick a model and confirm to send one test message. Your provider may charge for it. The test leaves out your chat history and keeps your main model unchanged',
        'When you edit the custom endpoint your main model uses, the app asks before clearing your selection if the model is missing from the new list. You can then choose a new main model',
        'If a provider reports an incorrect API path or protocol for a model you picked for a chat or task, the app prompts you to check your settings and no longer switches to the main model',
        'The Web search menu now has distinct icons for DeepSeek built-in search, Tavily and turning search off',
        'File links in chat now recognize Windows paths. When you switch files in the library, a save that finishes on the previous file no longer clears your current draft',
      ],
    },
    '1.0.1': {
      title: 'Bot settings, archives and Tavily',
      others: [
        'During setup, change the Base URL on the Connect a model screen to use an OpenAI-compatible service and choose your main model. Changing the URL clears any API key you just typed',
        `Check your usage replaces the theme step in the guide. If you already completed that step, you keep your progress. Starring ${APP_NAME} on GitHub is optional and doesn’t affect graduation`,
        'Open Settings → Community & feedback to follow us on WeChat or report and track issues on GitHub',
        'If you press Esc or click outside a dialog while setting up a model account, Tavily or a connector, reopen the same form on that settings page to pick up where you left off',
        'When you drag to select text in a dialog, releasing the mouse outside it keeps the dialog open',
        'A task shows Stopped once the commands and coding agents it started have exited. If the app can’t confirm they’ve stopped, it asks you to check for running processes',
        'On Windows, background tasks use Git Bash for commands when available and fall back to cmd. Fixed split version histories for the same library file and clarified why local MCP connections fail',
        'Fixed an issue that caused background tasks to fail at startup when some models rejected the format of tool parameters',
        'If you replace an API key and the new key can’t access your main model, the app clears that selection',
      ],
    },
    '1.0.0': {
      title: `${APP_NAME}’s first stable release`,
      others: [
        `${LEGACY_NAME} is now ${APP_NAME}. When you upgrade, the app copies data from the old default folder to the new one, verifies the copy and keeps the original. If both folders contain data, you choose which one to open`,
        'You can upgrade directly from the beta and restore older backups. After upgrading, you’ll only get updates for stable releases',
        'Send “Stop” or “Do not write files” on its own in the chat that started a task. When it’s clear which task you mean, the bot prioritizes the request. Changing or stopping a task from another chat requires your confirmation',
        'Stop a running or queued task from its card in chat. Click a completed or failed task to read the full result, even offline',
        'Pending questions stay open when you change the subject. Use the reply arrow to write your own answer, or type an option. If it matches just one question, your reply automatically quotes it',
        'Messages still queued when you quit return to their chats marked as unsent, with attachments and quotes intact. You decide whether to resend them',
        'Click a PDF in the desktop library to preview it',
        'Press and drag a section heading to reorder the sidebar. The search box no longer has an Asleep filter. Hover over a bot to see how long it’s been asleep',
      ],
    },
    '1.0.0-beta.8': {
      title: 'Chat search and clearer reports',
      others: [
        'Delete a message on your computer or a paired device and the chat and sidebar update on your other connected devices. Bots no longer see the deleted message in quotes or chat summaries',
        'If you quit after a task finishes but before its result reaches the chat, the app delivers the result once when you reopen it',
        'You can no longer approve an ignored card, a duty card that a newer one replaced, or an expired skill card. If a skill update fails to save, the app restores the previous files',
        'If a file changes during backup, the app asks you to retry after the file finishes saving. The previous backup stays available. If a restore fails to replace your data, the app tries to put the original data back and tells you where to find it if that fails',
        'Sidebar status and skill usage counts load faster. Dragging or holding Shift to select a range of messages is smoother in long chats',
        'New or resumed routines wait for the next scheduled time and skip past runs',
        'If the app can’t save a change to your local connectors, it keeps your previous choices. A settings file that can’t be read no longer enables every coding agent',
      ],
    },
    '1.0.0-beta.7': {
      title: 'Duties with OKR mode, and a getting-started guide',
      others: [
        'While a bot has something waiting on you or tasks running, the island hides its name and level, gives its one line of text to what needs you first (decisions before tasks) and folds the rest into a small mark; clicking it opens the one thing at once, or expands into a list with Your call items first. A bot’s duty card in its own chat no longer repeats its name',
        'Fixed coding agents and CLI connectors all showing as not installed on Windows, where the system names the path variable Path',
        'In Settings · Devices, virtual network adapters from VMware, WSL, VirtualBox, Parallels and Docker now rank below the Wi-Fi address, so scanning the code no longer points phones at a virtual subnet',
        'Dropped the read-only Who can use block from the connector details dialog; tell the main bot in chat which bot gets which MCP servers',
      ],
    },
    '1.0.0-beta.6': {
      title: 'Coding agents and more connectors',
      others: [
        'Several images sent in one message stack into one card that says how many; in the preview, page through them with ← →, the side buttons or the thumbnails below',
        'With the message box empty, ↑ brings back what you sent to this bot and ↓ goes forward again, so you can edit and resend; only the text comes back, not attachments or quotes',
        'Activity in the panel lists recently ended tasks without debug mode. With several tasks going, the island shows how many are running, queued and silent',
        'The Updates page opens only the newest version and folds the earlier ones, with Expand all to open them; Check for updates moved beside the title',
        'Dragging the sidebar, typing and streamed replies redraw only what changed, so long chats stay smooth',
        'Compatible accounts read more shapes of model lists (such as services that list models by slug), and one malformed entry is skipped instead of losing the whole list',
        'Connecting a NAS over WebDAV with its web admin address now says so on the spot instead of failing later with 405. When the top folder takes no new folder, the existing ones are listed to put it in; UGREEN defaults to home/NengyongBot and tells you where to find its WebDAV port',
        'The Nengyong Key page is out of Settings until it launches',
      ],
    },
    '1.0.0-beta.5': {
      title: 'Daily automatic backups',
      others: [
        "Every chat turn now hits the model API's cache: the time and the task list, which change every turn, moved to the end, so the unchanged part before them is billed at the lower cached price",
        'Updating on Windows no longer deletes folders you put in the install folder. The data folder and exported backups can no longer go in there, and a data folder already in there moves next to the install folder at launch, telling you where it went',
      ],
    },
    '1.0.0-beta.4': {
      title: 'A duty for every bot',
      others: [
        'A bot starts a task before saying it did. Every task it starts leaves a line in the chat where it started (Started task “…”), so a promise with no line under it shows at a glance',
        "A background task that ends without a real conclusion (only an opening line such as “let me look first”, or just “…”), or is cut off by the model's output limit, now fails instead of showing as done; long documents are written to a file in parts",
        'Background tasks cut off by quitting the app are reported to the chat that started them as failed at the next launch. A chat reply that runs out of steps before the work is done tells you so',
        'Letting a bot go no longer deletes it: it sits in Settings · Bot recycle bin for 7 days, where you can restore it into its old section or delete it for good. With your OK the main bot can let bots go too, and it can make sections and move bots between them',
        "MCP servers are handed out bot by bot: tell the main bot which bot gets which servers, and that bot's tasks get only those servers' tools. New bots start with none; existing bots and the main bot keep all of them",
        'Unread replies show as a count on the app icon, and a reply from the open bot counts as unread while the window is in the background',
        "The panel's Abilities tab is now Core, holding the duty, flows and skills",
        'Entries for things not built yet are gone: Share in the panel, the CLI tools tab in Settings · Tools, and image and video generation in Model services',
        'The Windows app icon fills its square edge to edge. The level-up card shows the real starting level, a failed account disconnect says why, and going back to the bot list on a phone keeps your drafts',
      ],
    },
    '1.0.0-beta.3': {
      title: 'Skills for your bots',
      others: [
        'While a bot replies, the send button becomes a stop button. Stopping keeps what it wrote so far, and queued messages go next. Paired phones and tablets can stop replies too',
        'When the model sends nothing for 5 minutes, the reply or task stops and says why instead of waiting forever. In debug mode, change it under Model silence timeout in Settings · Limits',
        'The theme can now follow the system, switching between light and dark with it',
        "The panel's Flows tab is now Abilities, holding both flows and skills; the badge counts abilities instead of flows",
      ],
    },
    '1.0.0-beta.2': {
      title: 'New avatars, new outfits',
      others: [
        `Only one copy of ${APP_NAME} can open an app folder at a time. A second one says so and quits, so the background tasks of the first are not taken as interrupted and their results still come back`,
        'One command in a background task runs for at most 5 minutes; past that the command is stopped and the task carries on. In debug mode, change it under Command timeout in Settings · Limits',
        'Stopping a task from the panel just as it ends no longer shows an error',
      ],
    },
    '1.0.0-beta.1': {
      title: 'Open source: the first public beta',
      others: [
        'Open source on GitHub. The installed app checks for a new version at every launch, downloads it in the background and installs it when you quit',
        'The interface comes in Simplified Chinese and English. It follows your system language; switch it under Language in Settings · General',
        'Background tasks can run commands, with the library as the working directory, and use the local and remote MCP servers you connect under Settings · Tools',
        'The Usage page sums the last 30 days of tokens by day, bot, source and model, estimates the cost from unit prices, and can count in CNY, USD, tokens or runs',
        'Every bot earns experience and levels up: chatting, saving a new flow and finishing a task by a flow all count, up to Lv.99. Open the island and click the level badge for the details',
        'Type @ in the message box to mention another bot; press and hold a message to select several, then delete them, copy them or turn them into a share image',
        'Closing the window keeps the app in the tray, and background tasks keep running',
        'The data directory can be moved, and Settings · Data exports a full backup and imports it back',
      ],
    },
  },
  highlights: {
    flowChange: {
      title: 'Hand recurring work to another bot',
      text: 'Name the bot in chat and describe the change. Try “Update Release helper’s flow to include resolved issues in every set of release notes.” Review the changes to existing flows on desktop. If both bots need to update their flows, your approval saves both changes together.',
      alt: 'The Release helper approval card highlights a new step to list resolved issues in the release notes',
    },
    followUp: {
      title: 'Schedule a one-time follow-up',
      text: 'Pick a time, wait for a task to report back, or specify a stable release tag in a public GitHub repository. Once you approve, the desktop app checks while running and catches up on restart. Open Activity on the bot that requested the follow-up to cancel it while waiting or verify the result afterward.',
      alt: 'A follow-up card asks for approval to check issues once demo/example publishes the stable release v1.0.3',
    },
    modelSearch: {
      title: 'Search for a main model',
      text: 'Open Settings → Model services → Main model and search by model or provider across all connected accounts. Filter by account on the left. Use ↑ and ↓ to move through the results and press Enter to select.',
      alt: 'Searching for flash shows six results from DeepSeek and Gemini, with deepseek-flash selected',
    },
    modelProtocols: {
      title: 'Use Responses or Messages',
      text: 'Under Model services → Add account → Custom endpoint, choose Chat Completions, Responses or Messages. Paste the full request URL to select the matching protocol automatically. If the provider doesn’t list its models, you can enter a model ID manually.',
      alt: 'The custom endpoint menu shows all three protocols and their request paths, with Responses selected',
    },
    chatFiles: {
      title: 'Open files and images in chat',
      text: 'On desktop, click a library file link in a reply or task result to open it, or right-click to copy its path. Click an image thumbnail to see it full size. For images outside the library, click “Choose a local image” and select the file. The preview stays on this computer. The image won’t be sent to the bot or saved to the library.',
      alt: 'A bot reply shows a thumbnail of the desk illustration and a menu with Open file and Copy path for bot-desk.md',
    },
    botCustomization: {
      title: 'Custom prompts and models',
      text: 'Right-click a bot in the desktop sidebar and choose Customize. Try “When comparing options, recommend one first, then explain why.” Your prompt applies only to chat, starting with the next reply. You can also pick separate models for chat and background tasks or switch either back to the main model.',
      alt: 'The custom prompt asks for a recommendation followed by a table of costs, time and risks. Chat uses deepseek-flash and background tasks use deepseek-pro',
    },
    archive: {
      title: 'Archive bots you use less often',
      text: 'Right-click a bot on your computer and choose Archive. The Archive section starts collapsed on desktop and mobile. You can still chat with the bot and search past messages, and its routines keep running. Choose Unarchive to return the bot to its original section, or to Other if that section is gone.',
      alt: 'Archive is highlighted in the Fitness coach menu. The expanded Archive section contains Content and Idea box',
    },
    tavily: {
      title: 'Search the web with Tavily',
      text: 'In Settings → Model services → Web search, choose Tavily, use DeepSeek built-in search or turn search off without changing your main model. Tavily needs its own API key. For a compatible service, open Custom API address and enter the full search URL. The app sends your key to that custom URL and runs one test search, which may incur a charge.',
      alt: 'The Web search menu shows DeepSeek built-in search selected, with options to connect Tavily or turn off web search',
    },
    fontSize: {
      title: 'Change the text size in chats and menus',
      text: 'Under Settings → General → Appearance, choose Small, Default, Large or Extra large. The change applies immediately to chats and the rest of the app on this computer. Phones and tablets keep the default size.',
      alt: 'In General settings, Font size is set to Large under Appearance',
    },
    taskAmendment: {
      title: 'Update a task while it runs',
      text: 'Open a task on your computer and choose “Update” to add instructions like “Just list the risks and leave the code alone for now.” The bot reads them at the next step. Commands already running will continue.',
      alt: 'The review of PR #491 in chat, with new instructions in the task panel to list risks and leave the code alone for now',
    },
    unchangedReports: {
      title: 'One line for unchanged reports',
      text: 'When a routine finds no changes on two or more consecutive runs, those reports share one line in chat. New developments still get their own message. Click the line to read each report. The group also opens when you jump to a search result or select messages. For some older reports, open the task result on your computer to ask the main model whether to fold them. This uses tokens.',
      alt: 'Four GitHub checks from 9 to 10:30 show no changes on one line. The new issue found at 11 appears separately below',
    },
    dutyDraft: {
      title: 'Draft a duty from past work',
      text: 'In Core, open Duty and choose “Plan its duty”. The bot draws on past chats and work to suggest what it should handle and what to leave to you. The duty takes effect when you choose “Agree”. Your chat draft stays intact.',
      alt: 'GitHub daily proposes summarizing repository activity and sorting new issues, leaving replies to you',
    },
    miniAppLibrary: {
      title: 'Find mini apps alongside files',
      text: 'Open the Library in the panel and choose “All” to see files and mini apps together, most recently updated first. Choose “Mini apps” to see just the apps with previews and version numbers.',
      alt: 'A daily ops report in chat alongside previews and version numbers for Revenue and Daily ops report in the library',
    },
    chatSearch: {
      title: 'Find a message and jump back to it',
      text: 'Press ⌘F or Ctrl+F to search bot names, your messages and bot replies from the sidebar. ⌥F and Alt+F work too. Chat results are grouped by bot. Open a match to jump to the original message with your search terms highlighted. Once you open a result, the search appears under Recent. You can revisit the last eight searches, remove one or clear them all.',
      alt: 'Sidebar results for “sync” across four bots, with the matching word highlighted in the original GitHub daily report',
    },
    routineReports: {
      title: 'See what changed and what needs follow-up',
      text: 'Daily and weekly reports open with a short summary of what changed and why, followed by what needs your attention. If a mini app or file already holds the details, open it from the link at the end. Numeric columns align to the right for easier comparison. In routine reports with a mini app, click to expand tables longer than four rows. You can also ask the bot for the full details in chat.',
      alt: 'A weekly report shows revenue growth and two follow-ups above a collapsed five-row table and a link to the revenue mini app',
    },
    compactSidebar: {
      title: 'Idle bots take up just one line',
      text: 'Idle and sleeping bots fit on one line in the sidebar. A second line appears when a bot is replying, running a task, queued or waiting for your decision, or when a task fails. Hover over a bot to see task progress, what went wrong or when its routines run next.',
      alt: 'Idle bots on single lines in the sidebar, with a task under the release assistant’s name and a hover card showing its current step and upcoming routines',
    },
    okr: {
      title: 'Duties and OKR mode: everyday rules in the duty, cycle goals when you want them',
      text: "A duty is now how a bot works day to day: one line on why it is here, up to 6 things it does (when, what, and how it counts), and what is not its job and whose it is (showing that bot's avatar and name when it belongs to another bot). Objectives and key results move into OKR mode, a global switch under Settings · General · Developer with a ? guide beside it; bots that already had objectives migrate to this quarter's OKR with the switch on, and everyone else starts with it off. While on, Core · Duty in the panel adds an OKR card below the duty card, and both open one dialog: switch on the left between the duty, the OKR overview and each KR; the overview shows overall progress, today's line and four states (On track, At risk, Behind and Met), and each KR lists how it counts, where the data comes from, your part and every progress report. Cycles default to the quarter, or a month or any span from 2 weeks to half a year set in chat, and the panel prompts for the next cycle once one ends. Turning OKR mode off keeps the OKRs and reports and pauses weekly reviews until you turn it back on.",
      alt: "On the left, the duty card and OKR card under Core · Duty in the panel; on the right, the duty dialog showing what the bot does and what is not its job above, and the 2026 Q4 OKR overview below with overall progress, today's marker, each objective's KRs and the weekly review",
    },
    guide: {
      title: 'Getting started: 7 small tasks to learn the ropes, and a grad cap at the end',
      text: "The main bot's page now has Chat | Getting started tabs at the top left, with a count under its pinned avatar in the sidebar. Getting started is a checklist of 7 small tasks: say hi to the main bot, tap the island, hire a life assistant, make a section, set a water reminder, visit all four tabs of the panel and change the theme in settings—each counted only when you actually do it. Open a task and click Show me to jump back and follow a blue ring and black hint step by step, even above open dialogs. Finishing each task brings a celebration card and confetti at the top of the chat; finishing all 7 brings a graduation card that folds away the tab and unlocks a grad cap outfit for the main bot. Existing users who have not graduated yet see it too.",
      alt: "The Getting started checklist on the main bot's page, with 2 done and Hire a life assistant unfolded showing its steps and Show me; at the bottom right, the graduation card after all 7 are done, gifting the main bot a grad cap",
    },
    abilities: {
      title: 'Flows and skills in a dialog: pick on the left, read and manage on the right',
      text: "Click a flow or skill under Core in the panel, a flow or skill link in a reply, or Follows … on a task or routine, and it opens over the app in a dialog like the library's: the list on the left, the one you picked on the right. A flow shows when to use it, its steps, what to watch out for and its recent runs—each opening the task live view—with Change in chat and Use in chat at the top right. A skill groups the list by collection on the left (and by bot first on the main bot), switches on the right between About (when to use it, the full SKILL.md, its scripts and how often it ran) and Files, and can be removed right there once confirmed. On a phone it rises as a sheet over the panel sheet and closes when dragged down by its handle.",
      alt: "Top left, the release bot's flows dialog listing two flows on the left and showing the steps, cautions and recent runs of Pre-merge check on the right; bottom right, every bot's skills dialog showing the pdf skill's instructions and scripts",
    },
    asleep: {
      title: 'Bots quiet for 3 days fall asleep in the sidebar',
      text: 'A bot whose chat has had no new entry for 3 days falls asleep in the sidebar: its avatar closes its eyes, fades and breathes with a drifting z, and the line under its name says how many days it has been quiet (or how long ago it was made if never used). The main bot, bots with a routine on, and bots replying, running a task or waiting on you never sleep. Opening its chat does not wake it—the message box says Say something to wake it…—and once a new entry lands, the island says Awake. A gray z count in the search box filters down to sleeping bots, with a Let go… button on hover.',
      alt: 'In the sidebar, Family ledger has its eyes closed with a drifting z and says Quiet for 5 days, with a hover card noting that opening the chat will not wake it and a gray z 1 filter in the search box',
    },
    codingAgent: {
      title: 'Coding agents: hand over the coding, watch it in the task live view',
      text: "Add the coding agents installed on this computer in Settings · Connectors: Claude Code, Codex, Gemini CLI, OpenCode, Kimi Code, CodeBuddy, Pi, Oh My Pi and Antigravity. From then on, when a bot's background task needs code written, a bug fixed or tests run, it hands the work to one of them, which works in the folder you gave without asking you to confirm each step. Click a task's card in the chat or a task under Activity in the panel to open its live view: who is working, on which model, in which folder and for how long, and step by step what it read, changed and ran; you can also switch to a read-only terminal for its raw output. After 2 minutes with no output it tells you the task may be stuck, and you can wait or stop it; stopping ends every process it started. Click Go on under a finished or stopped task, and the next task picks up in the same session.",
      alt: 'A task handed to Claude Code in the chat (Can PR #491 be merged); on the right its live view in the panel, with the model, folder and running time and, step by step, the commands it ran, the files it read and what it said; in the middle the raw output in the read-only terminal',
    },
    connectors: {
      title: 'Connectors: everything bots can use, added in one place',
      text: "Tools in Settings is now Connectors. Add connector opens a directory grouped into coding, design, docs, browser and dev, and you can search it: Figma, Notion, Linear, GitHub, Canva, Playwright, Chrome DevTools, Supabase, Sentry, CC GUI… Click one to see what it lets a bot do and how it connects, then add it; one that needs a login opens your browser to authorize, and the login is kept encrypted on this computer. For anything not in the directory, Add MCP takes an address, a command, or the whole JSON from the MCP server's instructions. If you use ego lite, add it and every bot's background tasks can open pages, click buttons and pull data in your ego lite. Click an added connector to see its tools and which bots use it, reconnect it or remove it.",
      alt: 'Settings · Connectors: Claude Code, Codex, Playwright and a Notion not yet logged in, tagged CLI or MCP, beside the Add connector directory grouped into design, docs and browser',
    },
    library: {
      title: "Library: read and edit a bot's files in the app",
      text: "Click a file under Library in the panel, or a file link in a reply, and it opens in the app: the bot's files on the left, and on the right a preview of Markdown, JSON, CSV tables, images and web pages (in a sandbox with no network), or the source to edit directly. After you save, the bot knows what you changed on its next turn; if the bot changed the file while you were editing, you first see what it changed and then decide whose to keep. Version history lists every version by the bot and by you, shows what each one changed, and can restore any of them. Select a passage and click Ask it to change this: the passage goes into the message box with the file name and line numbers, ready for you to say what you want.",
      alt: "The library dialog: the bot's files on the left and a sync plan draft previewed on the right; with a paragraph and a table selected, Ask it to change this appears below",
    },
    backup: {
      title: 'Automatic backups: one a day, on this computer and in the cloud',
      text: 'Settings · Data now backs up automatically: once a day the database, library and skills are saved on this computer, and at the same time to the cloud if you like: WebDAV drives and NAS such as Jianguoyun, Synology, QNAP, UGREEN, ZSpace and fnOS, or Alibaba Cloud OSS, Tencent Cloud COS and Volcengine TOS. Unchanged files are stored only once, and before anything goes to the cloud it is encrypted on this computer with your backup password, so the cloud holds only data it cannot read. Each computer keeps its last 7 days, and several computers backing up to the same place do not overwrite each other. If backups fail 3 days in a row a notification tells you, and Back up now works any time. To go back to a day, click Restore from a backup and pick one; your current data is kept under a new name. On a new computer, connect the same place and enter the backup password to restore. Model accounts and keys are not in the backup.',
      alt: 'Automatic backups in Settings · Data: this computer and Jianguoyun both backed up yesterday; restoring picks a backup by day; adding a cloud backup offers drives, NAS and object storage',
    },
    duty: {
      title: 'Duty: what a bot must achieve, and how you check it',
      text: 'Every bot has a duty, written like OKRs: one line on why it is here, up to 3 objectives with 1–4 key results each (a number, a time window and where the number comes from), and what is not its job. A new bot first asks you what result you want, works it out with you step by step and shows you a duty card; nothing counts until you click Agree, and each agreement is a new version. From then on it works by its duty and reports progress, and Core · Duty in the panel shows which key results are met. Turn on Weekly review and every Monday at 9:00 it checks each key result and brings you a new card when something should change.',
      alt: 'Core · Duty in the panel: why the bot is here, two objectives with their key results and progress, the weekly review on, and what is not its job',
    },
    decisions: {
      title: 'What waits on you now sits on the island',
      text: "Questions a bot asks you, duty cards and skill cards all wait on the island: after the bot's name it says how many are waiting on you. Open it to see one at a time and page through them at the top right, or with ← →. Answer a question with a click; for a card, click Take a look to see it in full before you decide. Click Ignore to stop it waiting without waking the bot, and undo within 4 seconds; or just type your reply. When a bot puts something new in front of you, the island opens on it for a few seconds. In the sidebar a blue question mark marks bots waiting on you, and phones show a blue count beside the title.",
      alt: 'The travel bot asks whether to book the Sagano scenic train, opened on the island with two answers and Ignore below; in the sidebar the bot has a blue question mark and one waiting on you',
    },
    skills: {
      title: 'Skills: give a bot a way of working someone else wrote',
      text: "A skill is a ready-made way of working: a SKILL.md with instructions, plus scripts and references, in the same format as Claude Code's Skills. Send a bot a GitHub link or the path of a skill folder, and it lists the skills it found on a card; nothing is installed until you tick them and click Install. You can also upload a skill folder or a .zip or .skill archive under Abilities · Skills in the panel. Once installed, the bot's background tasks follow the skill when the work matches. Skills from the same repository are grouped into a collection, where you can see their files and how often they were used, and remove them one by one or all at once. The main bot can see, use and manage every bot's skills.",
      alt: 'On the left, sending a bot the GitHub link of the xlsx skill and getting a card to confirm; on the right, the anthropics/skills collection installed under Abilities · Skills in the panel',
    },
    avatar: {
      title: 'Upload an avatar: give a bot a picture you choose',
      text: "Click the avatar on the panel's badge, switch to Upload, then drop in an image, paste one or choose one from your computer. Drag and zoom it inside the round frame and click Save: the sidebar, the chat and the badge all show the new avatar. To go back, pick a shape or click Remove image.",
      alt: 'On the left, a picture of a puppy adjusted in the round frame; on the right, the badge with the new avatar',
    },
    outfit: {
      title: 'Outfits: the higher the level, the more to wear',
      text: 'The avatar editor has a new Outfit page: one piece each for the head, the face and the chest, put on with a click. The party hat, round glasses and bow tie are there from the start; sunglasses and the bronze, silver and gold crowns unlock as the bot levels up, all the way to the rainbow crown at the top level. Click a piece that is still locked and it tells you how many levels to go. When a level-up reaches a new rank, the level-up card lists the outfits it unlocked. The main bot starts out wearing the gold crown, and can put it back on any time after taking it off.',
      alt: 'On the left, the Outfit page putting a party hat, round glasses and a bow tie on a bot, with the locked pieces marked by level; on the right, the badge with the outfit on',
    },
    flow: {
      title: 'Flows: get it right once, save it, repeat it',
      text: 'Once a bot gets a job right with you, say “do it this way from now on”. With your OK it saves the way it did it as a flow: when to use it, the steps and what to watch out for. Later tasks and routines follow the flow, and a flow name in a reply opens with a click.',
      alt: 'Telling a bot “save it as a flow”: it saves the flow and the island announces it',
    },
    miniApp: {
      title: 'Mini apps: a page you can tap, made by a bot',
      text: "Ask a bot for a dashboard, a daily report or a small tool, and it writes a phone-sized page in the background, puts the data in and attaches a card to its reply. The card opens a window over the app that can shrink to a small floating dock at the edge of the screen; a button in the page sends your message to the bot for you. Say “change it” while it is open and the bot knows which one you mean. Every change to the page is a new version: the panel's Mini apps tab shows the history, restores an old version and exports one as a single HTML file. Pages run in a sandbox with no network access.",
      alt: 'Opening the daily marketing report mini app and tapping Add in the page: the message goes to the chat, the bot replies, and the window shrinks away',
    },
    status: {
      title: 'See at a glance who is busy and whose task failed',
      text: "A small dot sits at the corner of each avatar: a green spinner means replying or running a task, three gray dots mean queued, and a red exclamation mark means a task failed. The line under the name says what the bot is doing and for how long, and still shows its last reply when idle. Hover a bot for a card with the failure reason, the work in hand and its upcoming routines. The search box shows how many bots are working and how many failed; click a count to see only those bots. A collapsed section shows the same two counts next to its title. The red mark goes away once you have opened that bot's chat.",
      alt: 'The sidebar: the search box shows 2 working and 1 failed; hovering the failed bot shows a card saying GitHub could not be reached',
    },
    desk: {
      title: 'Desk: flip the badge to see what the bot is up to',
      text: "Click the barcode on the badge to swipe it, and the card flips over to the bot's desk. It works heads-down while replying or running a task, and slacks off when idle: watching short dramas, gaming, gazing out the window, napping. Folders on the shelf are its flows, sticky notes its routines and the paper stack its library; click one to jump to that tab of the panel. The plant grows with days on the job, the furniture improves with its rank, and the window and wall clock follow Beijing time. Poke the bot and it says something back; poke it while it slacks off and it hurries to switch its screen to a report.",
      alt: 'Swiping the badge to the desk, poking a bot that is running a task, then clicking a folder on the shelf to jump to the flows tab',
    },
    phone: {
      title: 'Connect a phone or tablet and use the bots on your computer',
      text: 'Turn on LAN access under Settings · Devices, then scan the code with the camera of a phone or tablet on the same Wi-Fi, or open the address on the page in its browser. The phone shows a 4-digit pairing code; enter it in the box that pops up on the computer and you are connected. From there you can chat with your bots, check their panels, switch routines on and off, stop tasks and open mini apps, and add the page to the home screen to open it like an app. Chat history, keys and the library stay on the computer, and settings and the sidebar are still changed only there. The Devices page lists every paired device and whether it is online, and you can remove one at any time; turning LAN access off disconnects every device at once.',
      alt: `${APP_NAME} on a phone: on the left the list of bots, marking the ones at work and the one whose task failed; on the right an open chat`,
    },
    models: {
      title: 'Model services: connect many providers, switch models by asking',
      text: "The Model services page connects accounts with providers such as DeepSeek, OpenAI, Anthropic, Qwen, Kimi and OpenRouter, as well as Ollama, LM Studio, Bionic and oMLX on your own machine, or any compatible API at an address you enter. Keys are stored encrypted on this computer, and the interface shows only the last 4 characters. Bots use the main model you pick by default; to give a bot, its background tasks, a routine or a flow another model, just tell it in the chat, for example “use Kimi for the health check” or “chat with me on the local qwen from now on”. The panel's Activity tab shows which model it is on. When the chosen model cannot be reached, the run falls back to the main model and tells you.",
      alt: "The Model services page: main model deepseek-flash, with a note that to switch a bot's model you tell it in the chat",
    },
  },
}
