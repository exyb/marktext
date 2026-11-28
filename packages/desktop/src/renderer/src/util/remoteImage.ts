import type { PlantumlFetchResult } from '@shared/types/ipc'

// Matches an inline markdown image whose destination is an absolute http(s)
// URL: `![alt](<url> "title")`. Groups: 1 = prefix up to the destination,
// 2 = angle-bracket destination, 3 = bare destination, 4 = optional title,
// 5 = closing paren. Splitting the destination from its surroundings lets
// `applyImageSrcReplacements` rewrite the URL while keeping alt/title intact.
const REMOTE_IMAGE_REG =
  /(!\[[^\]\n]*\]\(\s*)(?:<(https?:\/\/[^<>\s]+)>|(https?:\/\/[^\s)]+))(\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?(\s*\))/g

const URL_IMAGE_EXT_REG = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#]|$)/i

const MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/x-icon': '.ico'
}

/** The destination must be quoted (or angled) when it contains markdown-breaking characters. */
const wrapDestination = (destination: string): string =>
  /[\s()]/.test(destination) ? `<${destination}>` : destination

export const isRemoteImageUrl = (src: string): boolean => /^https?:\/\//i.test(src)

/** Deduplicated http(s) destinations of inline images, in document order. */
export const collectRemoteImageUrls = (markdown: string): string[] => {
  const urls: string[] = []
  for (const match of markdown.matchAll(REMOTE_IMAGE_REG)) {
    const destination = match[2] ?? match[3]
    if (destination && !urls.includes(destination)) urls.push(destination)
  }
  return urls
}

/**
 * Replace inline image destinations using `replacements` (markdown URL -> new
 * destination). URLs without an entry are left untouched.
 */
export const applyImageSrcReplacements = (
  markdown: string,
  replacements: ReadonlyMap<string, string>
): string => {
  if (replacements.size === 0) return markdown
  return markdown.replace(REMOTE_IMAGE_REG, (match, prefix, angled, bare, title, close) => {
    const destination = angled ?? bare
    const mapped = destination ? replacements.get(destination) : undefined
    if (!mapped) return match
    return `${prefix}${wrapDestination(mapped)}${title ?? ''}${close}`
  })
}

export type RemoteImageFetcher = (src: string) => Promise<PlantumlFetchResult>

const defaultFetcher: RemoteImageFetcher = (src) => window.electron.clipboard.readImageSource(src)

const extensionFor = (url: string, mime: string): string => {
  if (URL_IMAGE_EXT_REG.test(url)) {
    const match = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)/i.exec(url)
    if (match) return `.${match[1].toLowerCase().replace('jpeg', 'jpg')}`
  }
  return MIME_EXT[mime.toLowerCase().split(';')[0]] ?? '.png'
}

export const downloadRemoteImage = async(
  url: string,
  fetcher: RemoteImageFetcher = defaultFetcher
): Promise<File | null> => {
  let result: PlantumlFetchResult
  try {
    result = await fetcher(url)
  } catch {
    return null
  }
  if (!result.ok || result.data.byteLength === 0) return null
  const extension = extensionFor(url, result.mime)
  // `new Uint8Array` copies into a plain ArrayBuffer, which BlobPart accepts;
  // only the extension of `name` survives, since `moveImageToFolder` renames
  // by the SHA-1 of the bytes.
  return new File([new Uint8Array(result.data)], `download${extension}`, { type: result.mime })
}

/** Parallel downloads of the given URLs, capped so a document of dead links cannot stall startup. */
export const downloadAllRemoteImages = async(
  urls: readonly string[],
  options: { concurrency?: number; fetcher?: RemoteImageFetcher } = {}
): Promise<Map<string, File | null>> => {
  const { concurrency = 4, fetcher } = options
  const results = new Map<string, File | null>()
  let cursor = 0
  const worker = async(): Promise<void> => {
    while (cursor < urls.length) {
      const url = urls[cursor++]
      results.set(url, await downloadRemoteImage(url, fetcher))
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker))
  return results
}
