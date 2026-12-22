import { AnimatePresence } from 'motion/react'
import { type ComponentProps, memo, type ReactNode, useMemo, useState } from 'react'
import ReactMarkdown, { type Components, defaultUrlTransform } from 'react-markdown'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkGfm from 'remark-gfm'
import type { Bot } from '../../shared/bot'
import { highlightTokensFor } from '../../shared/chatSearch'
import type { Flow } from '../../shared/flow'
import type { MiniApp } from '../../shared/miniApp'
import { BotAvatar } from '../bot/BotAvatar'
import { MiniAppTile } from '../miniApp/MiniAppTile'
import { useNavigation } from '../NavigationContext'
import { ContextMenu } from '../ui/ContextMenu'
import { Icon } from '../ui/Icon'
import { HighlightText } from '../ui/HighlightText'
import { ImagePreview } from './ImagePreview'
import { useMentions } from './MentionContext'
import { remarkNumberedList } from './remarkNumberedList'
import { remarkWindowsPaths } from './remarkWindowsPaths'
import { MarkdownTable, ReportTable } from './MarkdownTable'
import { rehypeReply } from './rehypeReply'
import { remarkHighlight } from './remarkHighlight'
import { strings } from '../../shared/strings'

/** Bot replies are Markdown. No raw HTML is rendered, so model output cannot inject markup. */
export const Markdown = memo(function Markdown({
  text,
  highlight,
  onExpandTable,
}: {
  text: string
  highlight?: string
  onExpandTable?: () => void
}) {
  const tokens = useMemo(() => (highlight ? highlightTokensFor(text, highlight) : []), [text, highlight])
  const plugins = useMemo(
    () => (tokens.length > 0 ? [...REMARK_PLUGINS, remarkHighlight(tokens)] : REMARK_PLUGINS),
    [tokens],
  )
  const components = useMemo((): Components => {
    if (tokens.length === 0) {
      if (!onExpandTable) return COMPONENTS
      return {
        ...COMPONENTS,
        table: ({ children, node }) => (
          <ReportTable node={node} onExpand={onExpandTable}>
            {children}
          </ReportTable>
        ),
      }
    }
    return {
      ...COMPONENTS,
      code: ({ children, ...props }: ComponentProps<'code'>) => (
        <code {...props}>
          {typeof children === 'string' ? <HighlightText text={children} tokens={tokens} /> : children}
        </code>
      ),
    }
  }, [tokens, onExpandTable])
  return (
    <div className="reply-markdown">
      <ReactMarkdown
        remarkPlugins={plugins}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={urlTransform}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})

const REHYPE_PLUGINS = [rehypeReply]
const REMARK_PLUGINS = [remarkGfm, remarkCjkFriendly, remarkWindowsPaths, remarkNumberedList]

const MENTION_SCHEMES = ['bot:', 'flow:', 'skill:', 'app:', 'file:']
const WINDOWS_PATH = /^[a-z]:(?:[\\/]|%5c)/i
const urlTransform = (url: string) =>
  WINDOWS_PATH.test(url) || MENTION_SCHEMES.some((scheme) => url.startsWith(scheme)) ? url : defaultUrlTransform(url)

const COMPONENTS: Components = {
  table: MarkdownTable,
  img: Image,
  a: Link,
}

// remote images would load with no click, which could leak data a prompt injection put in the URL; a local one comes
// through the attachment protocol, which serves only files inside the library and never touches the network
function Image({ src, alt }: ComponentProps<'img'>) {
  const { attachmentUrl } = useMentions()
  const [isPreviewing, setIsPreviewing] = useState(false)
  const file = typeof src === 'string' && src.startsWith('file:') ? localPath(src) : null
  if (!file) return <>{alt}</>
  const name = alt || strings().chat.messages.image
  return (
    <>
      <AnimatePresence>
        {isPreviewing && (
          <ImagePreview images={[{ src: attachmentUrl(file), name }]} onClose={() => setIsPreviewing(false)} />
        )}
      </AnimatePresence>
      <button
        type="button"
        aria-label={strings().chat.messages.viewImage(name)}
        onClick={() => setIsPreviewing(true)}
        className="block rounded-md"
      >
        <img src={attachmentUrl(file)} alt={name} className="max-h-80 rounded-md shadow-ring" />
      </button>
    </>
  )
}

/** Reads the mentions itself, so a renamed bot updates its mentions without parsing the replies again. */
function Link({ href, children }: ComponentProps<'a'>) {
  const { bots, open, flows, skills, miniApps, chatBotId } = useMentions()
  const { openFlow, openSkill, openMiniApp } = useNavigation()
  if (!href) return <>{children}</>
  if (href.startsWith('app:')) {
    const app = miniApps.find((candidate) => candidate.id === href.slice(4))
    return app ? <MiniAppMention app={app} onOpen={(from) => openMiniApp(app.id, from)} /> : <>{children}</>
  }
  if (href.startsWith('flow:')) {
    const flow = flows.find((candidate) => candidate.id === href.slice(5)) ?? flows.find((f) => f.name === children)
    return flow ? <FlowMention flow={flow} onOpen={() => openFlow(chatBotId, flow.id)} /> : <>{children}</>
  }
  if (href.startsWith('skill:')) {
    // [name](skill:name) for a skill of the chat's bot; the main bot writes another bot's as skill:<bot id>/<name>
    const target = href.slice('skill:'.length)
    const slash = target.indexOf('/')
    const owner = slash === -1 ? undefined : target.slice(0, slash)
    const name = target.slice(slash + 1)
    const skill = skills.find((candidate) => candidate.name === name && (!owner || candidate.botId === owner))
    return skill ? (
      <SkillMention name={skill.name} onOpen={() => openSkill(skill.botId, skill.name)} />
    ) : (
      <>{children}</>
    )
  }
  if (href === 'bot' || href.startsWith('bot:')) {
    // models sometimes mention a bot before create_bot returned its id: fall back to the link text as a name
    const bot = bots.find((b) => b.id === href.slice(4)) ?? bots.find((b) => b.name === children)
    return bot ? <BotMention bot={bot} onOpen={() => open(bot.id)} /> : <>{children}</>
  }
  if (/^https?:\/\//i.test(href))
    return (
      <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
        {children}
      </a>
    )
  const path = localPath(href)
  return path ? (
    <FileLink key={path} path={path}>
      {children}
    </FileLink>
  ) : (
    <>{children}</>
  )
}

function FileLink({ path, children }: { path: string; children: ReactNode }) {
  const { openFile } = useMentions()
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const words = strings().chat.actions
  const open = () => openFile(path)
  return (
    <>
      <button
        type="button"
        title={path}
        onClick={open}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenuAt({ x: event.clientX, y: event.clientY })
        }}
        className="max-w-full text-left text-accent hover:underline"
      >
        {children}
      </button>
      <AnimatePresence>
        {menuAt && (
          <ContextMenu
            key={`${menuAt.x},${menuAt.y}`}
            {...menuAt}
            label={path}
            items={[
              { label: words.openFile, icon: 'file', onSelect: open },
              { label: words.copyPath, icon: 'copy', copy: path },
            ]}
            onClose={() => setMenuAt(null)}
          />
        )}
      </AnimatePresence>
    </>
  )
}

