const $ = (selector) => document.querySelector(selector)
const form = $('#activate form')
const bad = $('#activate .bad')

function show({ step, text, denied, cancel }) {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== step
  if (step === 'loading') $('#text').textContent = text
  if (step === 'problem') $('#why').textContent = text
  $('#newcode').hidden = !denied
  $('#cancel').hidden = !cancel
  if (step === 'activate') form.code.focus()
}
$('#newcode').addEventListener('click', () => window.deedee.newCode())
$('#cancel').addEventListener('click', () => window.deedee.cancel())

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const button = form.querySelector('button')
  button.disabled = true
  bad.textContent = ''
  const problem = await window.deedee.activate(form.code.value)
  button.disabled = false
  if (problem) bad.textContent = problem
  else form.reset()
})
$('#retry').addEventListener('click', () => window.deedee.retry())
$('#logs').addEventListener('click', () => window.deedee.logs())

window.deedee.onScreen(show)
window.deedee.screen().then(show)
