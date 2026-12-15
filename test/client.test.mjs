/**
 * Headless check of the merged reference Client module.
 *
 * The plugin has no build step and the real selection lives in the live page, so
 * this test runs the shipped `client.js` against a minimal DOM shim. It proves:
 *
 * - the one module registers both sources and the shared copy;
 * - the quote command refuses non-quotable selections and projects every quote
 *   source — conversation text, a Sidebar file preview, and an xterm terminal
 *   selection — with the text and insertion call they should;
 * - the element `<dom_info>` / `<user_input>` rules turn a sent message back
 *   into a chip label and the user's own words;
 * - the desktop-only element command and tab menu appear only with the desktop
 *   browser carrier.
 *
 * Run with `node test/client.test.mjs` from the bundle directory.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const TEXT_NODE = 3
const ELEMENT_NODE = 1
const FRAGMENT_NODE = 11

/** Selector predicates the plugin actually uses, including the decorations it skips. */
const PREDICATES = {
  '.katex-mathml': element => (element.classes ?? []).includes('katex-mathml'),
  '.sr-only': element => (element.classes ?? []).includes('sr-only'),
  '.line': element => (element.classes ?? []).includes('line'),
  'pre .line': element => (element.classes ?? []).includes('line') && hasAncestor(element, 'PRE'),
  '[hidden]': element => element.hidden === true,
  '[aria-hidden="true"]:not(.katex-html)': element => element.ariaHidden === true,
  '[data-text-interaction-exclude]': element => element.excluded === true,
  '[data-text-interaction-source]': element => element.source === true,
  '[data-conversation-session]': element => element.session !== undefined,
  '[data-textpreview-content]': element => element.previewContent === true,
  '[data-textpreview-url]': element => element.previewUrl !== undefined,
  '[data-textpreview-line]': element => element.line !== undefined,
  '[data-sidebar-right-session]': element => element.sidebarSession !== undefined,
  '[data-code-preview]': element => element.codePreview === true,
  '.xterm': element => (element.classes ?? []).includes('xterm'),
  '.xterm-selection': element => (element.classes ?? []).includes('xterm-selection'),
  '[contenteditable="true"]': element => element.editable === true,
  input: element => element.tagName === 'INPUT',
  textarea: element => element.tagName === 'TEXTAREA',
  select: element => element.tagName === 'SELECT',
  button: element => element.tagName === 'BUTTON',
}

function hasAncestor(element, tagName) {
  for (let current = element.parentElement; current !== null; current = current.parentElement) {
    if (current.tagName === tagName) return true
  }
  return false
}

function matches(element, selector) {
  return selector.split(',').some((raw) => {
    const part = raw.trim()
    const predicate = PREDICATES[part]
    return predicate === undefined ? false : predicate(element)
  })
}

function element(tagName, props = {}, children = []) {
  const dataset = {}
  if (props.session !== undefined) dataset.conversationSession = props.session
  if (props.sidebarSession !== undefined) dataset.sidebarRightSession = props.sidebarSession
  if (props.previewUrl !== undefined) dataset.textpreviewUrl = props.previewUrl
  if (props.line !== undefined) dataset.textpreviewLine = String(props.line)
  const node = {
    nodeType: ELEMENT_NODE,
    tagName,
    childNodes: [],
    parentElement: null,
    ...props,
    dataset,
    matches(selector) { return matches(node, selector) },
    dispatchEvent(event) {
      if (event.type === 'copy' && typeof node.onCopy === 'function') {
        node.onCopy(event)
        return true
      }
      return true
    },
    closest(selector) {
      for (let current = node; current !== null; current = current.parentElement) {
        if (current.nodeType === ELEMENT_NODE && matches(current, selector)) return current
      }
      return null
    },
    contains(other) {
      for (let current = other; current != null; current = current.parentElement) {
        if (current === node) return true
      }
      return false
    },
    querySelectorAll(selector) {
      const found = []
      const visit = (parent) => {
        for (const child of parent.childNodes) {
          if (child.nodeType !== ELEMENT_NODE) continue
          if (matches(child, selector)) found.push(child)
          visit(child)
        }
      }
      visit(node)
      return found
    },
  }
  for (const child of children) {
    child.parentElement = node
    node.childNodes.push(child)
  }
  return node
}

function text(value) {
  return { nodeType: TEXT_NODE, nodeValue: value, parentElement: null }
}

function fragment(children) {
  return { nodeType: FRAGMENT_NODE, childNodes: children }
}

