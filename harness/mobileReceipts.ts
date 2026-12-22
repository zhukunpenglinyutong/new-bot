import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { MobileAction } from '../shared/mobileSession'
import { strings } from '../shared/strings'

const Receipt = z.strictObject({ digest: z.string(), ref: z.string() })
type Request = Extract<MobileAction, { operation: string }>

export function mobileReceipts(db: DatabaseSync, transaction: <Result>(write: () => Result) => Result) {
  const key = (grant: string, operation: string) => 'mobile:' + grant + ':' + operation
  const digest = (request: Request) => createHash('sha256').update(JSON.stringify(request)).digest('hex')
  function find(grant: string, request: Request) {
    const raw = db.prepare('select value from kv where key=?').get(key(grant, request.operation))?.value
    if (raw === undefined) return
    const receipt = Receipt.parse(JSON.parse(z.string().parse(raw)))
    if (receipt.digest !== digest(request)) throw new Error(strings().devices.mobile.mismatch)
    return receipt.ref
  }
  function accept(grant: string, request: Request, ref: string, write: () => void) {
    transaction(() => {
      db.prepare('insert into kv(key,value) values(?,?)').run(
        key(grant, request.operation),
        JSON.stringify({ digest: digest(request), ref }),
      )
      write()
    })
  }
  return { find, accept }
}
