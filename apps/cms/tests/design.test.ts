// What a page designer may never get onto the public site. Runs in CI without a database.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cleanProps } from '../../../packages/ui/src/grapes/blocks'
import { sanitizeDesignCss, sanitizeDesignHtml, sanitizeProject } from '../src/lib/design'

test('HTML: no script, handler or javascript link survives', () => {
  const out = sanitizeDesignHtml(
    '<body><script>x()</script><img src="x" onerror="x()"><a href="javascript:x()">a</a><a href="//evil.example/x">b</a><iframe src="https://evil.example"></iframe><a href="/ok" target="_blank">c</a></body>',
  )
  assert.doesNotMatch(out, /script|onerror|javascript:|evil\.example|iframe/)
  assert.match(out, /rel="noopener noreferrer"/)
  assert.match(out, /^<div class="dd-design">/)
})

test('CSS: no request to another host, no @import, no way out of <style>', () => {
  const out = sanitizeDesignCss(
    '#a{color:red;background:url(https://evil.example/x)} @import "https://evil.example/y.css"; #b{width:expression(x)} #c{content:"</style>"} @media (max-width:767px){#a{color:blue}}',
  )
  assert.doesNotMatch(out, /evil\.example|@import|expression|<\/style/)
  assert.match(out, /color:red/)
  assert.match(out, /@media/)
  assert.equal(sanitizeDesignCss('#a{color:red'.repeat(1) + ' }}}'), '')
})

test('editor project: script parts are removed', () => {
  const out = JSON.stringify(sanitizeProject({ components: [{ tagName: 'script' }, { onclick: 'x()', script: 'x()', href: 'javascript:x()' }] }))
  assert.doesNotMatch(out, /script|onclick|x\(\)/)
})

test('block settings: only declared keys, and "__proto__" is not a block', () => {
  assert.deepEqual(cleanProps('__proto__', { a: 1 }), {})
  assert.deepEqual(cleanProps('ContactForm', { dangerouslySetInnerHTML: { __html: 'x' } }), {})
})