/** Load the shipped client module and return its plugin object and module id. */
function loadPlugin() {
  const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let plugin
  let moduleId
  const window = {
    __ModuleLoader__: {
      load: (module) => {
        moduleId = module.id
        plugin = module.factory(requireStub)
      },
    },
  }
  const Node = { TEXT_NODE, ELEMENT_NODE }
  const document = {
    getSelection: () => selection,
    querySelector: () => currentFrame,
    querySelectorAll: selector => (selector === '.xterm' ? terminalRoots : []),
    get activeElement() { return activeElement },
  }
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'Node', 'console', code)(window, document, Node, console)
  assert.ok(plugin, 'client.js must register one module')
  return { plugin, moduleId }
}

const SESSION_ADDRESS = 'dsh-resource://file/session/session-1/src/foo.ts'

/** A conversation message tree with two blocks and a table. */
function chatTree() {
  const body = element('DIV', { source: true, session: 'session-1' }, [
    element('P', {}, [
      text('Hello '),
      element('SPAN', { classes: ['katex-mathml'] }, [text('x2')]),
      element('STRONG', {}, [text('world')]),
    ]),
    element('P', {}, [text('Second '), element('BUTTON', {}, [text('Copy')]), text('line')]),
    element('TABLE', {}, [element('TR', {}, [
      element('TD', {}, [text('A')]),
      element('TD', {}, [text('B')]),
    ])]),
  ])
  return {
    body,
    selection: body.childNodes[0].childNodes[0],
    fragment: fragment([...body.childNodes]),
    end: body.childNodes[0].childNodes[0],
  }
}

/** A code preview whose lines are CSS-counter numbered, like the real renderer. */
function codeTree() {
  const first = text('const a = 1')
  const second = text('const b = 2')
  const body = element('DIV', { previewContent: true }, [
    element('DIV', { codePreview: true }, [
      element('PRE', {}, [
        element('CODE', {}, [
          element('SPAN', { classes: ['line'] }, [first]),
          text('\n'),
          element('SPAN', { classes: ['line'] }, [second]),
        ]),
      ]),
    ]),
  ])
  const preview = element('DIV', { previewUrl: SESSION_ADDRESS }, [body])
  return {
    body: preview,
    selection: first,
    end: second,
    fragment: fragment([...body.childNodes[0].childNodes[0].childNodes[0].childNodes]),
  }
}

/** A plain-text preview whose lines carry their own source line numbers. */
function plainTree() {
  const line = text('line seven')
  const body = element('DIV', { previewContent: true }, [
    element('PRE', {}, [element('DIV', { line: 7 }, [line])]),
  ])
  return {
    body: element('DIV', { previewUrl: 'dsh-resource://file/session/session-1/docs/notes.md' }, [body]),
    selection: line,
    end: line,
    fragment: fragment([...body.childNodes[0].childNodes[0].childNodes]),
  }
}

/** A Markdown preview: rendered prose with no source line anchors. */
function markdownTree() {
  const line = text('Hello')
  const body = element('DIV', { previewContent: true }, [element('P', {}, [line])])
  const preview = element('DIV', {
    previewUrl: 'dsh-resource://file/absolute/home/a/b.md',
    sidebarSession: 'session-9',
  }, [body])
  return { body: preview, selection: line, end: line, fragment: fragment([...body.childNodes]) }
}

const TREES = { chat: chatTree, code: codeTree, plain: plainTree, markdown: markdownTree }

let captured
let capturedSummary
let selection
let cleared
let currentFrame = null
let terminalRoots = []
let activeElement = null

/**
 * A mounted xterm screen: painted selection segments, its copy handler, the
 * hidden textarea, the Session owner, and the React ref host that exposes the
 * emulator instance for clearing the selection.
 */
