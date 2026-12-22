import type { CompileContext, Token } from 'mdast-util-from-markdown'
import type {} from 'remark-parse'
import type { Processor } from 'unified'

export function remarkWindowsPaths(this: Processor) {
  this.data('fromMarkdownExtensions', [
    ...(this.data('fromMarkdownExtensions') ?? []),
    { exit: { resourceDestinationString: destination, definitionDestinationString: destination } },
  ])
}

function destination(this: CompileContext, token: Token) {
  const url = this.resume()
  const node = this.stack.at(-1)
  if (!node || !('url' in node)) return
  // CommonMark consumes the backslash before punctuation in paths such as C:\Users\alice\.new-bot.
  const raw = this.sliceSerialize(token)
  node.url = /^(?:file:\/\/\/)?[a-z]:\\/i.test(raw) ? raw.replaceAll('\\', '/') : url
}
