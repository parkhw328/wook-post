export type TextEdit = {
  start: number
  end: number
  text: string
  selectionStart: number
  selectionEnd: number
}

const indent = (depth: number) => '  '.repeat(Math.min(Math.max(depth, 0), 40))
const closingFor = (opening: string) => (opening === '{' ? '}' : ']')

function contextAt(text: string, position: number) {
  const stack: string[] = []
  let inString = false
  for (let index = 0; index < position; index++) {
    const character = text[index]
    if (inString) {
      if (character === '\\') index++
      else if (character === '"') inString = false
    } else if (character === '"') inString = true
    else if (character === '{' && text[index + 1] === '{') {
      // Environment placeholders are values, not nested JSON objects.
      const end = text.indexOf('}}', index + 2)
      if (end < 0 || end + 2 > position) return { stack, inString: true }
      index = end + 1
    } else if (character === '{' || character === '[') stack.push(character)
    else if (stack.length && character === closingFor(stack[stack.length - 1])) stack.pop()
  }
  return { stack, inString }
}

export function jsonNewlineEdit(text: string, start: number, end: number): TextEdit | null {
  const { stack, inString } = contextAt(text, start)
  if (inString) return null
  const whitespace = text.slice(end).match(/^[ \t]*/)![0].length
  const next = text[end + whitespace]
  const opening = stack[stack.length - 1]
  const beforeClosing = stack.length > 0 && next === closingFor(opening)
  const betweenPair = beforeClosing && text.slice(0, start).trimEnd().endsWith(opening)
  const insertion = '\n' + indent(stack.length - (beforeClosing && !betweenPair ? 1 : 0))
  const caret = start + insertion.length
  return {
    start,
    end: end + whitespace,
    text: insertion + (betweenPair ? '\n' + indent(stack.length - 1) : ''),
    selectionStart: caret,
    selectionEnd: caret,
  }
}

export function jsonClosingEdit(
  text: string,
  start: number,
  end: number,
  closing: '}' | ']',
): TextEdit | null {
  const lineStart = text.slice(0, start).lastIndexOf('\n') + 1
  if (start !== end || !/^[ \t]*$/.test(text.slice(lineStart, start))) return null
  const { stack, inString } = contextAt(text, start)
  if (inString || !stack.length || closing !== closingFor(stack[stack.length - 1])) return null
  const insertion = indent(stack.length - 1) + closing
  const caret = lineStart + insertion.length
  return {
    start: lineStart,
    end,
    text: insertion,
    selectionStart: caret,
    selectionEnd: caret,
  }
}

export function jsonIndentEdit(
  text: string,
  start: number,
  end: number,
  outdent: boolean,
): TextEdit {
  if (start === end && !outdent)
    return { start, end, text: '  ', selectionStart: start + 2, selectionEnd: start + 2 }

  const lineStart = text.slice(0, start).lastIndexOf('\n') + 1
  // A selection ending at the next line's start does not include that line.
  const lastPosition = end > start && text[end - 1] === '\n' ? end - 1 : end
  const nextNewline = text.indexOf('\n', lastPosition)
  const lineEnd = nextNewline < 0 ? text.length : nextNewline
  const changes: { at: number; removed: number; added: number }[] = []
  let offset = lineStart
  const lines = text.slice(lineStart, lineEnd).split('\n')
  const replacement = lines.map((line) => {
    const removed = outdent ? (line.match(/^(?:\t| {1,2})/)?.[0].length ?? 0) : 0
    changes.push({ at: offset, removed, added: outdent ? 0 : 2 })
    offset += line.length + 1
    return outdent ? line.slice(removed) : '  ' + line
  })
  const move = (position: number) => {
    let delta = 0
    for (const { at, removed, added } of changes) {
      if (position < at) break
      if (position < at + removed) return at + delta
      delta += added - removed
    }
    return position + delta
  }
  return {
    start: lineStart,
    end: lineEnd,
    text: replacement.join('\n'),
    selectionStart: move(start),
    selectionEnd: move(end),
  }
}
