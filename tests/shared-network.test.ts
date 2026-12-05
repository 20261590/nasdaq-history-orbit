import { describe, expect, it } from 'vitest'
import { publicHostname } from '../src/shared/utils/network'

describe('public hostname normalization', () => {
  it.each([
    ['123.example.com', '123.example.com'],
    ['0xbeef.com', '0xbeef.com'],
    ['BÜCHER.DE.', 'xn--bcher-kva.de'],
    ['8.8.8.8', '8.8.8.8'],
    ['[2606:4700:4700:0:0:0:0:1111]', '2606:4700:4700::1111'],
  ])('normalizes the public hostname or literal %s', (input, expected) => {
    expect(publicHostname(input)).toBe(expected)
  })

  it.each([
    '0x08080808', '134744072', '010.010.010.010', '8.8.8',
    '2001:db8::1', '[::ffff:8.8.8.8]',
  ])('rejects ambiguous or ineligible IP literal %s', (input) => {
    expect(publicHostname(input)).toBeNull()
  })
})
