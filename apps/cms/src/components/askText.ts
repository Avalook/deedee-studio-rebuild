/**
 * Asks for one line of text. Used instead of window.prompt(), which does nothing inside the DeeDee Studio app.
 * Resolves with the trimmed text, or null when the question was closed or left empty.
 */
export function askText(question: string, initial = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const box = document.createElement('dialog')
    box.setAttribute('aria-label', question)
    box.style.cssText =
      'margin:auto;width:min(440px,90vw);padding:24px;border:0;border-radius:12px;background:#fff;color:#1b1333;font:16px/1.5 system-ui,sans-serif;box-shadow:0 20px 60px rgb(0 0 0/.35)'
    const form = document.createElement('form')
    form.method = 'dialog'
    const label = document.createElement('label')
    label.textContent = question
    label.style.cssText = 'display:block;font-weight:600'
    const input = document.createElement('input')
    input.value = initial
    input.style.cssText =
      'display:block;box-sizing:border-box;width:100%;margin:12px 0 20px;padding:10px 12px;border:1px solid #8b84a3;border-radius:8px;background:#fff;color:inherit;font:inherit;font-weight:400'
    label.append(input)
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;justify-content:flex-end;gap:12px'
    const button = (text: string, look: string) => {
      const b = document.createElement('button')
      b.textContent = text
      b.style.cssText = `padding:10px 18px;border-radius:8px;font:inherit;font-weight:600;cursor:pointer;${look}`
      return b
    }
    const cancel = button('Bỏ qua', 'border:1px solid #8b84a3;background:#fff;color:inherit')
    cancel.type = 'button'
    cancel.onclick = () => box.close()
    const ok = button('Đồng ý', 'border:1px solid #5b2bb5;background:#5b2bb5;color:#fff')
    ok.value = 'ok'
    row.append(cancel, ok)
    form.append(label, row)
    box.append(form)
    box.addEventListener('close', () => {
      box.remove()
      resolve(box.returnValue === 'ok' ? input.value.trim() || null : null)
    })
    // Keys typed here are not shortcuts for the editor behind.
    box.addEventListener('keydown', (event) => event.stopPropagation())
    document.body.append(box)
    box.showModal()
    input.select()
  })
}
