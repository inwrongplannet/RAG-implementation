/** crypto.randomUUID only exists on HTTPS and localhost, and this app is often
 *  opened over plain HTTP on a local network. getRandomValues works everywhere. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