function terminalTree({
  text = 'hello world\nsecond line',
  session = 'session-1',
  rect = { left: 20, top: 40, right: 220, bottom: 80 },
  lines = 1,
} = {}) {
  const segments = []
  const height = rect.bottom - rect.top
  for (let index = 0; index < lines; index += 1) {
    const top = rect.top + index * (height / lines)
    const width = rect.right - rect.left
    const segment = { left: rect.left, top, width, height: height / lines }
    segments.push(element('DIV', {
      getBoundingClientRect: () => ({
        ...segment,
        right: segment.left + segment.width,
        bottom: segment.top + segment.height,
      }),
    }))
  }
  const textarea = element('TEXTAREA')
  const root = element('DIV', { classes: ['xterm'] }, [
    element('DIV', { classes: ['xterm-selection'] }, segments),
    textarea,
  ])
  root.onCopy = (event) => {
    if (text !== '') event.clipboardData.setData('text/plain', text)
  }
  const cleared = []
  const instance = {
    clearSelection() { cleared.push(true) },
    getSelection() { return text },
  }
  const host = element('DIV', {}, [root])
  // React stores the fiber on the host element; the component fiber holding the
  // terminal ref sits one level above that host fiber.
  host['__reactFiber$test'] = {
    memoizedState: null,
    return: {
      memoizedState: { memoizedState: { current: null }, next: { memoizedState: { current: instance }, next: null } },
      return: null,
    },
  }
  const owner = session === null ? host : element('DIV', { sidebarSession: session }, [host])
  return { root, textarea, host, owner, cleared }
}

/** A 1x1 PNG, enough to exercise the data-URL -> File conversion. */
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='

/** The plugin's frame lookup tests `instanceof HTMLElement`. */
globalThis.HTMLElement ??= class HTMLElement {}

/** A webview stand-in for the two whole-tab actions. */
function makeFrame({
  pageText = '',
  truncated = false,
  pageLength = pageText.length,
  emptyImage = false,
  capture = true,
  scriptable = true,
} = {}) {
  const frame = new HTMLElement()
  frame.isConnected = true
  frame.isLoading = () => false
  frame.getTitle = () => 'Example page'
  frame.getURL = () => 'https://example.com/'
  if (capture) {
    frame.capturePage = async () => ({
      isEmpty: () => emptyImage,
      toDataURL: () => PNG_DATA_URL,
    })
  }
  if (scriptable) {
    frame.executeJavaScript = async (code) => (code.includes('innerText')
      ? { text: pageText, truncated, length: pageLength }
      : null)
  }
  return frame
}

/** Enough of the browser module table for a plugin that never renders in this test. */
const reactStub = {
  createElement: () => null,
  Fragment: 'Fragment',
  useState: () => [null, () => {}],
  useEffect: () => {},
  useRef: () => ({ current: null }),
}
const reactDomStub = { createPortal: (node) => node }
const requireStub = (id) => {
  if (id === 'react') return reactStub
  if (id === 'react-dom') return reactDomStub
  throw new Error(`unexpected module request: ${id}`)
}

/** Install a fake selection, Session scope and input facade, then apply the plugin. */
function setup({
  surface = 'chat',
  collapsed = false,
  noConversation = false,
  desktop = false,
  frame = null,
  addAttachmentsResult = true,
  insertQuoteResult = true,
  draftsSupported = true,
} = {}) {
  const tree = TREES[surface]()
  terminalRoots = []
  activeElement = null
  const range = {
    startContainer: tree.selection,
    endContainer: tree.end,
    cloneContents: () => tree.fragment,
  }
  selection = {
    rangeCount: 1,
    isCollapsed: collapsed,
    anchorNode: tree.selection,
    getRangeAt: () => range,
    removeAllRanges() { cleared = true },
  }
  const focused = []
  const notifications = []
  const addedAttachments = []
  const createdDrafts = []
  const releasedDrafts = []
  capturedSummary = undefined
  const input = {
    insertQuote(value, summary) {
      captured = value
      capturedSummary = summary
      // The real facade focuses the composer after accepting a quote.
      focused.push(true)
      return insertQuoteResult
    },
    addAttachments(ids) {
      addedAttachments.push(ids)
      return addAttachmentsResult
    },
    notify() {},
    focus() { focused.push(true) },
  }
  const conversation = {
    input: { for: () => input },
    ...(draftsSupported ? {
      createDrafts(sessionId, files, uploadImages) {
        createdDrafts.push({ sessionId, files, uploadImages })
        return [{ id: 'draft-1' }]
      },
    } : {}),
    releaseDraftAttachments(items) { releasedDrafts.push(...items) },
  }
  const commands = []
  const menus = []
  const slots = []
  const rules = []
  const ctx = {
    effect: action => action(),
    locale: { bind: () => key => key, register: () => () => {} },
    shortcuts: { register: (command) => { commands.push(command); return () => {} } },
    contextMenus: {
      register: (entry) => { menus.push(entry); return () => {} },
      notify: (text, success) => { notifications.push({ text, success }) },
    },
    slots: {
      inject: (name, register) => register(),
      register: (options, component) => { slots.push({ options, component }); return () => {} },
    },
    sessions: {
      scope: () => (noConversation ? undefined : { get: name => (name === 'conversation' ? conversation : undefined) }),
      binding: () => ({ session: { getSnapshot: () => ({ subagent: null }) } }),
    },
    uiConversation: { userText: { register: (rule) => { rules.push(rule); return () => {} } } },
    get: name => (name === 'contextMenus' ? ctx.contextMenus : undefined),
    inject: (deps, callback) => callback(ctx),
  }
  if (desktop) globalThis.dshDesktop = { protocolVersion: 1, browser: {} }
  else delete globalThis.dshDesktop
  currentFrame = frame
  const { plugin, moduleId } = loadPlugin()
  plugin.apply(ctx)
  return {
    command: commands.find(entry => entry.id === 'local.quote.add'),
    commands, menus, slots, rules, plugin, moduleId, tree,
    notifications, addedAttachments, createdDrafts, releasedDrafts, focused,
  }
}

