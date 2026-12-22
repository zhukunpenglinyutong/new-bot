import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { imageType, isAbsoluteImagePath } from '../../shared/attachment'
import { strings } from '../../shared/strings'
import { settle } from '../ipcErrorMessage'
import { Icon } from '../ui/Icon'
import { useObjectUrl } from '../ui/useObjectUrl'
import { ImagePreview } from './ImagePreview'
import { useMentions } from './MentionContext'

type Source =
  | { kind: 'library' }
  | { kind: 'unavailable'; message?: string }
  | { kind: 'picking' }
  | { kind: 'picked'; file: File }

export function ReplyImage({ path, name }: { path: string; name: string }) {
  const { attachmentUrl, pickChatImage } = useMentions()
  const [source, setSource] = useState<Source>({ kind: 'library' })
  const words = strings().chat.messages
  const unavailable = (message?: string) => setSource({ kind: 'unavailable', message })
  switch (source.kind) {
    case 'library': {
      const src = attachmentUrl(path)
      if (src) return <InlineImage src={src} name={name} onError={() => unavailable()} />
      break
    }
    case 'picked':
      return <PickedImage file={source.file} onError={() => unavailable(words.imageUnavailable(source.file.name))} />
    case 'picking':
    case 'unavailable':
      break
    default:
      return source satisfies never
  }
  if (!pickChatImage || !isAbsoluteImagePath(path))
    return (
      <span className="text-sm text-muted" title={path}>
        {words.imageUnavailable(name)}
      </span>
    )

  const pick = async () => {
    setSource({ kind: 'picking' })
    const result = await settle(pickChatImage(path))
    if (result.kind === 'failed') return unavailable(result.message)
    if (!result.value) return unavailable()
    const { data, name } = result.value
    const file = new File([new Uint8Array(data)], name, { type: imageType(name) })
    setSource({ kind: 'picked', file })
  }
  return (
    <span className="flex max-w-full flex-col items-start gap-1 text-sm">
      <span className="flex max-w-full items-center gap-1.5 text-soft" title={path}>
        <Icon name="file" size={15} />
        <span className="truncate">{path.split('/').at(-1)}</span>
      </span>
      <button
        type="button"
        disabled={source.kind === 'picking'}
        onClick={pick}
        className="-ml-1 rounded-sm px-1 font-medium text-accent"
      >
        {source.kind === 'picking' ? words.pickingImage : words.pickImage}
      </button>
      {source.kind === 'unavailable' && source.message ? (
        <span role="alert" className="text-danger">
          {source.message}
        </span>
      ) : (
        <span className="text-xs text-muted">{words.localPreview}</span>
      )}
    </span>
  )
}

function PickedImage({ file, onError }: { file: File; onError: () => void }) {
  const src = useObjectUrl(file)
  return src && <InlineImage src={src} name={file.name} onError={onError} />
}

function InlineImage({ src, name, onError }: { src: string; name: string; onError: () => void }) {
  const [isPreviewing, setIsPreviewing] = useState(false)
  return (
    <>
      <AnimatePresence>
        {isPreviewing && <ImagePreview images={[{ src, name }]} onClose={() => setIsPreviewing(false)} />}
      </AnimatePresence>
      <button
        type="button"
        aria-label={strings().chat.messages.viewImage(name)}
        onClick={() => setIsPreviewing(true)}
        className="block max-w-60 rounded-lg"
      >
        <img src={src} alt={name} onError={onError} className="max-h-40 rounded-lg" />
      </button>
    </>
  )
}
