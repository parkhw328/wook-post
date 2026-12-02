import { useId, useImperativeHandle, useRef, type Ref } from 'react'
import { formatJson } from '../../shared/json'
import { jsonClosingEdit, jsonIndentEdit, jsonNewlineEdit, type TextEdit } from './jsonEditing'

export type JsonBodyEditorHandle = { format: () => void }

export function JsonBodyEditor({
  ref,
  value,
  onChange,
  onError,
}: {
  ref: Ref<JsonBodyEditorHandle>
  value: string
  onChange: (value: string) => void
  onError: (message: string) => void
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const escapeTab = useRef(false)
  const hintId = useId()

  const applyEdit = (edit: TextEdit) => {
    const input = textarea.current!
    input.focus()
    if (input.value.slice(edit.start, edit.end) !== edit.text) {
      input.setSelectionRange(edit.start, edit.end)
      // Chromium's editing command keeps automatic edits in native undo/redo history.
      if (!document.execCommand('insertText', false, edit.text)) {
        input.setRangeText(edit.text, edit.start, edit.end, 'end')
        onChange(input.value)
      }
    }
    input.setSelectionRange(edit.selectionStart, edit.selectionEnd)
  }
  const format = () => {
    const input = textarea.current!
    try {
      const text = formatJson(input.value)
      applyEdit({
        start: 0,
        end: input.value.length,
        text,
        selectionStart: Math.min(input.selectionStart, text.length),
        selectionEnd: Math.min(input.selectionEnd, text.length),
      })
    } catch {
      onError('JSON 형식을 확인하세요. 환경 변수는 전송 시 치환됩니다.')
    }
  }
  useImperativeHandle(ref, () => ({ format }))

  return (
    <>
      <textarea
        ref={textarea}
        className="body-editor"
        aria-label="요청 본문"
        aria-describedby={hintId}
        spellCheck={false}
        placeholder={'{\n  "message": "Hello, wPost!"\n}'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => (escapeTab.current = false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          if (event.key === 'Escape') {
            escapeTab.current = true
            return
          }
          if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
          const allowTab = escapeTab.current
          escapeTab.current = false
          if (
            (event.ctrlKey || event.metaKey) &&
            event.shiftKey &&
            event.key.toLowerCase() === 'f'
          ) {
            event.preventDefault()
            format()
            return
          }
          if (event.ctrlKey || event.metaKey || event.altKey) return
          const { value: text, selectionStart: start, selectionEnd: end } = event.currentTarget
          let edit: TextEdit | null = null
          if (event.key === 'Tab' && !allowTab)
            edit = jsonIndentEdit(text, start, end, event.shiftKey)
          else if (event.key === 'Enter') edit = jsonNewlineEdit(text, start, end)
          else if (event.key === '}' || event.key === ']')
            edit = jsonClosingEdit(text, start, end, event.key)
          if (edit) {
            event.preventDefault()
            applyEdit(edit)
          }
        }}
        onPaste={(event) => {
          const input = event.currentTarget
          const remainder =
            input.value.slice(0, input.selectionStart) + input.value.slice(input.selectionEnd)
          if (remainder.trim()) return
          const pasted = event.clipboardData.getData('text/plain')
          let text: string
          try {
            text = formatJson(pasted)
          } catch {
            return
          }
          event.preventDefault()
          applyEdit({
            start: 0,
            end: input.value.length,
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
          })
        }}
      />
      <p className="editor-note" id={hintId}>
        Tab / Shift+Tab 들여쓰기 · Esc 다음 Tab으로 이동
      </p>
    </>
  )
}