/** Resolve and run the command, returning the text it inserted. */
function run(command) {
  const resolution = command.resolve()
  assert.equal(resolution.status, 'handled')
  captured = undefined
  resolution.run()
  return captured
}

let report = 0

// Registration: one module, both sources, shared copy
{
  const { command, commands, slots, rules, plugin, moduleId } = setup()
  assert.equal(moduleId, 'dsh-reference')
  assert.deepEqual(plugin.inject, ['locale', 'slots', 'sessions'])
  // Only the quote command exists without the desktop browser carrier.
  assert.equal(commands.length, 1)
  assert.equal(command.id, 'local.quote.add')

  const overlays = slots.filter(entry => entry.options.name === 'shell.overlay')
  assert.deepEqual(overlays.map(entry => entry.options.id), ['reference.element.styles', 'reference.quote.pill'])
  assert.deepEqual(overlays.map(entry => entry.options.order), [26, 30])
  assert.equal(typeof overlays[1].component, 'function')

  const chip = slots.find(entry => entry.options.name === 'conversation.user.text.node')
  assert.equal(chip.options.key, 'browserElement')
  assert.equal(typeof chip.component, 'function')

  assert.deepEqual(rules.map(rule => rule.id), ['browserElement', 'browserElementInput'])
  assert.deepEqual(command.regions, ['page', 'editable', 'terminal'])
  assert.deepEqual(command.modals, [])
  // Linux Web admits only a fixed set of combinations, so it stays unbound by default.
  assert.deepEqual(Object.keys(command.defaults).sort(), [
    'desktop:linux', 'desktop:macos', 'desktop:windows', 'web:macos', 'web:windows',
  ])
  for (const binding of Object.values(command.defaults)) {
    assert.equal(binding.code, 'KeyE')
    assert.ok(binding.modifiers.includes('primary'))
  }
  assert.equal(typeof command.label(), 'string')
  report += 1
}

// Web defaults stay inside the installed isWebBindingAllowed() whitelist
{
  const { command } = setup()
  // Linux Web admits only Mod+/, Mod+Shift+,, Mod+Shift+. and Ctrl+`; any other default
  // makes ctx.shortcuts.register() throw `Unsupported Web shortcut` and fails the page sync.
  assert.equal(command.defaults['web:linux'], undefined)
  for (const [profile, binding] of Object.entries(command.defaults)) {
    if (!profile.startsWith('web:')) continue
    assert.deepEqual([...binding.modifiers].sort(), ['alt', 'primary'], profile)
    assert.equal(binding.code, 'KeyE', profile)
  }
  report += 1
}

// Element message rules: chip label, hidden input wrapper, malformed blocks
{
  const { rules } = setup()
  const domInfo = rules.find(rule => rule.id === 'browserElement')
  const userInput = rules.find(rule => rule.id === 'browserElementInput')
  const payload = JSON.stringify({
    url: 'https://example.com/',
    title: '百度一下',
    selector: 'div#u1',
    tag: 'div',
    attrs: { id: 'u1', class: 'toolbar' },
    text: '设置登录',
    html: '<div id="u1">设置登录</div>',
    styles: { display: 'flex' },
    rect: { x: 0, y: 0, width: 10, height: 10 },
  })
  const block = `<dom_info>${payload}</dom_info>`
  const text = `${block}\n<user_input>改成蓝色</user_input>`
  const token = domInfo.match(text, 0)
  assert.equal(typeof token, 'object')
  assert.equal(text.slice(token.start, token.end), block)
  assert.equal(token.data.label, '百度一下 · div#u1 · 设置登录')
  assert.equal(token.data.selector, 'div#u1')
  const hidden = userInput.match(text, 0)
  assert.equal(hidden.id, 'text')
  assert.equal(hidden.data.display, '改成蓝色')
  assert.equal(hidden.end, text.length)
  assert.equal(domInfo.match('<dom_info>not json</dom_info>', 0), undefined)
  assert.equal(userInput.match(`${text} trailing`, 0), undefined)
  report += 1
}

