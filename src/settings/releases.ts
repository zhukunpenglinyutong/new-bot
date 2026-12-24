import { currentLanguage, type Language } from '../../shared/language'
import { strings } from '../../shared/strings'
import dutyDraft from './releases/1.0.0/duty-draft.webp'
import miniAppLibrary from './releases/1.0.0/mini-app-library.webp'
import taskAmendment from './releases/1.0.0/task-amendment.webp'
import unchangedReports from './releases/1.0.0/unchanged-reports.webp'
import desk from './releases/1.0.0-beta.1/desk.webp'
import deskStill from './releases/1.0.0-beta.1/desk-still.webp'
import flow from './releases/1.0.0-beta.1/flow.webp'
import flowStill from './releases/1.0.0-beta.1/flow-still.webp'
import miniApp from './releases/1.0.0-beta.1/mini-app.webp'
import miniAppStill from './releases/1.0.0-beta.1/mini-app-still.webp'
import models from './releases/1.0.0-beta.1/models.webp'
import phone from './releases/1.0.0-beta.1/phone.webp'
import status from './releases/1.0.0-beta.1/status.webp'
import avatar from './releases/1.0.0-beta.2/avatar.webp'
import outfit from './releases/1.0.0-beta.2/outfit.webp'
import skills from './releases/1.0.0-beta.3/skills.webp'
import decisions from './releases/1.0.0-beta.4/decisions.webp'
import duty from './releases/1.0.0-beta.4/duty.webp'
import backup from './releases/1.0.0-beta.5/backup.webp'
import codingAgent from './releases/1.0.0-beta.6/coding-agent.webp'
import connectors from './releases/1.0.0-beta.6/connectors.webp'
import library from './releases/1.0.0-beta.6/library.webp'
import abilities from './releases/1.0.0-beta.7/abilities.webp'
import asleep from './releases/1.0.0-beta.7/asleep.webp'
import guide from './releases/1.0.0-beta.7/guide.webp'
import okr from './releases/1.0.0-beta.7/okr.webp'
import report from './releases/1.0.0-beta.8/report.webp'
import search from './releases/1.0.0-beta.8/search.webp'
import sidebar from './releases/1.0.0-beta.8/sidebar.webp'
import archiveEn from './releases/1.0.1/archive-en.webp'
import archiveZh from './releases/1.0.1/archive-zh.webp'
import botCustomizationEn from './releases/1.0.1/bot-customization-en.webp'
import botCustomizationZh from './releases/1.0.1/bot-customization-zh.webp'
import fontSizeEn from './releases/1.0.1/font-size-en.webp'
import fontSizeZh from './releases/1.0.1/font-size-zh.webp'
import tavilyEn from './releases/1.0.1/tavily-en.webp'
import tavilyZh from './releases/1.0.1/tavily-zh.webp'
import chatFilesEn from './releases/1.0.2/chat-files-en.webp'
import chatFilesZh from './releases/1.0.2/chat-files-zh.webp'
import modelSearchEn from './releases/1.0.2/model-search-en.webp'
import modelSearchZh from './releases/1.0.2/model-search-zh.webp'
import protocolsEn from './releases/1.0.2/protocols-en.webp'
import protocolsZh from './releases/1.0.2/protocols-zh.webp'
import flowChangeEn from './releases/1.0.3/flow-change-en.webp'
import flowChangeZh from './releases/1.0.3/flow-change-zh.webp'
import followUpEn from './releases/1.0.3/follow-up-en.webp'
import followUpZh from './releases/1.0.3/follow-up-zh.webp'

export type ReleaseMedia =
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'animation'; src: string; still: string; alt: string } // still: shown instead when motion is reduced

interface Highlight {
  title: string
  text: string
  media: ReleaseMedia
}

export interface Release {
  version: string
  date: string
  title: string
  highlights: Highlight[]
  others: string[]
}

const words = strings().releases

