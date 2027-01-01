import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyFormattedInputChange,
  formatNumericInput,
  formatOrderPriceForInput,
  formatQtyForInput,
  parseNumericInput,
  parseOrderInput
} from '../src/uiFormat.ts'

test('formatNumericInput formats integers with thousands commas and strips invalid chars', () => {
  assert.equal(formatNumericInput(''), '')
  assert.equal(formatNumericInput('384308'), '384,308')
  assert.equal(formatNumericInput('1000000'), '1,000,000')
  assert.equal(formatNumericInput('001234'), '1,234')
  assert.equal(formatNumericInput('000'), '0')
  assert.equal(formatNumericInput('-38,43a08.99'), '38,430,899')
})

test('formatNumericInput preserves decimal typing states and blocks negatives/extra dots', () => {
  const opts = { allowDecimal: true }
  assert.equal(formatNumericInput('12345.67', opts), '12,345.67')
  assert.equal(formatNumericInput('12345.', opts), '12,345.')
  assert.equal(formatNumericInput('12345.50', opts), '12,345.50')
  assert.equal(formatNumericInput('.5', opts), '0.5')
  assert.equal(formatNumericInput('.', opts), '0.')
  assert.equal(formatNumericInput('1234.5.6', opts), '1,234.56')
  assert.equal(formatNumericInput('-9876.54', opts), '9,876.54')
  assert.equal(formatNumericInput('00123.40', opts), '123.40')
  assert.equal(formatNumericInput('12345.6789', { allowDecimal: true, maxDecimals: 2 }), '12,345.67')
})

test('parseNumericInput and parseOrderInput strip commas and reject negatives or junk', () => {
  assert.equal(parseNumericInput('384,308'), 384308)
  assert.equal(parseNumericInput('12,345.'), 12345)
  assert.equal(parseNumericInput('12,345.67'), 12345.67)
  assert.equal(parseNumericInput(''), null)
  assert.equal(parseNumericInput('   '), null)
  assert.equal(parseNumericInput('.'), null)
  assert.equal(parseNumericInput('-100'), null)
  assert.equal(parseNumericInput('12,3ab'), null)

  assert.equal(parseOrderInput(''), null)
  assert.equal(parseOrderInput('   '), null)
  assert.equal(parseOrderInput('1,234,567'), 1234567)
  assert.equal(parseOrderInput('1,234.5'), 1234.5)
  assert.equal(parseOrderInput('-500'), 'invalid')
  assert.equal(parseOrderInput('1.2.3'), 'invalid')
  assert.equal(parseOrderInput('abc'), 'invalid')
})

test('applyFormattedInputChange keeps caret aligned and deletes preceding digit on comma backspace', () => {
  // Typing a 4th digit adds a comma and shifts caret past the new digit.
  assert.deepEqual(
    applyFormattedInputChange('123', '1234', 4, { allowDecimal: false }),
    { value: '1,234', cursor: 5 }
  )
  // Inserting in the middle keeps caret right after the inserted digit.
  assert.deepEqual(
    applyFormattedInputChange('12,345', '126,345', 3, { allowDecimal: false }),
    { value: '126,345', cursor: 3 }
  )
  // Backspacing directly over a comma deletes the digit before it.
  assert.deepEqual(
    applyFormattedInputChange('1,234', '1234', 1, { allowDecimal: false }),
    { value: '234', cursor: 0 }
  )
  // Leading dot in decimal mode prepends '0' and keeps caret after '0.'.
  assert.deepEqual(
    applyFormattedInputChange('', '.', 1, { allowDecimal: true }),
    { value: '0.', cursor: 2 }
  )
  // Stripping leading zeros adjusts caret naturally.
  assert.deepEqual(
    applyFormattedInputChange('0', '05', 2, { allowDecimal: false }),
    { value: '5', cursor: 1 }
  )
})

test('preset amounts, quantities, and order prices format cleanly and round-trip via parser', () => {
  const cash = 1_537_232
  for (const frac of [0.1, 0.25, 0.5, 1]) {
    const amt = frac >= 1 ? cash : Math.min(cash, Math.max(10_000, Math.floor(cash * frac)))
    const formatted = formatNumericInput(String(amt), { allowDecimal: false })
    assert.equal(formatted, amt.toLocaleString('ko-KR'))
    assert.equal(parseNumericInput(formatted), amt)
  }

  assert.equal(formatQtyForInput(1234.567), '1,234.56')
  assert.equal(parseNumericInput(formatQtyForInput(1234.567)), 1234.56)
  assert.equal(formatQtyForInput(0), '')

  assert.equal(formatOrderPriceForInput(384308.4), '384,308')
  assert.equal(parseOrderInput(formatOrderPriceForInput(384308.4)), 384308)
  assert.equal(formatOrderPriceForInput(950.44), '950.4')
  assert.equal(parseOrderInput(formatOrderPriceForInput(950.44)), 950.4)
  assert.equal(formatOrderPriceForInput(null), '')
})
