/** Shorter labels for a list of ids: the dash-separated prefix every id shares is dropped (no scenario-specific
 * prefix such as `cam-rec-` is assumed). A single id, or ids with nothing in common, stay as they are; a label
 * never becomes empty. */
export function stripCommonPrefix(ids: string[]): (id: string) => string {
  if (ids.length < 2) return (id) => id
  const parts = ids.map((id) => id.split('-'))
  const shortest = Math.min(...parts.map((p) => p.length))
  let n = 0
  while (n < shortest - 1 && parts.every((p) => p[n] === parts[0][n])) n++
  if (n === 0) return (id) => id
  const prefix = `${parts[0].slice(0, n).join('-')}-`
  return (id) => (id.startsWith(prefix) && id.length > prefix.length ? id.slice(prefix.length) : id)
}