/** Newest first; the first one is the version running now. */
export const RELEASES: Release[] = [
  {
    version: '1.0.3',
    date: '2026-12-24',
    ...words.versions['1.0.3'],
    highlights: [
      image(words.highlights.flowChange, { zh: flowChangeZh, en: flowChangeEn }),
      image(words.highlights.followUp, { zh: followUpZh, en: followUpEn }),
    ],
  },
  {
    version: '1.0.2',
    date: '2026-12-22',
    ...words.versions['1.0.2'],
    highlights: [
      image(words.highlights.modelSearch, { zh: modelSearchZh, en: modelSearchEn }),
      image(words.highlights.modelProtocols, { zh: protocolsZh, en: protocolsEn }),
      image(words.highlights.chatFiles, { zh: chatFilesZh, en: chatFilesEn }),
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-21',
    ...words.versions['1.0.1'],
    highlights: [
      image(words.highlights.botCustomization, { zh: botCustomizationZh, en: botCustomizationEn }),
      image(words.highlights.archive, { zh: archiveZh, en: archiveEn }),
      image(words.highlights.tavily, { zh: tavilyZh, en: tavilyEn }),
      image(words.highlights.fontSize, { zh: fontSizeZh, en: fontSizeEn }),
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-20',
    ...words.versions['1.0.0'],
    highlights: [
      image(words.highlights.taskAmendment, taskAmendment),
      image(words.highlights.unchangedReports, unchangedReports),
      image(words.highlights.dutyDraft, dutyDraft),
      image(words.highlights.miniAppLibrary, miniAppLibrary),
    ],
  },
  {
    version: '1.0.0-beta.8',
    date: '2026-12-12',
    ...words.versions['1.0.0-beta.8'],
    highlights: [
      image(words.highlights.chatSearch, search),
      image(words.highlights.routineReports, report),
      image(words.highlights.compactSidebar, sidebar),
    ],
  },
  {
    version: '1.0.0-beta.7',
    date: '2026-12-08',
    ...words.versions['1.0.0-beta.7'],
    highlights: [
      image(words.highlights.okr, okr),
      image(words.highlights.guide, guide),
      image(words.highlights.abilities, abilities),
      image(words.highlights.asleep, asleep),
    ],
  },
  {
    version: '1.0.0-beta.6',
    date: '2026-12-05',
    ...words.versions['1.0.0-beta.6'],
    highlights: [
      image(words.highlights.codingAgent, codingAgent),
      image(words.highlights.connectors, connectors),
      image(words.highlights.library, library),
    ],
  },
  {
    version: '1.0.0-beta.5',
    date: '2026-12-01',
    ...words.versions['1.0.0-beta.5'],
    highlights: [image(words.highlights.backup, backup)],
  },
  {
    version: '1.0.0-beta.4',
    date: '2026-11-30',
    ...words.versions['1.0.0-beta.4'],
    highlights: [image(words.highlights.duty, duty), image(words.highlights.decisions, decisions)],
  },
  {
    version: '1.0.0-beta.3',
    date: '2026-11-26',
    ...words.versions['1.0.0-beta.3'],
    highlights: [image(words.highlights.skills, skills)],
  },
  {
    version: '1.0.0-beta.2',
    date: '2026-11-25',
    ...words.versions['1.0.0-beta.2'],
    highlights: [image(words.highlights.avatar, avatar), image(words.highlights.outfit, outfit)],
  },
  {
    version: '1.0.0-beta.1',
    date: '2026-11-23',
    ...words.versions['1.0.0-beta.1'],
    highlights: [
      animation(words.highlights.flow, flow, flowStill),
      animation(words.highlights.miniApp, miniApp, miniAppStill),
      image(words.highlights.status, status),
      animation(words.highlights.desk, desk, deskStill),
      image(words.highlights.phone, phone),
      image(words.highlights.models, models),
    ],
  },
]

interface HighlightWords {
  title: string
  text: string
  alt: string
}

function image(words: HighlightWords, source: string | Record<Language, string>): Highlight {
  const src = typeof source === 'string' ? source : source[currentLanguage()]
  return { title: words.title, text: words.text, media: { kind: 'image', src, alt: words.alt } }
}

function animation(words: HighlightWords, src: string, still: string): Highlight {
  return { title: words.title, text: words.text, media: { kind: 'animation', src, still, alt: words.alt } }
}