// Interleaved multi-element messages: multiple chips, text between, no wrapper
{
  const { rules, plugin } = setup()
  const domInfo = rules.find(rule => rule.id === 'browserElement')
  const legacy = rules.find(rule => rule.id === 'browserElementInput')
  const first = {
    url: 'https://example.com/', title: 'Page', selector: 'div#a', tag: 'div',
    attrs: { id: 'a' }, text: 'First', html: '<div id="a">First</div>',
  }
  const second = {
    url: 'https://example.com/', title: 'Page', selector: 'button#b', tag: 'button',
    attrs: { id: 'b' }, text: 'Second', html: '<button id="b">Second</button>',
  }
  const built = plugin.__test.buildDraftText([
    { type: 'text', text: 'Hello ' },
    { type: 'element', info: first },
    { type: 'text', text: ' between ' },
    { type: 'element', info: second },
    { type: 'text', text: ' done' },
  ])
  assert.ok(built.startsWith('Hello <dom_info>'))
  const firstToken = domInfo.match(built, 0)
  assert.equal(built.slice(firstToken.start, firstToken.end), `<dom_info>${JSON.stringify(first)}</dom_info>`)
  const secondToken = domInfo.match(built, firstToken.end)
  assert.equal(built.slice(secondToken.start, secondToken.end), `<dom_info>${JSON.stringify(second)}</dom_info>`)
  assert.equal(secondToken.data.label, 'Page · button#b · Second')
  assert.equal(legacy.match(built, 0), undefined)
  const escaped = plugin.__test.buildDraftText([
    { type: 'text', text: 'x<dom_info>y</dom_info>z<user_input>q</user_input>' },
  ])
  assert.equal(escaped, 'x&lt;dom_info>y&lt;/dom_info>z&lt;user_input>q&lt;/user_input>')
  const tricky = plugin.__test.buildDraftText([{ type: 'element', info: { html: '</dom_info>' } }])
  assert.ok(tricky.endsWith('</dom_info>'))
  assert.ok(!tricky.slice(0, -'</dom_info>'.length).includes('</dom_info>'))
  report += 1
}

// Host send: image receipts first, then the interleaved text
{
  const { plugin } = setup()
  const info = {
    url: 'https://example.com/', title: 'Page', selector: 'div#a', tag: 'div',
    attrs: { id: 'a' }, text: 'First', html: '<div id="a">First</div>',
  }
  const draft = {
    segments: [
      { type: 'text', text: 'Hello ' },
      { type: 'element', info },
      { type: 'text', text: ' now' },
    ],
    screenshotTokens: ['shot-1'],
  }
  const shots = new Map([['shot-1', {
    dataUrl: PNG_DATA_URL, thumbUrl: PNG_DATA_URL, name: 'page-region-1.png', width: 100, height: 50,
  }]])
  let content
  let mode
  let submission
  let upload
  const session = {
    beginSubmission(options) { submission = options; return { requestId: 'req-1', abandon() {} } },
    async prompt(parts, delivery) { content = parts; mode = delivery; return { ok: true } },
  }
  const fileUpload = {
    async uploadImage(sessionId, file, mediaType, name) {
      upload = { sessionId, file, mediaType, name }
      return { ok: true, value: { receiptId: 'receipt-1', image: { width: 100, height: 50, name } } }
    },
  }
  const ctx = {
    get: name => name === 'sessions'
      ? { binding: () => ({ session }) }
      : name === 'fileUpload' ? fileUpload : undefined,
  }
  const frame = { closest: () => ({ dataset: { sidebarRightSession: 'session-1' } }) }
  await plugin.__test.sendDraftPrompt(ctx, frame, draft, shots, key => key)
  assert.equal(mode, 'queue')
  assert.equal(content.length, 2)
  assert.deepEqual(content[0], { type: 'file', receiptId: 'receipt-1' })
  assert.equal(content[1].type, 'text')
  assert.ok(content[1].text.startsWith('Hello <dom_info>'))
  assert.ok(content[1].text.endsWith('</dom_info> now'))
  assert.equal(upload.mediaType, 'image/png')
  assert.equal(upload.name, 'page-region-1.png')
  assert.equal(upload.sessionId, 'session-1')
  assert.equal(submission.mode, 'queue')
  assert.equal(submission.attachments.length, 1)
  assert.equal(submission.attachments[0].type, 'image')
  assert.equal(submission.attachments[0].value.name, 'page-region-1.png')
  report += 1
}

