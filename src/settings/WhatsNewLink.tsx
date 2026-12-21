import { REPOSITORY_URL } from '../../shared/appIdentity'
import { strings } from '../../shared/strings'

/** Opens a version's page on GitHub Releases in the browser. */
export function WhatsNewLink({ version }: { version: string }) {
  return (
    <a
      href={`${REPOSITORY_URL}/releases/tag/v${version}`}
      target="_blank"
      rel="noreferrer"
      className="text-sm text-accent"
    >
      {strings().settings.update.whatsNew}
    </a>
  )
}
