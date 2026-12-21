import type { Strings } from '../../strings'
import { plural } from '../../language'
import { APP_NAME } from '../../appIdentity'

export const guide: Strings['guide'] = {
  title: 'Getting started',
  tabs: {
    label: (name) => `${name}'s page`,
    chat: 'Chat',
    guide: 'Getting started',
  },
  count: (done, total) => `Getting started: ${done} of ${total} done`,
  page: {
    intro: (total, minutes) =>
      `${total} small things, a click or two each, and you know your way around. About ${plural(minutes, 'minute')} left.`,
    allDone: (total) => `All ${total} done`,
    from: (name) => `From now on, hand things to ${name}; it passes each one to the bot that fits best.`,
    graduate: 'Graduate',
    start: 'Show me',
    about: (seconds) => `About ${seconds} s`,
    done: 'Done',
  },
  star: {
    title: `Give ${APP_NAME} a star`,
    optional: 'Optional',
    hint: 'Opening the repo counts. You can skip this and still graduate.',
    visit: 'Visit GitHub',
    thanks: `Thanks for visiting ${APP_NAME}!`,
    opened: 'You opened the GitHub repository.',
    done: 'Done',
    blocked: 'Allow pop-ups in your browser and try again.',
  },
  helloAsk: 'What can you do for me?',
  newBotName: 'Life assistant',
  routineAsk: 'Remind me to drink water every day at 3 pm',
  tasks: {
    hello: {
      title: (name) => `Say hi to ${name}`,
      win: (name) => `You and ${name} are talking`,
      intro: (name) =>
        `${name} runs your team. Tell it what you need: it does it itself or hands it to the bot that fits best.`,
      how: [
        'Switch to Chat',
        'The message box already says "What can you do for me?"',
        'Send it and wait for the reply',
      ],
    },
    island: {
      title: () => 'Tap the island',
      win: () => 'You know the island now',
      intro: () =>
        'The black capsule at the top of a chat is the island. What a bot is busy with and what waits on you show up there first.',
      how: [
        'Find the black capsule at the top of the chat',
        'Click it to see the details',
        'Click outside to fold it back',
      ],
    },
    hire: {
      title: () => 'Hire a life assistant',
      win: () => 'You hired a new bot',
      intro: () => 'One bot looks after one kind of thing. Hire one for everyday life: reminders, lists, plans.',
      how: [
        'Click the + next to the search box in the sidebar',
        'The name is filled in; pick a shape and a colour',
        'Click Create',
      ],
    },
    section: {
      title: () => 'Make a section',
      win: () => 'The sidebar has a new section',
      intro: () =>
        'More bots, fewer piles: group them in sections. Right-click a bot in the sidebar and Move to has a new section for it; later you can also drag bots between sections.',
      how: [
        'Right-click a bot in the sidebar, such as the one you just hired',
        'Choose Move to, then New section',
        'Name the section, say "Life", and press Enter',
      ],
    },
    routine: {
      title: () => 'Set a water reminder',
      win: () => 'It will remind you to drink water',
      intro: () =>
        'Tell it "Remind me to drink water every day at 3 pm". It saves that as a routine and comes to remind you on time.',
      how: [
        'Open its chat and send that line',
        'If it asks you on the island, say yes',
        'Once the routine is saved, this is done',
      ],
    },
    panel: {
      title: () => 'Meet the panel',
      win: () => 'You have seen all four tabs of the panel',
      intro: () =>
        'The panel to the right of the chat has four tabs, Activity, Core, Customize and Library. You can find mini apps in Library.',
      how: [
        'Click the panel button at the top right',
        'Click the four tabs one by one',
        'Once you have seen all four, this is done',
      ],
    },
    usage: {
      title: () => 'Check your usage',
      win: () => 'You know where to check usage',
      intro: () => 'Check token counts, runs and estimated costs for each bot in Usage.',
      how: ['Click the Usage icon in the sidebar', 'Review the last 7 days, then close settings'],
    },
  },
  coach: {
    open: (name) => `Open ${name}`,
    chatTab: 'Switch to Chat',
    send: 'Click send',
    island: 'Click the island',
    newBot: 'Click + to hire a new bot',
    create: 'Pick a shape and a colour, then click Create',
    rightClick: 'Right-click it',
    moveTo: 'Choose Move to',
    newSection: 'Choose New section',
    panel: 'Open the panel',
    firstTab: (label) => `Click ${label}`,
    nextTab: (shown, label) => `${shown}. Now click ${label}`,
    tabs: {
      feed: 'Activity: what it is doing and its routines',
      abilities: 'Core: its duty, flows and skills',
      custom: 'Customize: add a chat prompt and choose models for chats and background tasks',
      library: 'Library: files the bot wrote or edited and mini apps it made',
    },
    usage: 'Click here to check usage',
  },
  cheer: {
    label: 'Getting started',
    status: (count) => `Getting started: number ${count} done`,
    done: 'Done',
    next: (title, seconds) => `Next · ${title} · about ${seconds} s`,
    later: 'Later',
    go: 'Keep going',
  },
  finale: {
    status: 'Getting started: all done',
    title: 'You graduated',
    took: (total, took) => `All ${total} done · in ${took}`,
    gift: 'A gift for you',
    stay: 'Look around',
    graduate: 'Graduate',
  },
  took: {
    seconds: (seconds) => plural(seconds, 'second'),
    minutes: (minutes, seconds) => `${plural(minutes, 'minute')} ${plural(seconds, 'second')}`,
    hours: (hours, minutes) => `${plural(hours, 'hour')} ${plural(minutes, 'minute')}`,
    days: (days) => plural(days, 'day'),
  },
}
