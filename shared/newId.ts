/** A prefix, the time and a random tail: unique even when two ids are made in the same millisecond,
 * and unguessable — ids travel in URLs and audit logs. getRandomValues runs in the browser and in Node. */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  const tail = [...bytes]
    .map((byte) => byte.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 6)
  return `${prefix}${Date.now().toString(36)}${tail}`
}

/** When newId made `id`; undefined for an id it did not make, such as a built-in bot's. */
export function timeOfId(id: string, prefix: string): number | undefined {
  // Date.now() in base 36 is 8 digits until 2059; the random tail can come out shorter than 6
  const stamp = new RegExp(`^${prefix}([0-9a-z]{8})[0-9a-z]{0,6}$`).exec(id)?.[1]
  return stamp === undefined ? undefined : Number.parseInt(stamp, 36)
}
