import { imageType, isPdf } from '../../shared/attachment'

/** How the library dialog shows a file: text of these kinds has a preview beside its source; other text has only the source. */
export type FileType = 'markdown' | 'html' | 'json' | 'table' | 'image' | 'pdf' | 'text'

const TYPE_BY_EXTENSION = new Map<string, FileType>([
  ['md', 'markdown'],
  ['markdown', 'markdown'],
  ['html', 'html'],
  ['htm', 'html'],
  ['json', 'json'],
  ['csv', 'table'],
  ['tsv', 'table'],
])

export function fileTypeOf(path: string): FileType {
  if (isPdf(path)) return 'pdf'
  if (imageType(path)) return 'image'
  return TYPE_BY_EXTENSION.get(path.slice(path.lastIndexOf('.') + 1).toLowerCase()) ?? 'text'
}

export const hasTextPreview = (type: FileType) => type !== 'text' && type !== 'image' && type !== 'pdf'
