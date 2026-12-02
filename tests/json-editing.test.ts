import { describe, expect, it } from 'vitest'
import {
  jsonClosingEdit,
  jsonIndentEdit,
  jsonNewlineEdit,
  type TextEdit,
} from '../src/renderer/src/jsonEditing'

function apply(text: string, edit: TextEdit | null) {
  expect(edit).not.toBeNull()
  const result = text.slice(0, edit!.start) + edit!.text + text.slice(edit!.end)
  return {
    text: result,
    selected: result.slice(edit!.selectionStart, edit!.selectionEnd),
    caret: edit!.selectionStart,
  }
}

describe('JSON body indentation', () => {
  it('opens an indented line between matching object and array brackets', () => {
    expect(apply('{}', jsonNewlineEdit('{}', 1, 1))).toEqual({
      text: '{\n  \n}',
      selected: '',
      caret: 4,
    })
    const source = '{\n  "items": [  ]\n}'
    const position = source.indexOf('[') + 1
    expect(apply(source, jsonNewlineEdit(source, position, position))).toEqual({
      text: '{\n  "items": [\n    \n  ]\n}',
      selected: '',
      caret: position + 5,
    })
  })

  it('uses JSON depth for new lines and aligns existing closing brackets', () => {
    const source = '{"items":[{"ok":true},'
    expect(apply(source, jsonNewlineEdit(source, source.length, source.length)).text).toBe(
      source + '\n    ',
    )
    expect(apply('{"ok":true}', jsonNewlineEdit('{"ok":true}', 10, 10)).text).toBe('{"ok":true\n}')
    const selection = '{"items":[replace]}'
    expect(apply(selection, jsonNewlineEdit(selection, 10, 17)).text).toBe('{"items":[\n    \n  ]}')
  })

  it('ignores brackets in escaped strings and preserves environment placeholders', () => {
    const source = '{"text":"\\\" [ { \\\\ ","count":{{count}},'
    expect(apply(source, jsonNewlineEdit(source, source.length, source.length)).text).toBe(
      source + '\n  ',
    )
    const inString = '{"text":"[ {'
    expect(jsonNewlineEdit(inString, inString.length, inString.length)).toBeNull()
    const inVariable = '{"count":{{cou'
    expect(jsonNewlineEdit(inVariable, inVariable.length, inVariable.length)).toBeNull()
  })

  it('dedents typed closing brackets only on blank lines with a matching opening bracket', () => {
    const source = '{\n  "items": [\n    '
    expect(apply(source, jsonClosingEdit(source, source.length, source.length, ']')).text).toBe(
      '{\n  "items": [\n  ]',
    )
    expect(jsonClosingEdit(source, source.length, source.length, '}')).toBeNull()
    expect(jsonClosingEdit('{"text":"  ', 11, 11, '}')).toBeNull()
    expect(jsonClosingEdit('    ', 4, 4, '}')).toBeNull()
    expect(jsonClosingEdit('{\n  ', 2, 4, '}')).toBeNull()
  })

  it('indents and outdents selected lines while preserving values and the selection', () => {
    const source = '{\n  "id": 9007199254740993,\n  "amount": 1.2300\n}'
    const start = source.indexOf('"id"')
    const end = source.indexOf('\n}')
    const edit = jsonIndentEdit(source, start, end, false)
    const result = apply(source, edit)
    expect(result.text).toBe('{\n    "id": 9007199254740993,\n    "amount": 1.2300\n}')
    expect(result.selected).toBe('"id": 9007199254740993,\n    "amount": 1.2300')
    const restored = apply(
      result.text,
      jsonIndentEdit(result.text, edit.selectionStart, edit.selectionEnd, true),
    )
    expect(restored.text).toBe(source)
    expect(restored.selected).toBe(source.slice(start, end))
  })

  it('excludes a line whose start is the end of a selection', () => {
    const source = '{\n  "a": 1,\n  "b": 2\n}'
    const end = source.indexOf('  "b"')
    expect(apply(source, jsonIndentEdit(source, 2, end, false)).text).toBe(
      '{\n    "a": 1,\n  "b": 2\n}',
    )
  })

  it('supports empty lines, tabs, short indentation and cursors within removed whitespace', () => {
    expect(apply('', jsonIndentEdit('', 0, 0, false))).toEqual({
      text: '  ',
      selected: '',
      caret: 2,
    })
    expect(apply('  "a": 1', jsonIndentEdit('  "a": 1', 1, 1, true)).caret).toBe(0)
    const source = '\t"a": 1,\n "b": 2,\n"c": 3'
    expect(apply(source, jsonIndentEdit(source, 0, source.length, true)).text).toBe(
      '"a": 1,\n"b": 2,\n"c": 3',
    )
    expect(apply('\n  ', jsonIndentEdit('\n  ', 0, 0, true)).text).toBe('\n  ')
    expect(apply('  a\n  b', jsonIndentEdit('  a\n  b', 1, 5, true)).selected).toBe('a\n')
  })

  it('bounds indentation for deeply nested input', () => {
    const source = '['.repeat(500)
    const edit = jsonNewlineEdit(source, source.length, source.length)!
    expect(edit.text).toBe('\n' + ' '.repeat(80))
  })
})
