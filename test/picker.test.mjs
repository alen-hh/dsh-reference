/**
 * Initialization smoke test for the in-page design-mode composer.
 *
 * The real composer lives in a visited page, so the browser test suite cannot
 * click it. This test still runs the shipped `browserElementPicker` against a
 * minimal DOM shim: it proves the self-contained guest script initializes, can
 * restore a draft with text/chips/screenshots, serializes that draft, and tears
 * the overlay down on cancel without touching a real page.
 *
 * Run with `node test/picker.test.mjs` from the bundle directory.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let nodeId = 0

class FakeNode {
  constructor(nodeType, nodeName) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.parentNode = null
    this.childNodes = []
  }

  appendChild(child) {
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }

  append(...children) {
    for (const child of children) this.appendChild(child)
  }

  insertBefore(child, reference) {
    const index = this.childNodes.indexOf(reference)
    if (index < 0) return this.appendChild(child)
    child.parentNode = this
    this.childNodes.splice(index, 0, child)
    return child
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) this.childNodes.splice(index, 1)
    child.parentNode = null
    return child
  }

  contains(node) {
    for (let current = node; current !== null; current = current.parentNode) {
      if (current === this) return true
    }
    return false
  }

  remove() {
    if (this.parentNode !== null) this.parentNode.removeChild(this)
  }
}

class FakeText extends FakeNode {
  constructor(value) {
    super(3, '#text')
    this.nodeValue = value
  }

  get parentElement() {
    return this.parentNode !== null && this.parentNode.nodeType === 1 ? this.parentNode : null
  }
}

function nodeContains(ancestor, node) {
  for (let current = node; current !== null; current = current.parentNode) {
    if (current === ancestor) return true
  }
  return false
}

class FakeRange {
  constructor() {
    this.startContainer = null
    this.startOffset = 0
    this.endContainer = null
    this.endOffset = 0
    this.collapsed = true
  }

  get commonAncestorContainer() {
    let node = this.startContainer
    while (node !== null) {
      if (nodeContains(node, this.endContainer)) return node
      node = node.parentNode
    }
    return this.startContainer
  }

  selectNodeContents(node) {
    this.startContainer = node
    this.startOffset = 0
    this.endContainer = node
    this.endOffset = node.childNodes.length
    this.collapsed = this.startContainer === this.endContainer && this.startOffset === this.endOffset
  }

  collapse(toStart) {
    if (toStart) {
      this.endContainer = this.startContainer
      this.endOffset = this.startOffset
    } else {
      this.startContainer = this.endContainer
      this.startOffset = this.endOffset
    }
    this.collapsed = true
  }

  setStart(container, offset) {
    this.startContainer = container
    this.startOffset = offset
    this.collapsed = this.startContainer === this.endContainer && this.startOffset === this.endOffset
  }

  setStartAfter(node) {
    const parent = node.parentNode
    this.setStart(parent, parent.childNodes.indexOf(node) + 1)
  }

  setEnd(container, offset) {
    this.endContainer = container
    this.endOffset = offset
    this.collapsed = this.startContainer === this.endContainer && this.startOffset === this.endOffset
  }

  getBoundingClientRect() {
    return { left: 10, top: 10, right: 110, bottom: 30, width: 100, height: 20 }
  }

  cloneRange() {
    const clone = new FakeRange()
    clone.startContainer = this.startContainer
    clone.startOffset = this.startOffset
    clone.endContainer = this.endContainer
    clone.endOffset = this.endOffset
    clone.collapsed = this.collapsed
    return clone
  }

  deleteContents() {
    // The picker only replaces collapsed selections in this test.
  }

  insertNode(node) {
    if (this.startContainer === null) return
    if (this.startContainer.nodeType === 3) {
      const parent = this.startContainer.parentNode
      const value = this.startContainer.nodeValue
      const before = value.slice(0, this.startOffset)
      const after = value.slice(this.startOffset)
      const index = parent.childNodes.indexOf(this.startContainer)
      this.startContainer.nodeValue = before
      const inserted = [node]
      if (after !== '') {
        const tail = new FakeText(after)
        tail.parentNode = parent
        inserted.push(tail)
      }
      node.parentNode = parent
      parent.childNodes.splice(index + 1, 0, ...inserted)
      this.startContainer = parent
      this.startOffset = index + 2
      this.endContainer = parent
      this.endOffset = this.startOffset
      this.collapsed = true
      return
    }
    if (this.startContainer.nodeType === 1) {
      const parent = this.startContainer
      const index = this.startOffset
      node.parentNode = parent
      parent.childNodes.splice(index, 0, node)
      this.startOffset = index + 1
      this.endOffset = index + 1
      this.collapsed = true
    }
  }
}

class FakeSelection {
  constructor() {
    this.range = null
    this.text = ''
  }
  get rangeCount() { return this.range === null ? 0 : 1 }
  get isCollapsed() { return this.range === null || this.range.collapsed }
  getRangeAt() { return this.range }
  toString() { return this.text }
  removeAllRanges() { this.range = null }
  addRange(range) { this.range = range }
  collapseToEnd() { if (this.range !== null) this.range.collapse(false) }
}

class FakeElement extends FakeNode {
  constructor(tagName) {
    super(1, tagName.toUpperCase())
    this.tagName = tagName.toUpperCase()
    this.id = ++nodeId
    this.style = { cssText: '', display: '', left: '', top: '', width: '', height: '' }
    this.dataset = {}
    this.attributes = {}
    this.className = ''
    this.classList = []
    this.textContent = ''
    this.hidden = false
    this.contentEditable = 'inherit'
    this.spellcheck = true
    this.isConnected = true
    this.listeners = new Map()
    this.shadowRoot = null
    this.value = ''
  }

  get children() {
    return this.childNodes.filter(child => child.nodeType === 1)
  }

  get parentElement() {
    return this.parentNode !== null && this.parentNode.nodeType === 1 ? this.parentNode : null
  }

  appendChild(child) {
    child.parentNode = this
    child.isConnected = this.isConnected
    this.childNodes.push(child)
    return child
  }

  append(...children) {
    for (const child of children) this.appendChild(child)
  }

  insertBefore(child, reference) {
    const index = this.childNodes.indexOf(reference)
    if (index < 0) return this.appendChild(child)
    child.parentNode = this
    this.childNodes.splice(index, 0, child)
    return child
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) this.childNodes.splice(index, 1)
    child.parentNode = null
    return child
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value)
    if (name === 'class') {
      this.className = String(value)
      this.classList = String(value).split(/\s+/).filter(Boolean)
    }
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null
  }

  addEventListener(type, listener) {
    const bucket = this.listeners.get(type) ?? new Set()
    bucket.add(listener)
    this.listeners.set(type, bucket)
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type, event) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  attachShadow() {
    const shadow = new FakeShadow(this)
    this.shadowRoot = shadow
    return shadow
  }

  querySelector() { return null }
  querySelectorAll() { return [] }
  closest() { return null }
  focus() { this.focused = true }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }
  }
  getRootNode() { return this }
}

class FakeShadow {
  constructor(host) {
    this.host = host
    this.childNodes = []
    this.adoptedStyleSheets = []
  }
  append(...children) {
    for (const child of children) {
      child.parentNode = this
      this.childNodes.push(child)
    }
  }
  appendChild(child) {
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  removeChild(child) {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) this.childNodes.splice(index, 1)
    child.parentNode = null
    return child
  }
  querySelector() { return null }
}

function createDom() {
  const documentElement = new FakeElement('html')
  documentElement.isConnected = true
  const selection = new FakeSelection()
  const document = {
    documentElement,
    title: 'Test page',
    body: new FakeElement('body'),
    createElement: tagName => new FakeElement(tagName),
    createTextNode: value => new FakeText(value),
    createDocumentFragment: () => new FakeNode(11, '#document-fragment'),
    createRange: () => new FakeRange(),
    getSelection: () => selection,
    addEventListener() {},
    removeEventListener() {},
    elementFromPoint: () => null,
  }
  const listeners = new Map()
  const window = {
    innerWidth: 1200,
    innerHeight: 800,
    location: { href: 'https://example.com/' },
    getSelection: () => selection,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener(type, listener) {
      const bucket = listeners.get(type) ?? new Set()
      bucket.add(listener)
      listeners.set(type, bucket)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    dispatch(type, event) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
    setTimeout,
    clearTimeout,
  }
  return { document, window, documentElement }
}

function requireStub(id) {
  if (id === 'react') {
    return {
      createElement: () => null,
      Fragment: 'Fragment',
      useState: () => [null, () => {}],
      useEffect: () => {},
      useRef: () => ({ current: null }),
    }
  }
  if (id === 'react-dom') return { createPortal: node => node }
  throw new Error(`unexpected module request: ${id}`)
}

function loadPlugin(dom) {
  const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let plugin
  dom.window.__ModuleLoader__ = {
    load: (module) => { plugin = module.factory(requireStub) },
  }
  const Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 }
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'Node', 'console', code)(dom.window, dom.document, Node, console)
  assert.ok(plugin, 'client.js must register one module')
  return plugin
}

const dom = createDom()
const plugin = loadPlugin(dom)
const info = { url: 'https://example.com/', title: 'Test page', tag: 'div', attrs: { id: 'a' }, text: 'First' }
const pending = plugin.__test.browserElementPicker({
  lang: 'en',
  accent: '#4D6BFE',
  prefill: {
    draft: {
      segments: [
        { type: 'text', text: 'Hello ' },
        { type: 'element', info },
        { type: 'text', text: ' world' },
      ],
      screenshotTokens: ['shot-1'],
    },
    screenshots: [{
      token: 'shot-1',
      thumbUrl: 'data:image/png;base64,AAAA',
      name: 'page-region-1.png',
    }],
  },
})

const api = dom.window.__dshBrowserElementPicker
assert.ok(api && typeof api.cancel === 'function', 'the guest picker exposes its cancel API')
assert.equal(dom.documentElement.childNodes.length, 1, 'the overlay host is mounted')
api.cancel()
const result = await pending
assert.equal(result.action, 'exit')
assert.equal(result.draft.segments.length, 3)
assert.deepEqual(result.draft.segments[0], { type: 'text', text: 'Hello ' })
assert.deepEqual(result.draft.segments[1], { type: 'element', info })
assert.deepEqual(result.draft.segments[2], { type: 'text', text: ' world' })
assert.deepEqual(result.draft.screenshotTokens, ['shot-1'])
assert.equal(dom.documentElement.childNodes.length, 0, 'the overlay host is removed')
assert.equal(dom.window.__dshBrowserElementPicker, undefined, 'the global API is removed')

process.stdout.write('picker smoke: initialization, restore, serialize, cancel passed\n')


// Every click inserts at the caret; two ordinary clicks produce two chips.
{
  const dom2 = createDom()
  const plugin2 = loadPlugin(dom2)
  const page = new FakeElement('button')
  page.setAttribute('id', 'go')
  page.innerText = 'Go'
  page.outerHTML = '<button id="go">Go</button>'
  page.isConnected = true
  dom2.document.elementFromPoint = () => page
  const pending2 = plugin2.__test.browserElementPicker({ lang: 'en', accent: '#4D6BFE' })
  const api2 = dom2.window.__dshBrowserElementPicker
  const event = (x, y, shiftKey, buttons) => ({
    clientX: x,
    clientY: y,
    button: 0,
    buttons,
    shiftKey,
    target: page,
    composedPath: () => [page],
    preventDefault() {},
    stopImmediatePropagation() {},
  })
  dom2.window.dispatch('pointerdown', event(20, 20, false, 1))
  dom2.window.dispatch('pointerup', event(20, 20, false, 0))
  dom2.window.dispatch('pointerdown', event(40, 40, false, 1))
  dom2.window.dispatch('pointerup', event(40, 40, false, 0))
  api2.cancel()
  const result2 = await pending2
  assert.equal(result2.action, 'exit')
  const elements2 = result2.draft.segments.filter(segment => segment.type === 'element')
  assert.equal(elements2.length, 2)
  assert.equal(elements2[0].info.tag, 'button')
  assert.equal(elements2[0].info.attrs.id, 'go')
  assert.equal(elements2[0].info.text, 'Go')
}

// A dragged region ends the picker with a capture request and rect.
{
  const dom3 = createDom()
  const plugin3 = loadPlugin(dom3)
  const page = dom3.document.body
  page.isConnected = true
  const pending3 = plugin3.__test.browserElementPicker({ lang: 'en', accent: '#4D6BFE' })
  const event = (x, y, buttons) => ({
    clientX: x,
    clientY: y,
    button: 0,
    buttons,
    shiftKey: false,
    target: page,
    composedPath: () => [page],
    preventDefault() {},
    stopImmediatePropagation() {},
  })
  dom3.window.dispatch('pointerdown', event(10, 10, 1))
  dom3.window.dispatch('pointermove', event(100, 100, 1))
  dom3.window.dispatch('pointerup', event(100, 100, 0))
  const result3 = await pending3
  assert.equal(result3.action, 'capture')
  assert.deepEqual(result3.rect, { x: 10, y: 10, width: 90, height: 90 })
  assert.deepEqual(result3.draft, { segments: [], screenshotTokens: [] })
  dom3.window.dispatch('click', { preventDefault() {}, stopImmediatePropagation() {} })
}

process.stdout.write('picker smoke: click, multi-click, drag-capture passed\n')


// A click inserts at the saved caret, not at the start of the composer.
{
  const dom4 = createDom()
  const plugin4 = loadPlugin(dom4)
  const pending4 = plugin4.__test.browserElementPicker({
    lang: 'en',
    accent: '#4D6BFE',
    prefill: {
      draft: { segments: [{ type: 'text', text: 'Hello world' }], screenshotTokens: [] },
      screenshots: [],
    },
  })
  const api4 = dom4.window.__dshBrowserElementPicker
  const host = dom4.documentElement.childNodes[0]
  const panel = host.shadowRoot.childNodes.find(node => node.className === 'panel')
  const editor = panel.childNodes.find(node => node.className === 'editor')
  const textNode = editor.childNodes[0]
  assert.equal(textNode.nodeValue, 'Hello world')
  const caret = dom4.document.createRange()
  caret.setStart(textNode, 5)
  caret.collapse(true)
  const selection = dom4.window.getSelection()
  selection.removeAllRanges()
  selection.addRange(caret)
  editor.dispatch('keyup', {})
  const page = new FakeElement('button')
  page.setAttribute('id', 'go')
  page.innerText = 'Go'
  page.outerHTML = '<button id="go">Go</button>'
  page.isConnected = true
  dom4.document.elementFromPoint = () => page
  const event = (type, buttons) => ({
    clientX: 20,
    clientY: 20,
    button: 0,
    buttons,
    shiftKey: false,
    target: page,
    composedPath: () => [page],
    preventDefault() {},
    stopImmediatePropagation() {},
  })
  dom4.window.dispatch('pointerdown', event('pointerdown', 1))
  dom4.window.dispatch('pointerup', event('pointerup', 0))
  api4.cancel()
  const result4 = await pending4
  assert.equal(result4.action, 'exit')
  assert.equal(result4.draft.segments.length, 3)
  assert.equal(result4.draft.segments[0].type, 'text')
  assert.equal(result4.draft.segments[0].text, 'Hello')
  assert.equal(result4.draft.segments[1].type, 'element')
  assert.equal(result4.draft.segments[2].type, 'text')
  assert.ok(result4.draft.segments[2].text.includes('world'))
  assert.equal(result4.draft.segments[1].info.attrs.id, 'go')
}

process.stdout.write('picker smoke: caret-position insert passed\n')

// A web selection shows the in-page quote pill and resolves the quote result.
{
  const dom5 = createDom()
  const plugin5 = loadPlugin(dom5)
  dom5.document.title = 'Test page'
  dom5.window.location.href = 'https://example.com/page'
  const selection = dom5.window.getSelection()
  const range = dom5.document.createRange()
  range.setStart(dom5.document.body, 0)
  range.setEnd(dom5.document.body, 1)
  selection.addRange(range)
  selection.text = 'Hello web'
  const pending5 = plugin5.__test.browserPageQuote({ lang: 'zh', label: '引用文本', accent: '#4D6BFE' })
  const api5 = dom5.window.__dshBrowserQuote
  assert.ok(api5 && typeof api5.hide === 'function')
  dom5.window.dispatch('pointerup', {})
  await new Promise(resolve => setTimeout(resolve, 5))
  const host5 = dom5.documentElement.childNodes.find(node => node.getAttribute && node.getAttribute('data-dsh-browser-quote') !== null)
  assert.ok(host5, 'the page quote host is mounted')
  const pill = host5.shadowRoot.childNodes.find(node => node.className === 'pill')
  assert.equal(pill.style.display, 'block')
  pill.dispatch('click', { preventDefault() {}, stopPropagation() {} })
  const result5 = await pending5
  assert.equal(result5.action, 'quote')
  assert.equal(result5.text, 'Hello web')
  assert.equal(result5.title, 'Test page')
  assert.equal(result5.url, 'https://example.com/page')
  assert.equal(dom5.documentElement.childNodes.includes(host5), false)
  assert.equal(dom5.window.__dshBrowserQuote, undefined)
}

process.stdout.write('picker smoke: web selection quote passed\n')

