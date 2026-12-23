// Server-side rules for the public contact forms: body = { form, locale, page, company_site, fields: {key: value} }.

// Which questions must be answered is set in the editor and checked in the browser. Here only one thing is asked for:
// a way to answer the visitor. A list of required keys would refuse every message once someone edits the form.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** The question offers Telegram: a handle counts, as in the browser (client.ts). */
const PHONE = /^([\d\s+().-]{6,30}|@\w{4,32})$/

export function validate(input) {
  const errors = {}
  const form = typeof input.form === 'string' ? input.form : ''
  if (!/^[\w-]{1,60}$/.test(form)) errors.form = 'invalid'

  const source = input.fields
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { errors: { ...errors, fields: 'invalid' } }
  }
  const entries = Object.entries(source)
  if (!entries.length || entries.length > 30) errors.fields = 'invalid'

  const fields = {}
  let contact = false
  for (const [key, raw] of entries) {
    if (!/^[\p{L}\p{N}_-]{1,80}$/u.test(key) || typeof raw !== 'string' || raw.length > 4000) {
      errors[key.slice(0, 80)] = 'invalid'
      continue
    }
    const value = raw.trim()
    fields[key] = value
    if (!value) continue
    if (/e-?mail/i.test(key)) {
      if (EMAIL.test(value)) contact = true
      else errors[key] = 'email'
    } else if (/sdt|phone|tel(?!egram)|dien_thoai/i.test(key)) {
      if (PHONE.test(value)) contact = true
      else errors[key] = 'phone'
    }
  }
  if (!contact && !Object.keys(errors).length) errors.contact = 'required'

  return {
    errors,
    data: {
      form,
      locale: input.locale === 'en' ? 'en' : 'vi',
      page: typeof input.page === 'string' ? input.page.slice(0, 300) : null,
      fields,
    },
  }
}
