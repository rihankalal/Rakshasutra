import { expect, test } from '@playwright/test'
import { STRINGS } from '../src/strings.js'

test('every language has every piece of text', () => {
  const keys = Object.keys(STRINGS.en).sort()
  for (const lang of ['hi', 'mr']) expect(Object.keys(STRINGS[lang]).sort()).toEqual(keys)
})
