import { strings } from '../../shared/strings'
import { DocumentMarkdown } from '../ui/DocumentMarkdown'
import { parseCsv } from './csv'
import type { FileType } from './fileType'
import { JsonTree } from './JsonTree'
import { sandboxedHtml } from './sandboxedHtml'

const MAX_TABLE_ROWS = 2000 // more rows would make the dialog slow; the source still has them all

/** A text file shown as what it is: a document, a page, a tree or a table. Read only: changes are made in the source. */
export function FilePreview({ type, path, text }: { type: FileType; path: string; text: string }) {
  switch (type) {
    case 'markdown':
      return (
        <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
          <DocumentMarkdown text={text} />
        </div>
      )
    case 'json':
      return <JsonPreview text={text} />
    case 'table':
      return <Table rows={parseCsv(text, path.toLowerCase().endsWith('.tsv') ? '\t' : ',')} />
    case 'html':
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="border-b border-line px-5 py-2 text-sm text-muted">{strings().library.htmlNote}</p>
          <iframe
            title={path}
            sandbox="allow-scripts"
            srcDoc={sandboxedHtml(text)}
            className="min-h-0 flex-1 bg-white"
          />
        </div>
      )
    case 'pdf':
    case 'image':
    case 'text':
      return null
    default:
      return type satisfies never
  }
}

/** Why a JSON text cannot be saved, said by the line where it breaks when the parser tells; null when it parses. */
export function jsonProblem(text: string): string | null {
  try {
    parseJson(text)
    return null
  } catch (error) {
    const line = /line (\d+)/.exec(String(error))?.[1]
    return strings().library.badJson(line === undefined ? null : Number(line))
  }
}

function JsonPreview({ text }: { text: string }) {
  const problem = jsonProblem(text)
  return (
    <div className="min-h-0 flex-1 overflow-auto px-5 py-4 font-mono text-xs leading-relaxed">
      {problem === null ? <JsonTree value={parseJson(text)} /> : <p className="text-danger">{problem}</p>}
    </div>
  )
}

// a file saved with a byte order mark keeps it in its text, and JSON.parse refuses one
const parseJson = (text: string): unknown => JSON.parse(text.replace(/^\uFEFF/, ''))

function Table({ rows }: { rows: string[][] }) {
  const [head = [], ...body] = rows
  const shown = body.slice(0, MAX_TABLE_ROWS)
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            {head.map((cell, index) => (
              <th
                key={index}
                className="border-b border-line px-3 py-2 text-left font-normal whitespace-nowrap text-muted first:sticky first:left-0 first:bg-surface"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                <td
                  key={index}
                  data-number={NUMBER.test(cell.trim()) || undefined}
                  data-negative={cell.trim().startsWith('-') || undefined}
                  className="border-b border-line px-3 py-1.5 whitespace-nowrap first:sticky first:left-0 first:bg-surface data-number:text-right data-number:tabular-nums data-number:data-negative:text-danger"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > shown.length && (
        <p className="px-3 py-2 text-sm text-muted">{strings().library.tableCut(shown.length)}</p>
      )}
    </div>
  )
}

const NUMBER = /^[-+]?[\d,]*\.?\d+%?$/