function FlowMention({ flow, onOpen }: { flow: Flow; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1 rounded-sm bg-surface px-1.5 align-[-2px] text-sm font-medium text-ink shadow-ring"
    >
      <span className="text-accent">
        <Icon name="flow" size={14} />
      </span>
      {flow.name}
    </button>
  )
}

function SkillMention({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1 rounded-sm bg-surface px-1.5 align-[-2px] text-sm font-medium text-ink shadow-ring"
    >
      <span className="text-accent">
        <Icon name="skill" size={14} />
      </span>
      {name}
    </button>
  )
}

function MiniAppMention({ app, onOpen }: { app: MiniApp; onOpen: (from: Element) => void }) {
  return (
    <button
      type="button"
      onClick={(event) => onOpen(event.currentTarget)}
      className="inline-flex items-center gap-1 rounded-sm bg-surface py-px pr-1.5 pl-0.5 align-[-3px] text-sm font-medium text-ink shadow-ring"
    >
      <MiniAppTile app={app} size={16} />
      {app.name}
      <span className="hidden shrink-0 [.reply-app_&]:inline-flex">
        <Icon name="chevron" size={15} />
      </span>
    </button>
  )
}

function BotMention({ bot, onOpen }: { bot: Bot; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group inline-flex items-center gap-1 rounded-sm px-1 align-[-2px]"
      style={{ color: bot.color }}
    >
      <BotAvatar bot={bot} size={15} />
      {bot.name}
    </button>
  )
}

function localPath(url: string) {
  try {
    const file = url.startsWith('file:') ? new URL(url) : null
    if (file?.host) return null
    const path = decodeURIComponent(file?.pathname ?? url.split(/[?#]/, 1)[0])
    if (/\p{Cc}/u.test(path) || /^[\\/]{2}/.test(path)) return null
    if (path.endsWith('/') || path.split(/[\\/]/).includes('..')) return null
    const drivePath = file ? path.slice(1) : path
    if (WINDOWS_PATH.test(drivePath)) return drivePath.replaceAll('\\', '/')
    return /^[a-z][a-z\d+.-]*:/i.test(path) ? null : path
  } catch {
    return null // a malformed escape names no path to open
  }
}