// Desktop carrier: element command, tab menu, and the two whole-tab actions
{
  const { commands, menus, slots } = setup({ desktop: true })
  try {
    const element = commands.find(entry => entry.id === 'browser-element-reference.pick-element')
    assert.ok(element, 'desktop registers the element command')
    assert.deepEqual(Object.keys(element.defaults).sort(), [
      'desktop:linux', 'desktop:macos', 'desktop:windows',
    ])
    for (const binding of Object.values(element.defaults)) {
      assert.equal(binding.code, 'KeyD')
      assert.ok(binding.modifiers.includes('primary'))
    }
    // The whole-tab commands are registered but unbound by default.
    const screenshotCommand = commands.find(entry => entry.id === 'reference.capture-tab')
    const quotePageCommand = commands.find(entry => entry.id === 'reference.quote-page')
    assert.ok(screenshotCommand, 'desktop registers the screenshot command')
    assert.ok(quotePageCommand, 'desktop registers the quote-page command')
    assert.equal(commands.length, 4)
    for (const command of [screenshotCommand, quotePageCommand]) {
      assert.deepEqual(command.defaults, {})
      assert.deepEqual(command.regions, ['page', 'editable'])
      assert.deepEqual(command.modals, [])
    }
    assert.equal(screenshotCommand.label(), 'menu.screenshot')
    assert.equal(quotePageCommand.label(), 'menu.quotePage')
    assert.ok(screenshotCommand.aliases.includes('screenshot'))
    assert.ok(quotePageCommand.aliases.includes('引用整页'))
    assert.equal(menus.length, 1)
    assert.equal(menus[0].id, 'reference.pick-element')
    assert.equal(menus[0].target, 'tab')
    assert.equal(menus[0].order, 110)
    const actions = menus[0].resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
    assert.deepEqual(actions.map(action => action.id), ['pick', 'screenshot', 'quote-page'])
    assert.deepEqual(actions.map(action => action.label), ['menu.modeOn', 'menu.screenshot', 'menu.quotePage'])
    assert.equal(actions[0].separatorBefore, true)
    assert.equal(actions[1].separatorBefore, true)
    assert.equal(actions[2].separatorBefore, undefined)
    assert.equal(actions[1].commandId, 'reference.capture-tab')
    assert.equal(actions[2].commandId, 'reference.quote-page')
    assert.equal(actions[1].icon.key, 'reference.screenshot')
    assert.equal(actions[2].icon.key, 'reference.page-text')
    assert.equal(actions[1].failureLabel, 'menu.screenshotFailure')
    assert.equal(actions[2].failureLabel, 'menu.quotePageFailure')
    assert.deepEqual(menus[0].resolve({ sessionId: 'session-1', tab: { kind: 'file', id: 'tab-2' } }), [])
    const iconKeys = slots
      .filter(entry => entry.options.name === 'contextMenu.icon')
      .map(entry => entry.options.key)
    assert.deepEqual(iconKeys, [
      'browser-element-reference.pick-element', 'reference.screenshot', 'reference.page-text',
    ])
  } finally {
    delete globalThis.dshDesktop
  }
  report += 1
}

// Tab menu: screenshot becomes an image draft attachment
{
  const frame = makeFrame()
  const {
    menus, notifications, addedAttachments, createdDrafts, releasedDrafts, focused,
  } = setup({ desktop: true, frame })
  try {
    const action = menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'screenshot')
    await action.run()
    assert.equal(createdDrafts.length, 1)
    assert.equal(createdDrafts[0].sessionId, 'session-1')
    assert.equal(createdDrafts[0].uploadImages, true)
    assert.equal(createdDrafts[0].files.length, 1)
    assert.equal(createdDrafts[0].files[0].type, 'image/png')
    assert.ok(createdDrafts[0].files[0].name.endsWith('.png'))
    assert.ok(createdDrafts[0].files[0].size > 0)
    assert.deepEqual(addedAttachments, [['draft-1']])
    assert.deepEqual(focused, [true])
    assert.deepEqual(releasedDrafts, [])
    assert.deepEqual(notifications, [{ text: 'toast.screenshotAdded', success: true }])
  } finally {
    delete globalThis.dshDesktop
  }
  report += 1
}

