import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { REPOSITORY_URL, WEBSITE_URL } from '../../shared/appIdentity'
import { strings } from '../../shared/strings'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { ConnectorMark } from './ConnectorLogo'
import { SettingsPage } from './SettingsSection'
import meadow from './community/meadow.svg'
import night from './community/night.svg'
import wechat from './community/wechat.svg'
import wechatCode from './community/wechat-qr.png'

export function CommunitySettings() {
  const words = strings().settings.community
  return (
    <SettingsPage
      title={strings().settings.dialog.pages.community}
      actions={
        <a
          data-button
          href={WEBSITE_URL}
          target="_blank"
          rel="noreferrer"
          aria-label={words.websiteLabel}
          className="group inline-flex h-8 items-center rounded-md border border-line bg-surface pr-2.5 pl-3 text-sm focus-visible:ring-2 focus-visible:ring-accent motion-safe:transition-transform motion-safe:ease-sharp"
        >
          <span className="flex items-center gap-2 text-soft">
            {words.website}
            <ExternalArrow />
          </span>
        </a>
      }
    >
      <WeChatCard />
      <section className="relative isolate mt-5 min-h-[min(206px,30vh)] overflow-hidden rounded-xl p-7 [@media(height<680px)]:py-5">
        <img src={night} alt="" className="pointer-events-none absolute inset-0 -z-10 size-full" />
        <h3 className="flex items-center gap-2.5 text-lg font-semibold">
          <ConnectorMark id="github" size={26} />
          {words.github}
        </h3>
        <p className="mt-2.5 max-w-[54%] text-sm text-balance text-soft">{words.issues}</p>
        <a
          href={`${REPOSITORY_URL}/issues`}
          target="_blank"
          rel="noreferrer"
          className="group mt-7 inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-canvas focus-visible:ring-2 focus-visible:ring-accent [@media(height<680px)]:mt-4"
        >
          {words.feedback}
          <ExternalArrow />
        </a>
      </section>
    </SettingsPage>
  )
}

function ExternalArrow() {
  return (
    <span className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5">
      <Icon name="arrowUpRight" size={16} />
    </span>
  )
}

function WeChatCard() {
  const words = strings().settings.community
  const [isLarge, setIsLarge] = useState(false)
  return (
    <section className="relative isolate mt-7 min-h-[clamp(228px,35vh,250px)] overflow-hidden rounded-xl p-7 pr-[208px] [@media(height<680px)]:mt-4">
      <img src={meadow} alt="" className="pointer-events-none absolute inset-0 -z-10 size-full" />
      <h3 className="flex items-center gap-2.5 text-lg font-semibold">
        <img src={wechat} alt="" className="size-7 shrink-0" />
        {words.wechat}
      </h3>
      <p className="mt-2.5 text-sm text-balance text-soft">{words.follow}</p>
      <button
        type="button"
        aria-label={words.enlarge}
        aria-haspopup="dialog"
        onClick={() => setIsLarge(true)}
        className="group absolute top-1/2 right-6 flex w-[164px] -translate-y-1/2 flex-col items-center gap-2 rounded-xl p-1.5 focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="w-full rounded-lg shadow-card motion-safe:transition-transform motion-safe:group-hover:scale-102">
          <WeChatCode />
        </span>
        <span className="flex items-center gap-1 text-xs text-soft">
          <Icon name="expand" size={14} />
          {words.enlarge}
        </span>
      </button>
      <AnimatePresence>
        {isLarge && (
          <Dialog
            labelledBy="wechat-title"
            onClose={() => setIsLarge(false)}
            className="w-[min(336px,92vw)] rounded-2xl bg-surface"
          >
            <div className="relative p-6">
              <h2 id="wechat-title" className="mb-4 flex items-center justify-center gap-2.5 text-lg font-semibold">
                <img src={wechat} alt="" className="size-6" />
                {words.scan}
              </h2>
              <IconButton
                icon="close"
                label={strings().settings.dialog.close}
                onClick={() => setIsLarge(false)}
                className="absolute top-3 right-3"
              />
              <WeChatCode />
            </div>
          </Dialog>
        )}
      </AnimatePresence>
    </section>
  )
}

function WeChatCode() {
  // Keep the code and its white margin above the original Chinese caption.
  return (
    <span className="relative block aspect-square w-full overflow-hidden rounded-lg bg-white">
      <img
        src={wechatCode}
        alt={strings().settings.community.qrLabel}
        className="absolute top-0 left-1/2 w-[108%] max-w-none -translate-x-1/2"
      />
    </span>
  )
}
