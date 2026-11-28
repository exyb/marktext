import { describe, it, expect } from 'vitest'
import {
  applyImageSrcReplacements,
  collectRemoteImageUrls,
  downloadRemoteImage,
  isRemoteImageUrl
} from '../../../src/renderer/src/util/remoteImage'
import type { PlantumlFetchResult } from '../../../src/shared/types/ipc'

describe('collectRemoteImageUrls', () => {
  it('collects plain and angle-bracket destinations with dedupe', () => {
    const markdown = [
      '![a](https://x.test/a.png)',
      '![b](<https://x.test/b.png> "title")',
      '![c](https://x.test/a.png)',
      "![d](https://x.test/d.png 't')",
      '![e](https://x.test/e.png "ti tle")'
    ].join('\n')
    expect(collectRemoteImageUrls(markdown)).toEqual([
      'https://x.test/a.png',
      'https://x.test/b.png',
      'https://x.test/d.png',
      'https://x.test/e.png'
    ])
  })

  it('ignores local, data and reference-style images', () => {
    const markdown = [
      '![local](./index_files/a.png)',
      '![data](data:image/png;base64,AAA)',
      '![ref][logo]',
      '',
      '[logo]: https://x.test/logo.png'
    ].join('\n')
    expect(collectRemoteImageUrls(markdown)).toEqual([])
  })

  it('keeps document order across paragraphs', () => {
    const markdown = 'text\n\n![one](https://a.test/1.png)\n\n![two](https://b.test/2.png)'
    expect(collectRemoteImageUrls(markdown)).toEqual([
      'https://a.test/1.png',
      'https://b.test/2.png'
    ])
  })
})

describe('applyImageSrcReplacements', () => {
  it('replaces only matched destinations and keeps alt and title', () => {
    const markdown = '![alt](https://x.test/a.png "t")\n\n![keep](https://y.test/b.png)'
    const result = applyImageSrcReplacements(
      markdown,
      new Map([['https://x.test/a.png', 'index_files/abc123.png']])
    )
    expect(result).toBe('![alt](index_files/abc123.png "t")\n\n![keep](https://y.test/b.png)')
  })

  it('quotes destinations that contain spaces', () => {
    const result = applyImageSrcReplacements(
      '![a](https://x.test/a.png)',
      new Map([['https://x.test/a.png', 'My Docs/index_files/a.png']])
    )
    expect(result).toBe('![a](<My Docs/index_files/a.png>)')
  })

  it('returns the input untouched when nothing matches', () => {
    const markdown = '![a](https://x.test/a.png)'
    expect(applyImageSrcReplacements(markdown, new Map())).toBe(markdown)
    expect(applyImageSrcReplacements(markdown, new Map([['https://nope/x.png', 'a.png']]))).toBe(
      markdown
    )
  })
})

describe('downloadRemoteImage', () => {
  const fetcherFor =
    (result: PlantumlFetchResult, expectedUrl = 'https://x.test/image.png') =>
      async(src: string): Promise<PlantumlFetchResult> => {
        expect(src).toBe(expectedUrl)
        return result
      }

  it('wraps the bytes in a File named by the url extension', async() => {
    const file = await downloadRemoteImage(
      'https://x.test/image.png',
      fetcherFor({
        ok: true,
        mime: 'image/png',
        data: new Uint8Array([1, 2, 3])
      })
    )
    expect(file).not.toBeNull()
    expect(file?.name).toBe('download.png')
    expect(file?.type).toBe('image/png')
  })

  it('falls back to the mime type when the url has no image extension', async() => {
    const jpeg = await downloadRemoteImage(
      'https://x.test/image',
      fetcherFor(
        {
          ok: true,
          mime: 'image/jpeg',
          data: new Uint8Array([1])
        },
        'https://x.test/image'
      )
    )
    expect(jpeg?.name).toBe('download.jpg')
    const webp = await downloadRemoteImage(
      'https://x.test/image',
      fetcherFor(
        {
          ok: true,
          mime: 'image/webp',
          data: new Uint8Array([1])
        },
        'https://x.test/image'
      )
    )
    expect(webp?.name).toBe('download.webp')
  })

  it('returns null on fetch failures and empty bodies', async() => {
    expect(
      await downloadRemoteImage(
        'https://x.test/image.png',
        fetcherFor({ ok: false, error: 'boom' })
      )
    ).toBeNull()
    expect(
      await downloadRemoteImage(
        'https://x.test/image.png',
        fetcherFor({
          ok: true,
          mime: 'image/png',
          data: new Uint8Array([])
        })
      )
    ).toBeNull()
    expect(
      await downloadRemoteImage('https://x.test/image.png', async() => {
        throw new Error('network down')
      })
    ).toBeNull()
  })
})

describe('isRemoteImageUrl', () => {
  it('accepts only http(s) sources', () => {
    expect(isRemoteImageUrl('https://x.test/a.png')).toBe(true)
    expect(isRemoteImageUrl('http://x.test/a.png')).toBe(true)
    expect(isRemoteImageUrl('data:image/png;base64,AAA')).toBe(false)
    expect(isRemoteImageUrl('/local/path.png')).toBe(false)
    expect(isRemoteImageUrl('file:///tmp/a.png')).toBe(false)
  })
})