// Tab menu: a refused attachment releases the draft and reports
{
  const frame = makeFrame()
  const { menus, notifications, releasedDrafts } = setup({
    desktop: true, frame, addAttachmentsResult: false,
  })
  try {
    const action = menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'screenshot')
    await action.run()
    assert.deepEqual(releasedDrafts, [{ id: 'draft-1' }])
    assert.deepEqual(notifications, [{ text: 'error.attachmentBusy', success: false }])
  } finally {
    delete globalThis.dshDesktop
  }
  report += 1
}

// Tab menu: screenshot failure paths
{
  const cases = [
    { frame: makeFrame({ emptyImage: true }), text: 'error.screenshotEmpty' },
    { frame: makeFrame({ capture: false }), text: 'error.screenshotUnsupported' },
    { frame: makeFrame(), draftsSupported: false, text: 'error.attachmentUnsupported' },
  ]
  for (const entry of cases) {
    const { menus, notifications } = setup({
      desktop: true, frame: entry.frame, draftsSupported: entry.draftsSupported ?? true,
    })
    try {
      const action = menus[0]
        .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
        .find(item => item.id === 'screenshot')
      await action.run()
      assert.deepEqual(notifications, [{ text: entry.text, success: false }])
    } finally {
      delete globalThis.dshDesktop
    }
  }
  report += 1
}

// Tab menu: quote whole page inserts normalized text and a compact summary
{
  const frame = makeFrame({ pageText: '  Hello\n\n\n\nWorld  ', pageLength: 1234 })
  const { menus, notifications, focused } = setup({ desktop: true, frame })
  try {
    const action = menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'quote-page')
    await action.run()
    assert.equal(captured, 'Hello\n\nWorld')
    assert.equal(capturedSummary.label, 'Example page')
    assert.equal(capturedSummary.title, 'https://example.com/')
    assert.equal(capturedSummary.detail, 'page.quoteDetail')
    assert.equal(capturedSummary.body, 'Hello\n\nWorld')
    assert.equal(focused.length, 2, 'focus before insertQuote, then insertQuote focus')
    assert.deepEqual(notifications, [{ text: 'toast.pageQuoted', success: true }])
  } finally {
    delete globalThis.dshDesktop
  }
  report += 1
}

// Tab menu: whole-page truncation marker and empty / unsupported failures
{
  const truncatedFrame = makeFrame({ pageText: 'x'.repeat(20), truncated: true, pageLength: 50000 })
  const truncatedSetup = setup({ desktop: true, frame: truncatedFrame })
  try {
    const action = truncatedSetup.menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'quote-page')
    await action.run()
    assert.equal(captured, `${'x'.repeat(20)}\n\npage.truncated`)
    assert.equal(capturedSummary.body, 'x'.repeat(20))
  } finally {
    delete globalThis.dshDesktop
  }

  const emptySetup = setup({ desktop: true, frame: makeFrame({ pageText: '  \n\n ' }) })
  try {
    const action = emptySetup.menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'quote-page')
    await action.run()
    assert.deepEqual(emptySetup.notifications, [{ text: 'error.pageEmpty', success: false }])
  } finally {
    delete globalThis.dshDesktop
  }

  const unsupportedSetup = setup({ desktop: true, frame: makeFrame({ scriptable: false }) })
  try {
    const action = unsupportedSetup.menus[0]
      .resolve({ sessionId: 'session-1', tab: { kind: 'browser', id: 'tab-1' } })
      .find(entry => entry.id === 'quote-page')
    await action.run()
    assert.deepEqual(unsupportedSetup.notifications, [{ text: 'error.unsupported', success: false }])
  } finally {
    delete globalThis.dshDesktop
  }
  report += 1
}

// Conversation text: blocks, skipped decorations, table cells, no provenance
{
  const { command } = setup()
  cleared = false
  assert.equal(run(command), 'Hello world\n\nSecond line\n\nA\tB')
  assert.equal(cleared, true)
  report += 1
}

// Code preview: source lines from the CSS-counter renderer
{
  const { command } = setup({ surface: 'code' })
  assert.equal(run(command), 'src/foo.ts:L1-L2\nconst a = 1\nconst b = 2')
  report += 1
}

