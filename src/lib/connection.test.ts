import { describe, expect, it } from 'vitest'
import { normalizePaperlessUrl } from './connection'

describe('normalizePaperlessUrl', () => {
  it.each([
    ['paperless.example.com', 'https://paperless.example.com'],
    ['http://nas:8000/', 'http://nas:8000'],
    ['https://example.com/dashboard', 'https://example.com'],
    ['https://example.com/paperless/documents/12/details', 'https://example.com/paperless'],
    ['https://example.com/paperless/api/', 'https://example.com/paperless'],
  ])('%s', (input, expected) => {
    expect(normalizePaperlessUrl(input)).toBe(expected)
  })
  it('rejects nonsense', () => {
    expect(() => normalizePaperlessUrl('not a url')).toThrow()
  })
})