// Plain-text preview: the line anchor on the row
{
  const { command } = setup({ surface: 'plain' })
  assert.equal(run(command), 'docs/notes.md:L7\nline seven')
  report += 1
}

// Markdown preview under an absolute address: the Sidebar supplies the Session
{
  const { command } = setup({ surface: 'markdown' })
  assert.equal(run(command), '/home/a/b.md\nHello')
  report += 1
}

// No selection
{
  const { command } = setup({ collapsed: true })
  assert.deepEqual(command.resolve(), { status: 'blocked', reason: 'quote.none' })
  report += 1
}

// Terminal selection: xterm's copy handler supplies the text and its Session
{
  const { command, focused } = setup()
  const terminal = terminalTree({ text: '  hello\u00a0world\r\n\r\n\r\nnext  ', lines: 2 })
  terminalRoots = [terminal.root]
  activeElement = terminal.textarea
  cleared = false
  const resolution = command.resolve({ target: terminal.textarea })
  assert.equal(resolution.status, 'handled')
  captured = undefined
  resolution.run()
  assert.equal(captured, 'hello world\n\nnext')
  assert.equal(terminal.cleared.length, 1)
  assert.equal(cleared, false, 'the DOM selection belongs to another surface')
  assert.equal(focused.length, 2, 'insertQuote focuses, then the plugin refocuses the composer')
  report += 1
}

// Terminal selection is not cleared when the composer refuses the quote
{
  const { command } = setup({ insertQuoteResult: false })
  const terminal = terminalTree({ text: 'keep this' })
  terminalRoots = [terminal.root]
  activeElement = terminal.textarea
  const resolution = command.resolve({ target: terminal.textarea })
  assert.equal(resolution.status, 'handled')
  resolution.run()
  assert.equal(terminal.cleared.length, 0)
  report += 1
}

// A terminal selection made before refocusing still quotes from the composer
{
  const { command } = setup({ collapsed: true })
  const terminal = terminalTree({ text: 'earlier selection', lines: 2 })
  terminalRoots = [terminal.root]
  activeElement = element('DIV', {})
  const resolution = command.resolve({ target: activeElement })
  assert.equal(resolution.status, 'handled')
  captured = undefined
  resolution.run()
  assert.equal(captured, 'earlier selection')
  assert.equal(terminal.cleared.length, 1)
  report += 1
}

// A terminal without a selection or without an owning Session cannot quote
{
  const empty = setup()
  const terminal = terminalTree({ text: '' })
  terminalRoots = [terminal.root]
  activeElement = terminal.textarea
  assert.deepEqual(empty.command.resolve({ target: terminal.textarea }), {
    status: 'blocked', reason: 'quote.none',
  })
  report += 1

  const orphan = setup({ collapsed: true })
  const ownerless = terminalTree({ text: 'orphan', session: null })
  terminalRoots = [ownerless.root]
  activeElement = ownerless.textarea
  assert.equal(orphan.command.resolve({ target: ownerless.textarea }).status, 'blocked')
  report += 1
}

// Selection outside every quotable surface
{
  const { command } = setup()
  selection.anchorNode = element('P', {}, [text('elsewhere')])
  assert.equal(command.resolve().status, 'blocked')
  report += 1
}

// A quotable selection whose Session exposes no conversation input
{
  const { command } = setup({ surface: 'code', noConversation: true })
  const resolution = command.resolve()
  assert.equal(resolution.status, 'handled')
  assert.doesNotThrow(() => resolution.run())
  report += 1
}


// Web page selection: normalization and composer summary
{
  const { plugin } = setup()
  assert.equal(plugin.__test.normalizePageSelection('  a\u00a0b\r\nc  \n\n\n d  '), 'a b\nc\n\n d')
  const frame = { getTitle: () => 'Test page', getURL: () => 'https://example.com/page' }
  const summary = plugin.__test.pageSelectionQuoteSummary(frame, 'Hello web', (key, params) => {
    if (key === 'page.selectionDetail') return `Web selection · ${params.count} chars`
    return key
  })
  assert.equal(summary.label, 'Test page')
  assert.equal(summary.title, 'https://example.com/page')
  assert.equal(summary.detail, 'Web selection · 9 chars')
  assert.equal(summary.body, 'Hello web')
  report += 1
}

process.stdout.write(`reference client: ${report} groups passed\n`)
