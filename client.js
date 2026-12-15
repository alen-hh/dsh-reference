/**
 * Reference — Client half.
 *
 * One plugin, two ways to turn something the user selected into a reference in
 * a conversation:
 *
 * - A text selection in the transcript, a right-Sidebar file preview, or a
 *   Sidebar terminal is inserted as a Markdown blockquote through
 *   `conversation.input.insertQuote()` — the same path the built-in quote action
 *   uses. A preview quote carries a `path:L12-L20` provenance line; a terminal
 *   selection is read from xterm's own selection model.
 * - A DOM element (or several) in a mounted in-app Browser tab is
 *   picked inside a floating guest composer. The composer keeps text and
 *   element chips in the user's order, and a left-drag adds a region screenshot
 *   as an image attachment. Sending emits the interleaved `text + <dom_info>`
 *   blocks, uploads screenshots as image receipts, and queues one prompt.
 *
 * The two sources stay separate on purpose. The element snapshot is a
 * single-line JSON block rendered back as a chip by a UserText rule; passing it
 * through `insertQuote()` would prefix every line with `> ` and break that rule,
 * while turning it into a composer reference chip would need a custom input
 * trigger source and would move the request away from the page the user is
 * looking at. The merge is at the bundle, copy, style, and session-routing
 * level — not at the model-facing transport.
 */
window.__ModuleLoader__.load({
  id: 'dsh-reference',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState, useSyncExternalStore } = React

    const NS = 'localReference'
    /**
     * The quote command keeps its historical id: the shortcut binding is saved
     * per command id on the device, so renaming it would discard remaps.
     */
    const QUOTE_COMMAND_ID = 'local.quote.add'
    /** Same reasoning: the element command id was already persisted. */
    const PICK_COMMAND_ID = 'browser-element-reference.pick-element'
    /** Whole-tab commands; no default binding on any platform. */
    const SCREENSHOT_COMMAND_ID = 'reference.capture-tab'
    const QUOTE_PAGE_COMMAND_ID = 'reference.quote-page'
    const MENU_ID = 'reference.pick-element'
    const STYLES_ID = 'reference.element.styles'
    const BROWSER_KIND = 'browser'
    const FRAME_SELECTOR = '[data-sidebar-browser-frame]'
    const ACTIVE_PICKER = '__dshBrowserElementPicker'
    /** Prefix every file resource address opens with; the rest names the scope and path. */
    const FILE_ADDRESS = 'dsh-resource://file/'
    /** Decoration never worth quoting; `.katex-html` is kept so formulas stay readable. */
    const SKIPPED = '.katex-mathml, .sr-only, [hidden], [data-text-interaction-exclude], '
      + '[aria-hidden="true"]:not(.katex-html), button'
    /** Context-menu glyph keys for the two whole-tab actions. */
    const SCREENSHOT_ICON_KEY = 'reference.screenshot'
    const PAGE_TEXT_ICON_KEY = 'reference.page-text'
    /** Hard cap on one whole-page quote, applied inside the guest before transfer. */
    const PAGE_TEXT_LIMIT = 20000
    /** Characters of the page text shown in the composer's quote summary. */
    const PAGE_QUOTE_PREVIEW = 280
    /** Upper bound for one capture or page read; the underlying operation is not cancelled. */
    const TAB_ACTION_TIMEOUT = 10000
    /**
     * Read the visible page text inside the guest. `innerText` is the browser's
     * rendered-text projection, so script, style, hidden and template content
     * stay out, and the slice happens before the string crosses the bridge.
     */
    const PAGE_TEXT_SCRIPT = `(() => {
      const root = document.body || document.documentElement
      const full = root ? (root.innerText || '') : ''
      const limit = ${PAGE_TEXT_LIMIT}
      return { text: full.slice(0, limit), truncated: full.length > limit, length: full.length }
    })()`

    /**
     * Host-side copy for both sources. The in-page picker carries its own two
     * dictionaries, because it is serialized into the guest page.
     */
    const zh = {
      label: '引用页面元素（设计模式）',
      'menu.modeOn': '开启设计模式',
      'menu.modeOff': '退出设计模式',
      'menu.resume': '继续上次未发送的选择',
      'menu.failure': '找不到浏览器页面，请重试',
      'shortcut.noSession': '先选择一个对话',
      'shortcut.noBrowser': '当前对话没有内置浏览器标签页，请先在右侧打开',
      'toast.sent': '已发送到对话',
      'toast.failed': '发送失败：{message}',
      'toast.draftKept': '已保留草稿，再次启动可继续',
      'error.session': '找不到这段对话，请重新打开这个浏览器标签页',
      'error.pick': '无法在页面中选择元素：{message}',
      'error.send': '发送失败：{message}',
      'error.notReady': '页面尚未就绪，请稍后重试',
      'error.unsupported': '当前页面不接受脚本注入，无法选择元素',
      'error.navigated': '页面已切换，选择已取消',
      'error.tabClosed': '这个浏览器标签页已关闭',
      'ref.chip': '网页元素',
      'ref.open': '查看选中的页面元素',
      'modal.title': '页面元素引用',
      'modal.close': '关闭',
      'modal.url': '页面',
      'modal.selector': '选择器',
      'modal.element': '元素',
      'modal.text': '文本',
      'modal.size': '尺寸',
      'modal.styles': '样式',
      'modal.html': 'HTML',
      'quote.add': '引用文本',
      'quote.none': '没有可引用的选中文本',
      'quote.failed': '输入框暂时不接受引用',
      'menu.screenshot': '截图并添加至对话',
      'menu.quotePage': '引用整页',
      'menu.screenshotFailure': '截图失败，请重试',
      'menu.quotePageFailure': '引用整页失败，请重试',
      'toast.screenshotAdded': '截图已添加至对话',
      'toast.pageQuoted': '整页文本已引用到输入框',
      'toast.pageSelectionQuoted': '网页选区已引用到输入框',
      'error.screenshot': '无法截取这个页面：{message}',
      'error.screenshotEmpty': '截图是空的，请稍后重试',
      'error.screenshotUnsupported': '当前页面不支持截图',
      'error.attachmentBusy': '输入框暂时不接受附件',
      'error.attachmentUnsupported': '这个版本不支持图片附件',
      'error.pageText': '无法读取页面文本：{message}',
      'error.pageEmpty': '页面没有可引用的文本',
      'error.timeout': '操作超时，请重试',
      'error.screenshotUpload': '截图上传失败：{message}',
      'error.emptyDraft': '还没有可发送的内容',
      'page.quoteLabel': '整页文本',
      'page.quoteDetail': '整页 · {count} 字',
      'page.selectionLabel': '网页选区',
      'page.selectionDetail': '网页选区 · {count} 字',
      'page.truncated': '（页面文本过长，已截断）',
    }
    const en = {
      label: 'Reference page element (design mode)',
      'menu.modeOn': 'Start design mode',
      'menu.modeOff': 'Exit design mode',
      'menu.resume': 'Resume your unsent selection',
      'menu.failure': 'Could not find the browser page; try again',
      'shortcut.noSession': 'Open a chat first',
      'shortcut.noBrowser': 'This chat has no in-app browser tab; open one in the right sidebar first',
      'toast.sent': 'Sent to chat',
      'toast.failed': 'Sending failed: {message}',
      'toast.draftKept': 'Draft kept; run it again to continue',
      'error.session': 'Could not find this chat; reopen this browser tab',
      'error.pick': 'Could not start the page picker: {message}',
      'error.send': 'Sending failed: {message}',
      'error.notReady': 'The page is not ready yet; try again',
      'error.unsupported': 'This page does not accept injected scripts',
      'error.navigated': 'The page changed, so selecting was cancelled',
      'error.tabClosed': 'That browser tab is closed',
      'ref.chip': 'Page element',
      'ref.open': 'View the selected page element',
      'modal.title': 'Page element reference',
      'modal.close': 'Close',
      'modal.url': 'Page',
      'modal.selector': 'Selector',
      'modal.element': 'Element',
      'modal.text': 'Text',
      'modal.size': 'Size',
      'modal.styles': 'Styles',
      'modal.html': 'HTML',
      'quote.add': 'Quote text',
      'quote.none': 'No selected text to quote',
      'quote.failed': 'The composer cannot take a quote right now',
      'menu.screenshot': 'Screenshot to chat',
      'menu.quotePage': 'Quote whole page',
      'menu.screenshotFailure': 'Screenshot failed; try again',
      'menu.quotePageFailure': 'Could not quote the page; try again',
      'toast.screenshotAdded': 'Screenshot added to chat',
      'toast.pageQuoted': 'Page text quoted into the composer',
      'toast.pageSelectionQuoted': 'Web selection quoted into the composer',
      'error.screenshot': 'Could not capture this page: {message}',
      'error.screenshotEmpty': 'The screenshot is empty; try again',
      'error.screenshotUnsupported': 'This page does not support screenshots',
      'error.attachmentBusy': 'The composer cannot take attachments right now',
      'error.attachmentUnsupported': 'This version cannot attach images',
      'error.pageText': 'Could not read the page text: {message}',
      'error.pageEmpty': 'The page has no text to quote',
      'error.timeout': 'The operation timed out; try again',
      'error.screenshotUpload': 'Screenshot upload failed: {message}',
      'error.emptyDraft': 'There is nothing to send yet',
      'page.quoteLabel': 'Whole page',
      'page.quoteDetail': 'Whole page · {count} chars',
      'page.selectionLabel': 'Web selection',
      'page.selectionDetail': 'Web selection · {count} chars',
      'page.truncated': '(Page text was truncated)',
    }
    /** Every shipped locale id gets a dictionary; only en and zh are translated. */
    const dictionaries = { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }

    // ---------------------------------------------------------------------
    // Page-element reference source
    // ---------------------------------------------------------------------

    const PLUGIN_CSS = [
      '.dsh-ber-chip{display:inline-flex;align-items:center;gap:4px;max-width:min(100%,420px);height:24px;padding:0 8px;border:none;border-radius:999px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:18px;vertical-align:baseline}',
      'button.dsh-ber-chip{cursor:pointer}',
      '@media (hover:hover){button.dsh-ber-chip:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,var(--dsw-alias-bg-layer-2))}}',
      'button.dsh-ber-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-ber-glyph{flex:none;display:block;opacity:.85}',
      '.dsh-ber-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',

      '.dsh-ber-mask{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);backdrop-filter:blur(6px);animation:dsh-ber-fade .14s ease-out}',
      '.dsh-ber-dialog{box-sizing:border-box;display:flex;flex-direction:column;width:min(560px,100%);max-height:min(680px,calc(100vh - 48px));overflow:hidden;border-radius:var(--dsw-radius-panel,16px);background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-elevation-prominent,0 18px 48px rgba(0,0,0,.28));color:var(--dsw-alias-label-primary);animation:dsh-ber-fade .14s ease-out}',
      '.dsh-ber-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 14px 12px 20px;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.dsh-ber-heading{min-width:0}',
      '.dsh-ber-title{margin:0;font-size:15px;line-height:22px;font-weight:500}',
      '.dsh-ber-subtitle{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsh-ber-close{flex:none;width:28px;height:28px;padding:0;border:0;border-radius:8px;color:var(--dsw-alias-label-secondary);background:transparent;cursor:pointer;font:16px/1 system-ui,sans-serif}',
      '.dsh-ber-close:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,transparent)}',
      '.dsh-ber-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-ber-body{display:flex;flex-direction:column;gap:14px;padding:14px 20px 20px;overflow:auto;overscroll-behavior:contain}',
      '.dsh-ber-rows{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;margin:0;font-size:12px;line-height:18px}',
      '.dsh-ber-rows dt{color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.dsh-ber-rows dd{margin:0;min-width:0;overflow-wrap:anywhere}',
      '.dsh-ber-section{display:flex;flex-direction:column;gap:4px}',
      '.dsh-ber-caption{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}',
      '.dsh-ber-pre{margin:0;padding:8px 10px;max-height:200px;overflow:auto;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);font:11px/17px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.dsh-ber-code{font:11px/17px ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}',
      '@keyframes dsh-ber-fade{from{opacity:0}to{opacity:1}}',
      '@media (prefers-reduced-motion:reduce){.dsh-ber-mask,.dsh-ber-dialog{animation:none}}',
    ].join('')

    /** Translate, tolerating a missing framework locale seat. */
    const fallbackT = (key, params) => {
      const template = zh[key] ?? en[key] ?? key
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    }

    /** Read the active UI language as the picker's two-dictionary language. */
    function languageOf(ctx) {
      try {
        const snapshot = ctx.locale.getLocale()
        const active = typeof snapshot?.active === 'string' ? snapshot.active.toLowerCase() : 'en'
        return active.startsWith('zh') ? 'zh' : 'en'
      } catch { return 'en' }
    }

    /** Read the app's accent colour so the in-page overlay matches the host. */
    function accentColor() {
      try {
        const value = getComputedStyle(document.documentElement).getPropertyValue('--dsw-alias-state-business-primary').trim()
        if (value !== '') return value
      } catch { /* the token name is appearance-only; the fallback below still renders */ }
      return '#4D6BFE'
    }

    /** The Session that owns a mounted Browser tab body. */
    function sessionIdOf(frame) {
      const owner = frame.closest('[data-sidebar-right-session]')
      return owner?.dataset?.sidebarRightSession
    }

    /** Bounded, human readable text behind a failure. */
    function rawError(error) {
      const message = error instanceof Error ? error.message : String(error ?? '')
      if (message === '') return 'unknown error'
      return message.length > 200 ? `${message.slice(0, 200)}…` : message
    }

    /** Normalize rendered page text into a quote body. */
    function normalizePageText(value) {
      return String(value ?? '')
        .replace(/\r\n?/gu, '\n')
        .replace(/[ \t]+\n/gu, '\n')
        .replace(/\n{3,}/gu, '\n\n')
        .trim()
    }

    /** Decode one base64 image data URL into a browser File. */
    function pngFileFromDataUrl(dataUrl, name) {
      const comma = dataUrl.indexOf(',')
      if (comma < 0) throw new Error('invalid image data URL')
      const header = dataUrl.slice(0, comma)
      if (!header.startsWith('data:image/')) throw new Error('not an image data URL')
      const semicolon = header.indexOf(';')
      const mediaType = header.slice('data:'.length, semicolon < 0 ? header.length : semicolon)
      const binary = atob(dataUrl.slice(comma + 1))
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      const blob = new Blob([bytes], { type: mediaType })
      return new File([blob], name, { type: mediaType })
    }

    /** A filesystem-safe PNG name derived from the page title. */
    function safePageFileName(title) {
      const base = String(title ?? '')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 80)
      return `${base || 'page'}.png`
    }

    /** Reject after `ms` when an operation never settles; the operation itself keeps running. */
    function withTimeout(promise, ms, message) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { reject(new Error(message)) }, ms)
        Promise.resolve(promise).then(
          (value) => { clearTimeout(timer); resolve(value) },
          (error) => { clearTimeout(timer); reject(error) },
        )
      })
    }

    /** The page title, tolerating a webview that is navigating or gone. */
    function safeFrameTitle(frame) {
      try { return typeof frame.getTitle === 'function' ? String(frame.getTitle() || '') : '' } catch { return '' }
    }

    /** The page URL, tolerating a webview that is navigating or gone. */
    function safeFrameUrl(frame) {
      try { return typeof frame.getURL === 'function' ? String(frame.getURL() || '') : '' } catch { return '' }
    }

    /** Composer-only readable summary for a whole-page quote; the sent text stays the full page text. */
    function pageQuoteSummary(frame, text, fullLength, t) {
      const preview = text.length > PAGE_QUOTE_PREVIEW ? `${text.slice(0, PAGE_QUOTE_PREVIEW)}…` : text
      return {
        label: safeFrameTitle(frame) || t('page.quoteLabel'),
        title: safeFrameUrl(frame),
        detail: t('page.quoteDetail', { count: fullLength.toLocaleString() }),
        body: preview,
      }
    }

    /** Normalize a guest selection: stable newlines, no NBSP, no trailing blank space. */
    function normalizePageSelection(value) {
      return String(value ?? '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u00a0/g, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    /** Composer summary for a web-page selection; the sent text stays the selection. */
    function pageSelectionQuoteSummary(frame, text, t) {
      const preview = text.length > PAGE_QUOTE_PREVIEW ? `${text.slice(0, PAGE_QUOTE_PREVIEW)}…` : text
      return {
        label: safeFrameTitle(frame) || t('page.selectionLabel'),
        title: safeFrameUrl(frame),
        detail: t('page.selectionDetail', { count: text.length.toLocaleString() }),
        body: preview,
      }
    }

    const DOM_INFO_OPEN = '<dom_info>'
    const DOM_INFO_CLOSE = '</dom_info>'
    const USER_INPUT_OPEN = '<user_input>'
    const USER_INPUT_CLOSE = '</user_input>'

    /** Escape the reserved block tags a user could type into plain text. */
    function escapeUserText(text) {
      return String(text ?? '').replace(/<(\/?)(dom_info|user_input)>/gi, '&lt;$1$2>')
    }

    /**
     * Compose the model-facing message from the composer draft: user text and
     * element snapshots in the user's order. Each snapshot stays one line of
     * JSON; a closing-tag sequence inside page content is escaped so untrusted
     * page text cannot forge a block boundary. This format has no
     * `<user_input>` wrapper: the surrounding text is the user's own message.
     * @param segments - ordered text and element segments.
     * @returns one plain-text prompt body.
     */
    function buildDraftText(segments) {
      return segments.map((segment) => {
        if (segment.type === 'element') {
          const payload = JSON.stringify(segment.info).replace(/<\/(dom_info)/gi, '<\\/$1')
          return `${DOM_INFO_OPEN}${payload}${DOM_INFO_CLOSE}`
        }
        return escapeUserText(segment.text)
      }).join('')
    }

    /**
     * Read the element snapshot back out of one `<dom_info>` block.
     * @param raw - the node's original text, including both tags.
     * @returns the parsed snapshot, or undefined when the block is not valid JSON.
     */
    function parseElementPayload(raw) {
      if (typeof raw !== 'string') return undefined
      const open = raw.indexOf(DOM_INFO_OPEN)
      const close = raw.lastIndexOf(DOM_INFO_CLOSE)
      if (open < 0 || close <= open) return undefined
      try {
        const value = JSON.parse(raw.slice(open + DOM_INFO_OPEN.length, close))
        return value !== null && typeof value === 'object' ? value : undefined
      } catch { return undefined }
    }

    /** A short, recognizable label for one element snapshot. */
    /** Characters that end a phrase in a chip segment. */
    const PHRASE_BREAKS = [
      '，', '。', '！', '？', '、', '；', '：', ',', '.', '!', '?', ';', ':', '·', '|', '/', '\\',
      '—', '–', '-', '~', '～', '《', '》', '「', '」', '『', '』', '【', '】', '（', '）', '(', ')', '[', ']',
      '"', '“', '”', "'", '‘', '’',
    ]

    /**
     * Cut one label segment to its opening phrase: at most `limit` characters,
     * ending early at the first punctuation or separator so the chip reads as a
     * phrase ("百度一下") instead of a clipped sentence. A window that ends inside
     * a Latin word falls back to the word boundary, and clipped brackets or
     * quotes are removed from both ends.
     */
    function shortSegment(value, limit) {
      const text = String(value ?? '').replace(/\s+/g, ' ').trim()
      if (text === '') return ''
      const chars = Array.from(text)
      let head = chars.slice(0, limit).join('')
      let cut = -1
      for (const char of PHRASE_BREAKS) {
        const at = head.indexOf(char)
        if (at > 0 && (cut < 0 || at < cut)) cut = at
      }
      if (cut > 0) head = head.slice(0, cut)
      if (chars.length > limit && head.length === limit && /[A-Za-z0-9]/.test(chars[limit])) {
        const space = head.lastIndexOf(' ')
        if (space > 0) head = head.slice(0, space)
      }
      let start = 0
      while (start < head.length && (head.charAt(start) === ' ' || PHRASE_BREAKS.includes(head.charAt(start)))) {
        start += 1
      }
      let end = head.length
      while (end > start) {
        const char = head.charAt(end - 1)
        if (char !== ' ' && !PHRASE_BREAKS.includes(char)) break
        end -= 1
      }
      return head.slice(start, end)
    }

    /** Compact DOM descriptor: `tag#id`, else `tag.class`, else `tag`. */
    function domSummaryOf(info) {
      const tag = typeof info?.tag === 'string' && info.tag !== '' ? info.tag : 'element'
      const attrs = info?.attrs !== null && typeof info?.attrs === 'object' ? info.attrs : {}
      const id = typeof attrs.id === 'string' ? attrs.id.trim() : ''
      if (id !== '') {
        const value = `${tag}#${id}`
        return value.length > 24 ? `${value.slice(0, 24)}…` : value
      }
      const className = typeof attrs.class === 'string' ? attrs.class.trim() : ''
      const first = className.split(/\s+/).filter(Boolean)[0]
      if (first !== undefined && first !== '') {
        const value = `${tag}.${first}`
        return value.length > 24 ? `${value.slice(0, 24)}…` : value
      }
      return tag
    }

    /** Chip label: `title · DOM · text`, each phrase shortened to 8 characters. */
    function chipLabelOf(info) {
      return [shortSegment(info?.title, 8), domSummaryOf(info), shortSegment(info?.text, 8)]
        .filter(part => part !== '')
        .join(' · ')
    }

    /** `<tag id="…" class="…">` summary of one element snapshot. */
    function elementSummary(info) {
      const attrs = info?.attrs !== null && typeof info?.attrs === 'object' ? info.attrs : {}
      const parts = Object.entries(attrs).map(([name, value]) =>
        `${name}="${String(value).replace(/\s+/g, ' ').replace(/"/g, '&quot;')}"`)
      return `<${typeof info?.tag === 'string' && info.tag !== '' ? info.tag : 'element'}${parts.length > 0 ? ` ${parts.join(' ')}` : ''}>`
    }

    /**
     * Insert one user-text rule that turns a `<dom_info>` block into a compact
     * reference chip. Rules are queried by the conversation's user-text engine;
     * a malformed block simply stays plain text.
     */
    const domInfoRule = {
      id: 'browserElement',
      order: 20,
      match(text, from) {
        const open = text.indexOf(DOM_INFO_OPEN, from)
        if (open < 0) return undefined
        const close = text.indexOf(DOM_INFO_CLOSE, open + DOM_INFO_OPEN.length)
        if (close < 0) return undefined
        const end = close + DOM_INFO_CLOSE.length
        const info = parseElementPayload(text.slice(open, end))
        if (info === undefined) return undefined
        return {
          id: 'browserElement',
          start: open,
          end,
          data: {
            label: chipLabelOf(info),
            selector: typeof info.selector === 'string' ? info.selector : '',
            title: typeof info.title === 'string' ? info.title : '',
            url: typeof info.url === 'string' ? info.url : '',
          },
        }
      },
    }

    /**
     * Hide the `<user_input>` wrapper of a **legacy** single-element message so
     * the chat shows only what the user typed. The original substring is
     * preserved in the node data, so copying the message still reproduces the
     * exact sent text. New interleaved messages have no wrapper; requiring the
     * exact one-dom_info prefix keeps this rule from swallowing user text that
     * merely mentions the tag.
     */
    const userInputRule = {
      id: 'browserElementInput',
      order: 20,
      match(text, from) {
        const open = text.indexOf(USER_INPUT_OPEN, from)
        if (open < 0) return undefined
        const close = text.lastIndexOf(USER_INPUT_CLOSE)
        if (close <= open + USER_INPUT_OPEN.length) return undefined
        const end = close + USER_INPUT_CLOSE.length
        // This block always closes the message; anything after it means the
        // message is not one of ours, so leave the whole text untouched.
        if (end !== text.length) return undefined
        const before = text.slice(0, open)
        const blockOpen = before.indexOf(DOM_INFO_OPEN)
        const blockClose = before.lastIndexOf(DOM_INFO_CLOSE)
        if (blockOpen !== 0 || blockClose < 0) return undefined
        if (before.slice(blockClose + DOM_INFO_CLOSE.length).trim() !== '') return undefined
        if (before.indexOf(DOM_INFO_OPEN, blockOpen + 1) >= 0) return undefined
        return {
          id: 'text',
          start: open,
          end,
          data: { text: text.slice(open, end), display: text.slice(open + USER_INPUT_OPEN.length, close) },
        }
      },
    }

    /**
     * Send one design-mode draft through the Session that owns the Browser tab.
     * Text and element blocks stay in draft order; screenshots are uploaded as
     * prompt images first and cited by file receipt, matching the conversation
     * attachment path. A local submission echo is registered when supported.
     */
    async function sendDraftPrompt(ctx, frame, draft, shots, t) {
      const sessionId = sessionIdOf(frame)
      if (!sessionId) throw new Error(t('error.session'))
      const sessions = ctx.get('sessions')
      if (!sessions) throw new Error(t('error.session'))
      const tokens = Array.isArray(draft.screenshotTokens) ? draft.screenshotTokens : []
      const fileUpload = ctx.get('fileUpload')
      if (tokens.length > 0 && fileUpload === undefined) throw new Error(t('error.attachmentUnsupported'))
      let reference
      let binding = sessions.binding(sessionId)
      if (binding === undefined) {
        reference = sessions.retain(sessionId, { source: 'reference' })
        try { binding = await reference.ready } catch (error) { reference.release(); throw error }
      }
      try {
        const session = binding.session
        const text = buildDraftText(Array.isArray(draft.segments) ? draft.segments : [])
        const imageParts = []
        const pendingImages = []
        for (const token of tokens) {
          const shot = shots.get(token)
          if (shot === undefined) continue
          let file
          try {
            file = pngFileFromDataUrl(shot.dataUrl, shot.name)
          } catch (error) {
            throw new Error(t('error.screenshotUpload', { message: rawError(error) }))
          }
          let uploaded
          try {
            uploaded = await fileUpload.uploadImage(sessionId, file, 'image/png', shot.name)
          } catch (error) {
            throw new Error(t('error.screenshotUpload', { message: rawError(error) }))
          }
          if (uploaded === undefined || uploaded.ok === false) {
            const reason = uploaded?.error?.message ?? uploaded?.error?.code ?? 'rejected'
            throw new Error(t('error.screenshotUpload', { message: String(reason) }))
          }
          imageParts.push({ type: 'file', receiptId: uploaded.value.receiptId })
          pendingImages.push({
            type: 'image',
            value: {
              previewUrl: shot.thumbUrl ?? shot.dataUrl,
              ...(shot.name === '' ? {} : { name: shot.name }),
              ...(shot.width ? { width: shot.width } : {}),
              ...(shot.height ? { height: shot.height } : {}),
            },
          })
        }
        if (text.trim() === '' && imageParts.length === 0) throw new Error(t('error.emptyDraft'))
        let submission
        try {
          submission = session.beginSubmission?.({
            mode: 'queue', text, attachments: pendingImages, onAccept() {}, onRetire() {},
          })
        } catch { submission = undefined }
        try {
          const content = [...imageParts, ...(text === '' ? [] : [{ type: 'text', text }])]
          const result = await session.prompt(content, 'queue', undefined, submission?.requestId)
          if (result && result.ok === false) {
            const reason = result.error?.message ?? result.error?.code ?? 'rejected'
            throw new Error(String(reason))
          }
        } catch (error) {
          submission?.abandon?.()
          throw error
        }
      } finally {
        reference?.release()
      }
    }

    /** Resolve after the guest emitted `dom-ready`; rejects with the given copy on timeout. */
    function waitForDomReady(frame, message) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          frame.removeEventListener('dom-ready', done)
          reject(new Error(message))
        }, 5000)
        function done() {
          clearTimeout(timer)
          frame.removeEventListener('dom-ready', done)
          resolve()
        }
        frame.addEventListener('dom-ready', done)
      })
    }

    /** Resolve the pending picker in one guest page, if any. */
    function cancelPicker(frame) {
      if (typeof frame.executeJavaScript !== 'function') return Promise.resolve()
      const code = `(() => { const picker = window.${ACTIVE_PICKER}; if (picker && typeof picker.cancel === 'function') picker.cancel(); })()`
      return Promise.resolve(frame.executeJavaScript(code)).catch(() => {})
    }

    /** Show a short-lived toast inside the guest page. */
    function notifyGuest(frame, text, tone) {
      if (typeof frame.executeJavaScript !== 'function' || !frame.isConnected) return Promise.resolve()
      const code = `(${browserElementToast.toString()})(${JSON.stringify({ text, tone })})`
      return Promise.resolve(frame.executeJavaScript(code)).catch(() => {})
    }

    /** Crosshair glyph for the tab-menu action. */
    function PickerIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('circle', { cx: 8, cy: 8, r: 4.1, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', {
          d: 'M8 1.7v2.1M8 12.2v2.1M1.7 8h2.1M12.2 8h2.1',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        }))
    }

    /** Camera glyph for the whole-tab screenshot action. */
    function ScreenshotIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M1.9 5.3h2.8l1.1-1.8h4.4l1.1 1.8h2.8v8H1.9z',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
        }),
        h('circle', { cx: 8, cy: 9.1, r: 2.4, stroke: 'currentColor', strokeWidth: 1.3 }))
    }

    /** Document glyph for the whole-page text action. */
    function PageTextIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M3.7 1.9h5.1l3.5 3.5v8.7H3.7z',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M8.8 1.9v3.5h3.5',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M6 8.2h4M6 10.4h4M6 12.6h3',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        }))
    }

    /** Tab-title marker for a browser tab currently in design mode. */
    function designTabCss(tabIds) {
      const accent = 'var(--dsw-alias-state-business-primary)'
      return tabIds.map((tabId) => {
        const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(String(tabId))
          : String(tabId).replace(/["\\]/g, '\\$&')
        return `span[data-sidebar-right-tab="${escaped}"]{color:${accent}!important}`
          + `span[data-sidebar-right-tab="${escaped}"]::before{content:"";display:inline-block;width:6px;height:6px;margin-right:5px;border-radius:50%;background:${accent};flex:0 0 auto;vertical-align:middle}`
      }).join('')
    }

    /** Root host for the chip/dialog styles and the design-mode tab marker. */
    function PluginStyles(props) {
      useSyncExternalStore(props.runs.signal.subscribe, props.runs.signal.getSnapshot)
      return h('style', null, PLUGIN_CSS + designTabCss(props.runs.designTabIds()))
    }

    /** Minimal observable: the tab menu and the tab marker follow mode changes. */
    function createSignal() {
      let value = 0
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        bump: () => {
          value += 1
          for (const listener of listeners) listener()
        },
      }
    }

    /** The mounted frame of one tab body, when it exists right now. */
    function frameInTab(tabId) {
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(String(tabId))
        : String(tabId)
      const frame = document.querySelector(`[data-sidebar-right-tab="${escaped}"] ${FRAME_SELECTOR}`)
      return frame instanceof HTMLElement ? frame : null
    }

    /**
     * Wait for one tab body's frame to mount: a never-visited tab body mounts
     * only after it is focused, so the menu and the shortcut wait briefly.
     * @param tabId - the tab whose body should appear.
     * @param timeoutMs - upper bound before resolving null.
     * @returns the frame, or null after the timeout.
     */
    function waitForTabFrame(tabId, timeoutMs) {
      const immediate = frameInTab(tabId)
      if (immediate !== null) return Promise.resolve(immediate)
      return new Promise((resolve) => {
        let settled = false
        let observer
        let timer
        const finish = (frame) => {
          if (settled) return
          settled = true
          if (observer !== undefined) observer.disconnect()
          clearTimeout(timer)
          resolve(frame)
        }
        observer = new MutationObserver(() => {
          const frame = frameInTab(tabId)
          if (frame !== null) finish(frame)
        })
        observer.observe(document.body, { childList: true, subtree: true })
        timer = setTimeout(() => { finish(null) }, timeoutMs)
      })
    }

    /**
     * Arm the picker once, rejecting as soon as the page starts a real
     * navigation: the guest promise may never settle after the document is
     * replaced, and the loop must be able to wait for the next dom-ready.
     */
    function armOnce(frame, options) {
      const code = `(${browserElementPicker.toString()})(${JSON.stringify(options)})`
      return new Promise((resolve, reject) => {
        let settled = false
        const cleanup = () => {
          frame.removeEventListener('did-start-navigation', onNavigation)
          frame.removeEventListener('destroyed', onGone)
          frame.removeEventListener('render-process-gone', onGone)
        }
        const settle = (fn, value) => {
          if (settled) return
          settled = true
          cleanup()
          fn(value)
        }
        const onNavigation = (event) => {
          if (!event) return
          if (event.isMainFrame === false || event.isInPlace === true || event.isSameDocument === true) return
          settle(reject, new Error('page changed'))
        }
        const onGone = () => settle(reject, new Error('page gone'))
        frame.addEventListener('did-start-navigation', onNavigation)
        frame.addEventListener('destroyed', onGone)
        frame.addEventListener('render-process-gone', onGone)
        let running
        try { running = frame.executeJavaScript(code) } catch (error) {
          settle(reject, error)
          return
        }
        Promise.resolve(running).then(
          value => settle(resolve, value),
          error => settle(reject, error),
        )
      })
    }

    /**
     * Arm the web-selection quote pill once, rejecting on navigation/destruction
     * for the same reason as `armOnce`. The guest stays pending until the user
     * quotes a selection or the host disposes it.
     */
    function armPageQuote(frame, options) {
      const code = `(${browserPageQuote.toString()})(${JSON.stringify(options)})`
      return new Promise((resolve, reject) => {
        let settled = false
        const cleanup = () => {
          frame.removeEventListener('did-start-navigation', onNavigation)
          frame.removeEventListener('destroyed', onGone)
          frame.removeEventListener('render-process-gone', onGone)
        }
        const settle = (fn, value) => {
          if (settled) return
          settled = true
          cleanup()
          fn(value)
        }
        const onNavigation = (event) => {
          if (!event) return
          if (event.isMainFrame === false || event.isInPlace === true || event.isSameDocument === true) return
          settle(reject, new Error('page changed'))
        }
        const onGone = () => settle(reject, new Error('page gone'))
        frame.addEventListener('did-start-navigation', onNavigation)
        frame.addEventListener('destroyed', onGone)
        frame.addEventListener('render-process-gone', onGone)
        let running
        try { running = frame.executeJavaScript(code) } catch (error) {
          settle(reject, error)
          return
        }
        Promise.resolve(running).then(
          value => settle(resolve, value),
          error => settle(reject, error),
        )
      })
    }

    /**
     * Design-mode runs keyed by tab id. A tab is either browsing or designing;
     * a designing tab keeps re-arming the guest picker after every send, and
     * only leaves the mode through the toggle, the page pill, or a failure.
     * @param ctx - Client context (Session access).
     * @param t - translate function.
     * @param notify - host toast for failures the guest cannot show.
     */
    function createPickerRuns(ctx, t, notify) {
      const states = new Map()
      const signal = createSignal()
      let disposed = false
      let sequence = 0
      let shotSequence = 0

      const modeOf = (tabId) => states.get(tabId)?.mode ?? 'browse'
      const hasDraft = (tabId) => states.get(tabId)?.draft !== undefined
      const designTabIds = () => {
        const ids = []
        for (const [tabId, state] of states) if (state.mode === 'design') ids.push(tabId)
        return ids
      }

      const publish = (tabId, patch) => {
        if (disposed) return
        const current = states.get(tabId) ?? { tabId, mode: 'browse', token: 0, shots: new Map() }
        states.set(tabId, { ...current, ...patch })
        signal.bump()
      }

      /** Accept only the draft shapes the guest may return. */
      const validDraft = (value) => {
        if (value === null || typeof value !== 'object') return undefined
        const segments = Array.isArray(value.segments)
          ? value.segments.filter(segment => segment !== null && typeof segment === 'object'
            && ((segment.type === 'text' && typeof segment.text === 'string')
              || (segment.type === 'element' && segment.info !== null && typeof segment.info === 'object')))
          : []
        const screenshotTokens = Array.isArray(value.screenshotTokens)
          ? value.screenshotTokens.filter(token => typeof token === 'string')
          : []
        if (segments.length === 0 && screenshotTokens.length === 0) return undefined
        return { segments, screenshotTokens }
      }

      const prefillOf = (state) => {
        if (state === undefined || state.draft === undefined) return undefined
        const screenshots = state.draft.screenshotTokens.flatMap((token) => {
          const shot = state.shots?.get(token)
          return shot === undefined ? [] : [{ token, thumbUrl: shot.thumbUrl, name: shot.name }]
        })
        return { draft: state.draft, screenshots }
      }

      /**
       * Let the guest paint the picker's removal before capturing. The host
       * captures right after the picker Promise settles, and `capturePage()`
       * can otherwise return the previous frame with the marquee border still
       * composited into the image.
       */
      const settleGuestPaint = async (frame) => {
        if (typeof frame.executeJavaScript !== 'function') return
        try {
          await withTimeout(
            frame.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'),
            1000,
            t('error.timeout'),
          )
        } catch { /* the capture proceeds; a stale frame is better than no screenshot */ }
        // The guest hides the overlay and waits for two animation frames before
        // resolving; this extra tick lets the compositor commit the clean frame.
        await new Promise(resolve => setTimeout(resolve, 80))
      }

      /** Capture one guest rectangle, with the picker already closed so its overlay is excluded. */
      const captureRegion = async (frame, rect) => {
        if (typeof frame.capturePage !== 'function') throw new Error(t('error.screenshotUnsupported'))
        await settleGuestPaint(frame)
        const zoom = typeof frame.getZoomFactor === 'function' ? (Number(frame.getZoomFactor()) || 1) : 1
        const source = rect !== null && typeof rect === 'object' ? rect : {}
        const x = Math.max(0, Math.round((Number(source.x) || 0) * zoom))
        const y = Math.max(0, Math.round((Number(source.y) || 0) * zoom))
        const width = Math.max(1, Math.round((Number(source.width) || 0) * zoom))
        const height = Math.max(1, Math.round((Number(source.height) || 0) * zoom))
        const image = await withTimeout(
          frame.capturePage({ x, y, width, height }), TAB_ACTION_TIMEOUT, t('error.timeout'),
        )
        if (image === null || typeof image !== 'object'
          || (typeof image.isEmpty === 'function' && image.isEmpty())) {
          throw new Error(t('error.screenshotEmpty'))
        }
        const dataUrl = typeof image.toDataURL === 'function' ? image.toDataURL() : ''
        if (!dataUrl.startsWith('data:image/')) throw new Error(t('error.screenshotUnsupported'))
        const size = typeof image.getSize === 'function' ? image.getSize() : { width, height }
        let thumbUrl = dataUrl
        try {
          if (typeof image.resize === 'function' && size.width > 160) {
            thumbUrl = image.resize({ width: 160 }).toDataURL()
          }
        } catch { thumbUrl = dataUrl }
        return { dataUrl, thumbUrl, width: size.width || width, height: size.height || height }
      }

      const addShot = (tabId, image) => {
        const state = states.get(tabId)
        if (state === undefined) return undefined
        const token = `shot-${++shotSequence}`
        const name = `page-region-${shotSequence}.png`
        const shots = new Map(state.shots ?? [])
        shots.set(token, { ...image, name })
        return { token, shots }
      }

      const failMode = (tabId, message) => {
        publish(tabId, { mode: 'browse', frame: undefined, token: 0, error: message })
        notify(message, false)
      }

      const loop = async (tabId, frame, token) => {
        const isActive = () => !disposed
          && states.get(tabId)?.mode === 'design'
          && states.get(tabId)?.token === token
        let options = {}
        const initial = states.get(tabId)
        if (initial !== undefined && initial.draft !== undefined) {
          const prefill = prefillOf(initial)
          if (prefill !== undefined) options.prefill = prefill
          publish(tabId, { draft: undefined })
        }
        while (isActive()) {
          try { frame.focus() } catch { /* focus is best-effort */ }
          let result
          try {
            result = await armOnce(frame, { lang: languageOf(ctx), accent: accentColor(), ...options })
          } catch (armError) {
            if (!isActive()) return
            if (!frame.isConnected || (armError instanceof Error && armError.message === 'page gone')) {
              failMode(tabId, t('error.unsupported'))
              return
            }
            try {
              await waitForDomReady(frame, t('error.notReady'))
            } catch (waitError) {
              if (!isActive()) return
              failMode(tabId, rawError(waitError))
              return
            }
            options = {}
            continue
          }
          options = {}

          if (result !== null && typeof result === 'object' && result.action === 'exit') {
            const draft = validDraft(result.draft)
            publish(tabId, { draft, error: undefined, mode: 'browse', frame: undefined, token: 0 })
            if (draft !== undefined) void notifyGuest(frame, t('toast.draftKept'), 'success')
            return
          }

          if (!isActive()) return

          if (result !== null && typeof result === 'object' && result.action === 'capture') {
            const draft = validDraft(result.draft) ?? { segments: [], screenshotTokens: [] }
            try {
              const image = await captureRegion(frame, result.rect)
              if (!isActive()) return
              const added = addShot(tabId, image)
              if (added === undefined) return
              const nextDraft = {
                segments: draft.segments,
                screenshotTokens: [...draft.screenshotTokens, added.token],
              }
              publish(tabId, { shots: added.shots, draft: nextDraft, error: undefined })
              options = { prefill: prefillOf(states.get(tabId)), error: undefined }
              continue
            } catch (captureError) {
              const reason = rawError(captureError)
              const message = t('error.screenshot', { message: reason })
              if (states.has(tabId)) publish(tabId, { draft, error: message })
              if (!isActive()) return
              options = { prefill: prefillOf(states.get(tabId)), error: message }
              void notifyGuest(frame, message.slice(0, 160), 'error')
              continue
            }
          }

          if (result !== null && typeof result === 'object' && result.action === 'send') {
            const draft = validDraft(result.draft)
            if (draft === undefined) { options = {}; continue }
            try {
              await sendDraftPrompt(ctx, frame, draft, states.get(tabId)?.shots ?? new Map(), t)
            } catch (sendError) {
              const reason = rawError(sendError)
              const message = t('error.send', { message: reason })
              if (states.has(tabId)) publish(tabId, { draft, error: message })
              if (!isActive()) return
              options = { prefill: prefillOf(states.get(tabId)), error: message }
              void notifyGuest(frame, t('toast.failed', { message: reason.slice(0, 160) }), 'error')
              continue
            }
            if (!isActive()) return
            publish(tabId, { draft: undefined, shots: new Map(), error: undefined })
            void notifyGuest(frame, t('toast.sent'), 'success')
            options = {}
            continue
          }

          if (!isActive()) return
        }
      }

      const enterMode = (tabId, frame) => {
        if (disposed || modeOf(tabId) === 'design') return
        if (typeof frame.executeJavaScript !== 'function') {
          notify(t('error.unsupported'), false)
          return
        }
        const token = ++sequence
        publish(tabId, { mode: 'design', frame, token, error: undefined })
        void loop(tabId, frame, token)
      }

      const exitMode = (tabId) => {
        const state = states.get(tabId)
        if (state === undefined || state.mode !== 'design') return
        publish(tabId, { mode: 'browse' })
        if (state.frame !== undefined) void cancelPicker(state.frame)
      }

      const toggleMode = (tabId, frame) => {
        if (modeOf(tabId) === 'design') exitMode(tabId)
        else enterMode(tabId, frame)
      }

      const dispose = () => {
        if (disposed) return
        disposed = true
        for (const state of states.values()) {
          if (state.frame !== undefined) void cancelPicker(state.frame)
        }
        states.clear()
      }

      return { signal, modeOf, hasDraft, designTabIds, enterMode, exitMode, toggleMode, dispose }
    }

    /** Inline chip glyph for one page-element reference. */
    function ElementChipGlyph() {
      return h('svg', {
        className: 'dsh-ber-glyph', width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
      },
      h('circle', { cx: 8, cy: 8, r: 4.2, stroke: 'currentColor', strokeWidth: 1.4 }),
      h('path', {
        d: 'M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
      }))
    }

    /** One labelled section with a scrollable monospace body. */
    function ElementSection(props) {
      return h('section', { className: 'dsh-ber-section' },
        h('span', { className: 'dsh-ber-caption' }, props.caption),
        h('pre', { className: 'dsh-ber-pre' }, props.body))
    }

    /**
     * Inline reference for one user message: a chip in place of the raw
     * `<dom_info>` block, and a dialog holding the complete element snapshot.
     * Rendered read-only in previews, where `interactive` is false.
     * @param props - parsed node, original text, interaction policy, and copy.
     */
    function ElementReferenceChip(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT
      const { node, raw, interactive = false } = props
      const [open, setOpen] = useState(false)
      const chipRef = useRef(null)
      const closeRef = useRef(null)
      const details = useMemo(() => parseElementPayload(raw), [raw])
      const label = typeof node?.data?.label === 'string' && node.data.label !== ''
        ? node.data.label
        : t('ref.chip')
      const summary = details === undefined ? '' : `${details.title ? `${details.title} — ` : ''}${details.url ?? ''}`

      useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          try { chipRef.current?.focus({ preventScroll: true }) } catch { /* focus is best-effort */ }
        }
        document.addEventListener('keydown', onKey, true)
        const timer = setTimeout(() => {
          try { closeRef.current?.focus({ preventScroll: true }) } catch { /* focus is best-effort */ }
        }, 0)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open])

      const close = () => {
        setOpen(false)
        try { chipRef.current?.focus({ preventScroll: true }) } catch { /* focus is best-effort */ }
      }

      const chip = interactive && details !== undefined
        ? h('button', {
          ref: chipRef,
          type: 'button',
          className: 'dsh-ber-chip',
          title: `${t('ref.open')}${details.selector ? ` · ${details.selector}` : ''}`,
          'aria-label': t('ref.open'),
          onClick: () => { setOpen(true) },
        }, h(ElementChipGlyph), h('span', { className: 'dsh-ber-label' }, label))
        : h('span', {
          className: 'dsh-ber-chip',
          title: details?.selector ?? undefined,
        }, h(ElementChipGlyph), h('span', { className: 'dsh-ber-label' }, label))

      if (!open || details === undefined) return chip

      const rows = []
      rows.push([t('modal.url'), summary])
      if (details.selector) rows.push([t('modal.selector'), details.selector])
      rows.push([t('modal.element'), elementSummary(details)])
      if (details.text) rows.push([t('modal.text'), details.text])
      const rect = details.rect
      if (rect && typeof rect === 'object') {
        rows.push([t('modal.size'), `${rect.width ?? 0} × ${rect.height ?? 0} @ (${rect.x ?? 0}, ${rect.y ?? 0})`])
      }
      const styles = details.styles !== null && typeof details.styles === 'object' ? details.styles : {}
      const styleLines = Object.entries(styles)
        .map(([name, value]) => `${name}: ${value};`)
        .join('\n')
      const dialog = h('div', {
        className: 'dsh-ber-mask',
        onMouseDown: (event) => { if (event.target === event.currentTarget) close() },
      },
      h('div', {
        className: 'dsh-ber-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('modal.title'),
      },
      h('div', { className: 'dsh-ber-head' },
        h('div', { className: 'dsh-ber-heading' },
          h('h2', { className: 'dsh-ber-title' }, t('modal.title')),
          h('p', { className: 'dsh-ber-subtitle', title: summary }, summary)),
        h('button', {
          ref: closeRef, type: 'button', className: 'dsh-ber-close', 'aria-label': t('modal.close'), onClick: close,
        }, '×')),
      h('div', { className: 'dsh-ber-body' },
        h('dl', { className: 'dsh-ber-rows' }, rows.flatMap(([name, value]) => [
          h('dt', { key: `k:${name}` }, name),
          h('dd', { key: `v:${name}` }, value),
        ])),
        styleLines !== '' ? h(ElementSection, { caption: t('modal.styles'), body: styleLines }) : null,
        typeof details.html === 'string' && details.html !== ''
          ? h(ElementSection, { caption: t('modal.html'), body: details.html })
          : null)))

      return h(React.Fragment, null, chip, createPortal(dialog, document.body))
    }

    /**
     * Self-contained design-mode composer. Serialized into the visited page, so
     * it must not reference any identifier outside its own body. It stays open
     * until the user sends, exits the mode, or the host cancels the picker; a
     * dragged region ends it with a capture request, and the host re-arms it
     * with the draft and screenshot previews.
     * @param options - `{ lang, accent, prefill?: { draft, screenshots }, error? }`.
     * @returns `{ action: 'send', draft }`, `{ action: 'capture', rect, draft }`,
     * or `{ action: 'exit', draft }`.
     */
    function browserElementPicker(options) {
      var GLOBAL_KEY = '__dshBrowserElementPicker'
      var lang = options && options.lang === 'zh' ? 'zh' : 'en'
      var accent = options && typeof options.accent === 'string' && options.accent ? options.accent : '#4D6BFE'
      var prefill = options && options.prefill && typeof options.prefill === 'object' ? options.prefill : null
      var prefillError = options && typeof options.error === 'string' ? options.error : ''
      var copy = lang === 'zh'
        ? {
          hint: '设计模式 · 点击引用 · 拖动框选截图',
          exit: '退出',
          placeholder: '输入消息；点击页面元素插入引用，拖动框选截图',
          send: '发送',
          close: '关闭',
          panelLabel: '元素引用草稿',
          keyHint: 'Enter 发送 · Shift+Enter 换行',
          remove: '移除引用',
          shotRemove: '移除截图',
          empty: '输入内容或选择页面元素后再发送',
          tooManyElements: '最多同时引用 20 个元素',
          tooManyShots: '最多添加 8 张截图',
        }
        : {
          hint: 'Design mode · click to reference · drag to capture',
          exit: 'Exit',
          placeholder: 'Type a message; click page elements to reference them, drag to capture',
          send: 'Send',
          close: 'Close',
          panelLabel: 'Element reference draft',
          keyHint: 'Enter to send · Shift+Enter for a new line',
          remove: 'Remove reference',
          shotRemove: 'Remove screenshot',
          empty: 'Type something or pick a page element first',
          tooManyElements: 'At most 20 elements per message',
          tooManyShots: 'At most 8 screenshots per message',
        }

      var previous = window[GLOBAL_KEY]
      if (previous && typeof previous.cancel === 'function') {
        try { previous.cancel() } catch (error) { /* the previous picker is replaced below */ }
      }
      // The web-selection pill belongs to browse mode; stand it down while the
      // design-mode picker owns the page, and bring it back when the picker exits.
      var pageQuote = window.__dshBrowserQuote
      if (pageQuote && typeof pageQuote.hide === 'function') {
        try { pageQuote.hide() } catch (error) { /* best effort */ }
      }

      return new Promise(function (resolve) {
        var settled = false
        var elements = []
        var screenshots = []
        var savedRange = null
        var hovered = null
        var pointer = { x: 0, y: 0, known: false }
        var swallowTimer = 0
        var drag = null
        var panel = null
        var editor = null
        var sendButton = null
        var shotsStrip = null
        var errorRow = null
        var marquee = null

        function element(tag, className) {
          var node = document.createElement(tag)
          if (className) node.className = className
          return node
        }

        var host = element('div')
        host.setAttribute('data-dsh-browser-picker', '')
        host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: 100%; height: 100%; z-index: 2147483647; pointer-events: none;'
        var shadow = host.attachShadow({ mode: 'open' })
        var style = element('style')
        style.textContent = [
          ':host { all: initial; }',
          '* { box-sizing: border-box; }',
          '.hl { position: fixed; pointer-events: none; display: none; border: 2px solid ' + accent + '; background: color-mix(in srgb, ' + accent + ' 14%, transparent); border-radius: 3px; }',
          '.hl-tag { position: fixed; pointer-events: none; display: none; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 6px; border-radius: 4px; color: #fff; background: ' + accent + '; font: 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace; }',
          '.hint { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; max-width: calc(100vw - 24px); padding: 5px 5px 5px 12px; border-radius: 999px; background: rgba(18,20,26,.94); color: #f5f6f8; font: 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.28); pointer-events: auto; }',
          '.hint-dot { width: 6px; height: 6px; border-radius: 50%; background: ' + accent + '; flex: 0 0 auto; }',
          '.hint-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.hint-exit { flex: 0 0 auto; display: inline-flex; align-items: center; height: 24px; padding: 0 9px; color: #dfe3ea; background: rgba(255,255,255,.1); border: 0; border-radius: 999px; cursor: pointer; font: 12px/1 system-ui, sans-serif; }',
          '.hint-exit:hover { color: #fff; background: rgba(255,255,255,.18); }',
          '.marquee { position: fixed; display: none; border: 2px solid ' + accent + '; background: color-mix(in srgb, ' + accent + ' 12%, transparent); border-radius: 4px; pointer-events: none; }',
          '.panel { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 8px; width: min(560px, calc(100vw - 20px)); max-height: min(62vh, 540px); padding: 10px; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(24,26,33,.98); color: #f2f3f5; box-shadow: 0 16px 44px rgba(0,0,0,.42); font: 13px/19px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; pointer-events: auto; }',
          '.panel-head { display: flex; align-items: center; gap: 8px; }',
          '.panel-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #8f96a3; font: 11px/16px system-ui, -apple-system, sans-serif; }',
          '.x { flex: 0 0 auto; width: 24px; height: 24px; padding: 0; color: #c9ccd4; background: transparent; border: 0; border-radius: 6px; cursor: pointer; font: 15px/1 system-ui, sans-serif; }',
          '.x:hover { color: #fff; background: rgba(255,255,255,.12); }',
          '.editor { min-height: 64px; max-height: 32vh; overflow: auto; padding: 8px 9px; border-radius: 9px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.06); color: #f7f8fa; outline: none; white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/19px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }',
          '.editor:focus { border-color: ' + accent + '; box-shadow: 0 0 0 1px ' + accent + '; }',
          '.editor:empty::before { content: attr(data-placeholder); color: #7f8794; pointer-events: none; }',
          '.chip { display: inline-flex; align-items: center; gap: 3px; max-width: 100%; margin: 0 2px; padding: 0 3px 0 7px; border-radius: 999px; background: rgba(255,255,255,.1); color: #dfe3ea; font: 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace; vertical-align: baseline; user-select: none; }',
          '.chip-label { max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
          '.chip-x, .shot-x { flex: 0 0 auto; width: 16px; height: 16px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #aeb5c0; cursor: pointer; font: 12px/1 system-ui, sans-serif; }',
          '.chip-x:hover, .shot-x:hover { color: #fff; background: rgba(255,255,255,.16); }',
          '.shots { display: flex; flex-wrap: wrap; gap: 6px; }',
          '.shots[hidden] { display: none; }',
          '.shot { position: relative; width: 64px; height: 64px; border-radius: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,.14); background: #111; }',
          '.shot img { display: block; width: 100%; height: 100%; object-fit: cover; }',
          '.shot .shot-x { position: absolute; top: 2px; right: 2px; background: rgba(18,20,26,.82); }',
          '.error { padding: 6px 8px; border-radius: 6px; color: #ffb4b4; background: rgba(190,40,40,.18); font: 11px/16px system-ui, -apple-system, sans-serif; }',
          '.foot { display: flex; align-items: center; gap: 8px; }',
          '.keys { flex: 1 1 auto; color: #8f96a3; font: 11px/16px system-ui, -apple-system, sans-serif; }',
          '.send { flex: 0 0 auto; height: 28px; padding: 0 14px; color: #fff; background: ' + accent + '; border: 0; border-radius: 7px; cursor: pointer; font: 12px/1 system-ui, sans-serif; }',
          '.send[disabled] { opacity: .45; cursor: default; }',
          '@media (prefers-reduced-motion: reduce) { .panel, .hint { transition: none; } }',
        ].join('\n')
        var adopted = false
        try {
          if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
            var sheet = new CSSStyleSheet()
            sheet.replaceSync(style.textContent)
            shadow.adoptedStyleSheets = [sheet]
            adopted = true
          }
        } catch (error) { adopted = false }
        if (!adopted) shadow.appendChild(style)

        var highlight = element('div', 'hl')
        var highlightTag = element('div', 'hl-tag')
        var hint = element('div', 'hint')
        hint.setAttribute('role', 'status')
        hint.setAttribute('aria-live', 'polite')
        var hintDot = element('span', 'hint-dot')
        var hintText = element('span', 'hint-text')
        hintText.textContent = copy.hint
        var hintExit = element('button', 'hint-exit')
        hintExit.type = 'button'
        hintExit.title = copy.exit
        hintExit.setAttribute('aria-label', copy.exit)
        hintExit.textContent = copy.exit
        hintExit.addEventListener('click', function (event) { event.stopPropagation(); exit() })
        hint.append(hintDot, hintText, hintExit)
        marquee = element('div', 'marquee')
        shadow.append(highlight, highlightTag, hint, marquee)

        function escapeIdentifier(value) {
          if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value)
          return String(value).replace(/[^A-Za-z0-9_-]/g, '\\$&')
        }

        function cssPath(target) {
          var parts = []
          var node = target
          var guard = 0
          while (node && node.nodeType === 1 && guard < 8) {
            guard += 1
            if (node.id && /^[A-Za-z][A-Za-z0-9_-]*$/.test(node.id)) {
              parts.unshift('#' + escapeIdentifier(node.id))
              break
            }
            var part = node.tagName.toLowerCase()
            var parent = node.parentElement
            if (parent) {
              var same = []
              for (var index = 0; index < parent.children.length; index += 1) {
                if (parent.children[index].tagName === node.tagName) same.push(parent.children[index])
              }
              if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')'
            }
            parts.unshift(part)
            if (parent) { node = parent; continue }
            var root = node.getRootNode ? node.getRootNode() : null
            if (root && root.host) { parts.unshift('::shadow'); node = root.host; continue }
            break
          }
          return parts.join(' > ')
        }

        function describe(target) {
          var rect = target.getBoundingClientRect()
          var tag = target.tagName.toLowerCase()
          var attributeNames = ['id', 'class', 'name', 'type', 'role', 'aria-label', 'placeholder', 'href', 'src', 'alt', 'title', 'data-testid', 'for']
          var attributes = {}
          for (var index = 0; index < attributeNames.length; index += 1) {
            var value = target.getAttribute(attributeNames[index])
            if (value === null || value === '') continue
            attributes[attributeNames[index]] = String(value).slice(0, 160)
          }
          var password = tag === 'input' && String(target.type) === 'password'
          var text = ''
          var html = '<input type="password">'
          if (!password) {
            text = String(target.innerText || target.textContent || '').replace(/\s+/g, ' ').trim()
            if (text.length > 300) text = text.slice(0, 300) + '…'
            html = String(target.outerHTML || '').replace(/\s+/g, ' ').trim()
            if (html.length > 1200) html = html.slice(0, 1200) + '…'
          }
          var computed = window.getComputedStyle(target)
          var styleNames = ['display', 'position', 'flex-direction', 'align-items', 'justify-content', 'gap', 'font-size', 'font-weight', 'line-height', 'color', 'background-color', 'border', 'border-radius', 'padding', 'margin']
          var styles = {}
          for (var name = 0; name < styleNames.length; name += 1) {
            var computedValue = computed.getPropertyValue(styleNames[name])
            if (computedValue === '') continue
            styles[styleNames[name]] = computedValue.slice(0, 80)
          }
          return {
            url: window.location.href,
            title: document.title,
            selector: cssPath(target),
            tag: tag,
            attrs: attributes,
            text: text,
            html: html,
            styles: styles,
            rect: { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
            viewport: { width: window.innerWidth, height: window.innerHeight },
          }
        }

        function descriptor(target) {
          var name = target.tagName.toLowerCase()
          if (target.id) name += '#' + target.id
          else if (target.classList && target.classList.length > 0) name += '.' + target.classList[0]
          return name.length > 42 ? name.slice(0, 42) + '…' : name
        }

        function paint(target) {
          var rect = target.getBoundingClientRect()
          highlight.style.display = 'block'
          highlight.style.left = Math.round(rect.left) + 'px'
          highlight.style.top = Math.round(rect.top) + 'px'
          highlight.style.width = Math.max(1, Math.round(rect.width)) + 'px'
          highlight.style.height = Math.max(1, Math.round(rect.height)) + 'px'
          highlightTag.style.display = 'block'
          highlightTag.textContent = descriptor(target)
          var tagTop = rect.top - 22
          highlightTag.style.left = Math.max(4, Math.round(rect.left)) + 'px'
          highlightTag.style.top = (tagTop < 4 ? Math.round(rect.top) + 4 : tagTop) + 'px'
        }

        function hidePaint() {
          highlight.style.display = 'none'
          highlightTag.style.display = 'none'
        }

        function targetOf(event) {
          var path = event.composedPath ? event.composedPath() : []
          if (path.indexOf(host) !== -1) return null
          var node = path.length > 0 ? path[0] : event.target
          if (node && node.nodeType === 3) node = node.parentElement
          if (!node || node.nodeType !== 1) return null
          if (node === host || host.contains(node)) return null
          return node
        }

        function chipText(info) {
          var name = info && info.tag ? String(info.tag) : 'element'
          var id = info && info.attrs && info.attrs.id
          if (id) name += '#' + String(id)
          else {
            var cls = info && info.attrs && info.attrs.class
            if (cls) {
              var first = String(cls).trim().split(/\s+/)[0]
              if (first) name += '.' + first
            }
          }
          var text = info && info.text ? String(info.text).replace(/\s+/g, ' ').trim() : ''
          if (text) name += ' · ' + (text.length > 12 ? text.slice(0, 12) + '…' : text)
          return name
        }

        function insideChip(node) {
          if (!node) return false
          var elementNode = node.nodeType === 1 ? node : node.parentElement
          return elementNode && elementNode.closest ? elementNode.closest('[data-dsh-chip]') !== null : false
        }

        function saveSelection() {
          var selection = window.getSelection && window.getSelection()
          if (!selection || selection.rangeCount === 0) return
          var range = selection.getRangeAt(0)
          if (!editor.contains(range.commonAncestorContainer) || insideChip(range.startContainer)) return
          savedRange = range.cloneRange()
        }

        function liveRange() {
          var selection = window.getSelection && window.getSelection()
          if (!selection || selection.rangeCount === 0) return null
          var range = selection.getRangeAt(0)
          if (!editor.contains(range.commonAncestorContainer) || insideChip(range.startContainer)) return null
          return range
        }

        function savedRangeInEditor() {
          if (!savedRange) return null
          var start = savedRange.startContainer
          var node = start && start.nodeType === 1 ? start : start && start.parentElement
          if (!node || !editor.contains(node) || insideChip(start) || !node.isConnected) return null
          try {
            var clone = savedRange.cloneRange()
            clone.collapse(true)
            return clone
          } catch (error) { return null }
        }

        function placeCaretAtEnd() {
          var range = document.createRange()
          range.selectNodeContents(editor)
          range.collapse(false)
          var selection = window.getSelection && window.getSelection()
          if (!selection) return
          selection.removeAllRanges()
          selection.addRange(range)
        }

        function placeCaretAfter(node) {
          var range = document.createRange()
          range.setStartAfter(node)
          range.collapse(true)
          var selection = window.getSelection && window.getSelection()
          if (!selection) return
          selection.removeAllRanges()
          selection.addRange(range)
        }

        function refreshSend() {
          if (!sendButton) return
          var segments = collectSegments()
          sendButton.disabled = segments.length === 0 && screenshots.length === 0
        }

        function showError(message) {
          if (!panel) return
          if (errorRow && errorRow.parentNode) errorRow.parentNode.removeChild(errorRow)
          errorRow = element('div', 'error')
          errorRow.setAttribute('role', 'alert')
          errorRow.textContent = message
          panel.insertBefore(errorRow, panel.querySelector('.foot'))
        }

        function clearError() {
          if (!errorRow) return
          if (errorRow.parentNode) errorRow.parentNode.removeChild(errorRow)
          errorRow = null
        }

        function makeChip(info, index) {
          var chip = element('span', 'chip')
          chip.contentEditable = 'false'
          chip.setAttribute('data-dsh-chip', '')
          chip.dataset.index = String(index)
          var label = element('span', 'chip-label')
          label.textContent = chipText(info)
          var remove = element('button', 'chip-x')
          remove.type = 'button'
          remove.textContent = '×'
          remove.title = copy.remove
          remove.setAttribute('aria-label', copy.remove)
          remove.addEventListener('pointerdown', function (event) { event.stopPropagation() })
          remove.addEventListener('click', function (event) {
            event.preventDefault()
            event.stopPropagation()
            removeChip(chip)
          })
          chip.append(label, remove)
          return chip
        }

        function removeChip(chip) {
          if (!chip || !chip.parentNode) return
          chip.parentNode.removeChild(chip)
          try { editor.focus({ preventScroll: true }) } catch (error) { /* best effort */ }
          saveSelection()
          refreshSend()
        }

        function insertChip(info) {
          if (elements.length >= 20) {
            showError(copy.tooManyElements)
            return
          }
          var index = elements.length
          elements.push(info)
          var chip = makeChip(info, index)
          // Resolve the caret *before* focusing. Focusing an unfocused
          // contenteditable can park the selection at the very start, which
          // made every page click insert at the beginning of the draft.
          var range = savedRangeInEditor()
            || (document.activeElement === editor ? liveRange() : null)
          try { editor.focus({ preventScroll: true }) } catch (error) { /* best effort */ }
          if (range) {
            try {
              var selection = window.getSelection && window.getSelection()
              if (selection) {
                selection.removeAllRanges()
                selection.addRange(range.cloneRange())
              }
              range.deleteContents()
              range.insertNode(chip)
              var space = document.createTextNode(' ')
              var after = document.createRange()
              after.setStartAfter(chip)
              after.collapse(true)
              after.insertNode(space)
              after.setStartAfter(space)
              after.collapse(true)
              if (selection) {
                selection.removeAllRanges()
                selection.addRange(after)
              }
              saveSelection()
              clearError()
              refreshSend()
              return
            } catch (error) {
              if (chip.parentNode) chip.parentNode.removeChild(chip)
            }
          }
          editor.appendChild(chip)
          editor.appendChild(document.createTextNode(' '))
          placeCaretAtEnd()
          saveSelection()
          clearError()
          refreshSend()
        }

        function collectSegments() {
          var segments = []
          function pushText(text) {
            if (text === '') return
            var last = segments.length > 0 ? segments[segments.length - 1] : null
            if (last && last.type === 'text') last.text += text
            else segments.push({ type: 'text', text: text })
          }
          function walk(node) {
            if (!node) return
            if (node.nodeType === 3) { pushText(node.nodeValue || ''); return }
            if (node.nodeType !== 1) return
            if (node.getAttribute && node.getAttribute('data-dsh-chip') !== null) {
              var index = Number(node.dataset.index)
              var info = elements[index]
              if (info) segments.push({ type: 'element', info: info })
              return
            }
            if (node.tagName === 'BR') { pushText('\n'); return }
            var block = node !== editor && (node.tagName === 'DIV' || node.tagName === 'P')
            if (block) pushText('\n')
            for (var index = 0; index < node.childNodes.length; index += 1) walk(node.childNodes[index])
            if (block) pushText('\n')
          }
          for (var index = 0; index < editor.childNodes.length; index += 1) walk(editor.childNodes[index])
          if (segments.length > 0) {
            var first = segments[0]
            if (first.type === 'text') first.text = first.text.replace(/^\s+/, '')
            var last = segments[segments.length - 1]
            if (last.type === 'text') last.text = last.text.replace(/\s+$/, '')
          }
          return segments.filter(function (segment) {
            return segment.type !== 'text' || segment.text !== ''
          })
        }

        function draftOf() {
          var segments = collectSegments()
          var tokens = screenshots.map(function (shot) { return shot.token })
          if (segments.length === 0 && tokens.length === 0) return null
          return { segments: segments, screenshotTokens: tokens }
        }

        function renderShots() {
          if (!shotsStrip) return
          shotsStrip.textContent = ''
          shotsStrip.hidden = screenshots.length === 0
          screenshots.forEach(function (shot, index) {
            var box = element('span', 'shot')
            var image = element('img')
            image.src = shot.thumbUrl || ''
            image.alt = ''
            var remove = element('button', 'shot-x')
            remove.type = 'button'
            remove.textContent = '×'
            remove.title = copy.shotRemove
            remove.setAttribute('aria-label', copy.shotRemove)
            remove.addEventListener('pointerdown', function (event) { event.stopPropagation() })
            remove.addEventListener('click', function (event) {
              event.preventDefault()
              event.stopPropagation()
              screenshots.splice(index, 1)
              renderShots()
              refreshSend()
            })
            box.append(image, remove)
            shotsStrip.appendChild(box)
          })
          refreshSend()
        }

        function insertPlainText(text) {
          if (text === '') return
          try { editor.focus({ preventScroll: true }) } catch (error) { /* best effort */ }
          var range = liveRange() || savedRangeInEditor()
          if (!range) {
            editor.appendChild(document.createTextNode(text))
            placeCaretAtEnd()
            saveSelection()
            refreshSend()
            return
          }
          range.deleteContents()
          var fragment = document.createDocumentFragment()
          var lines = text.split('\n')
          for (var index = 0; index < lines.length; index += 1) {
            if (index > 0) fragment.appendChild(document.createElement('br'))
            if (lines[index] !== '') fragment.appendChild(document.createTextNode(lines[index]))
          }
          range.insertNode(fragment)
          var selection = window.getSelection && window.getSelection()
          if (selection) {
            selection.removeAllRanges()
            selection.addRange(range)
            selection.collapseToEnd()
          }
          saveSelection()
          clearError()
          refreshSend()
        }

        function submit() {
          var draft = draftOf()
          if (draft === null) { showError(copy.empty); return }
          finish({ action: 'send', draft: draft })
        }

        function captureRect(rect) {
          if (screenshots.length >= 8) { showError(copy.tooManyShots); return }
          var draft = draftOf()
          // Swallow the page click first, then hide the whole overlay and let
          // the guest paint the clean page before the host captures the rect.
          swallowNextClick()
          cancelDrag()
          hidePaint()
          if (host) host.style.display = 'none'
          var settle = function () {
            finish({ action: 'capture', rect: rect, draft: draft || { segments: [], screenshotTokens: [] } })
            // A click may arrive after the finish cleanup; keep the swallow alive.
            swallowNextClick()
          }
          try {
            window.requestAnimationFrame(function () {
              window.requestAnimationFrame(settle)
            })
          } catch (error) { settle() }
        }

        function exit() {
          finish({ action: 'exit', draft: draftOf() || undefined })
        }

        function cancel() { exit() }

        function removeListeners() {
          window.removeEventListener('pointermove', onMove, true)
          window.removeEventListener('pointerdown', onDown, true)
          window.removeEventListener('pointerup', onUp, true)
          window.removeEventListener('pointercancel', onPointerCancel, true)
          window.removeEventListener('click', onSwallowClick, true)
          window.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onScroll, true)
          document.removeEventListener('selectionchange', onSelectionChange)
          clearTimeout(swallowTimer)
        }

        function cleanup() {
          removeListeners()
          if (panel && panel.parentNode) panel.parentNode.removeChild(panel)
          if (host.parentNode) host.parentNode.removeChild(host)
          if (window[GLOBAL_KEY] === api) delete window[GLOBAL_KEY]
          var quotePill = window.__dshBrowserQuote
          if (quotePill && typeof quotePill.resume === 'function') {
            try { quotePill.resume() } catch (error) { /* best effort */ }
          }
        }

        function finish(result) {
          if (settled) return
          settled = true
          cleanup()
          resolve(result)
        }

        function onSwallowClick(event) {
          event.preventDefault()
          event.stopImmediatePropagation()
          window.removeEventListener('click', onSwallowClick, true)
          clearTimeout(swallowTimer)
        }

        function swallowNextClick() {
          window.addEventListener('click', onSwallowClick, true)
          clearTimeout(swallowTimer)
          swallowTimer = setTimeout(function () {
            window.removeEventListener('click', onSwallowClick, true)
          }, 600)
        }

        function hideMarquee() {
          if (marquee) marquee.style.display = 'none'
        }

        function showMarquee(rect) {
          if (!marquee) return
          marquee.style.display = 'block'
          marquee.style.left = Math.round(rect.x) + 'px'
          marquee.style.top = Math.round(rect.y) + 'px'
          marquee.style.width = Math.max(1, Math.round(rect.width)) + 'px'
          marquee.style.height = Math.max(1, Math.round(rect.height)) + 'px'
        }

        function rectOf(startX, startY, endX, endY) {
          var left = Math.max(0, Math.min(startX, endX))
          var top = Math.max(0, Math.min(startY, endY))
          var right = Math.min(window.innerWidth, Math.max(startX, endX))
          var bottom = Math.min(window.innerHeight, Math.max(startY, endY))
          return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
        }

        function cancelDrag() {
          drag = null
          hideMarquee()
        }

        function onMove(event) {
          pointer.x = event.clientX
          pointer.y = event.clientY
          pointer.known = true
          if (drag) {
            if (typeof event.buttons === 'number' && event.buttons === 0) {
              cancelDrag()
              return
            }
            var dx = event.clientX - drag.x
            var dy = event.clientY - drag.y
            if (!drag.active && Math.sqrt(dx * dx + dy * dy) > 6) {
              drag.active = true
              hidePaint()
            }
            if (drag.active) {
              event.preventDefault()
              showMarquee(rectOf(drag.x, drag.y, event.clientX, event.clientY))
            }
            return
          }
          var target = targetOf(event)
          if (!target) { hovered = null; hidePaint(); return }
          hovered = target
          paint(target)
        }

        function onDown(event) {
          if (typeof event.button === 'number' && event.button !== 0) return
          var target = targetOf(event)
          if (!target) return
          event.preventDefault()
          event.stopImmediatePropagation()
          swallowNextClick()
          drag = { x: event.clientX, y: event.clientY, active: false }
        }

        function onUp(event) {
          if (!drag) return
          var state = drag
          drag = null
          if (state.active) {
            hideMarquee()
            event.preventDefault()
            event.stopImmediatePropagation()
            var rect = rectOf(state.x, state.y, event.clientX, event.clientY)
            if (rect.width >= 8 && rect.height >= 8) captureRect(rect)
            return
          }
          event.preventDefault()
          event.stopImmediatePropagation()
          swallowNextClick()
          var target = document.elementFromPoint(event.clientX, event.clientY)
          if (!target || target === host || target === highlight || target === highlightTag || target === hint) return
          if (host.contains(target)) return
          var info
          try { info = describe(target) } catch (error) { return }
          hidePaint()
          insertChip(info)
        }

        function onPointerCancel() {
          cancelDrag()
        }

        function onKeyDown(event) {
          if (event.key !== 'Escape') return
          if (event.isComposing || event.keyCode === 229) return
          event.preventDefault()
          event.stopImmediatePropagation()
          exit()
        }

        function onScroll(event) {
          if (event && event.target && host.contains(event.target)) return
          if (drag) { cancelDrag(); return }
          if (!pointer.known) return
          var under = document.elementFromPoint(pointer.x, pointer.y)
          if (under && under !== host && under !== highlight && under !== highlightTag && under !== hint && !host.contains(under)) {
            hovered = under
            paint(under)
          } else {
            hovered = null
            hidePaint()
          }
        }

        function onSelectionChange() {
          saveSelection()
        }

        function buildPanel() {
          panel = element('div', 'panel')
          panel.setAttribute('role', 'dialog')
          panel.setAttribute('aria-label', copy.panelLabel)
          var head = element('div', 'panel-head')
          var title = element('span', 'panel-title')
          title.textContent = copy.panelLabel
          var close = element('button', 'x')
          close.type = 'button'
          close.title = copy.close
          close.setAttribute('aria-label', copy.close)
          close.textContent = '×'
          close.addEventListener('click', function (event) { event.stopPropagation(); exit() })
          head.append(title, close)

          editor = element('div', 'editor')
          editor.contentEditable = 'true'
          editor.spellcheck = false
          editor.setAttribute('data-placeholder', copy.placeholder)
          editor.setAttribute('aria-label', copy.placeholder)
          editor.addEventListener('keydown', function (event) {
            event.stopPropagation()
            if (event.isComposing || event.keyCode === 229) return
            if (event.key === 'Escape') { event.preventDefault(); exit(); return }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }, true)
          editor.addEventListener('input', function () {
            saveSelection()
            clearError()
            refreshSend()
          })
          editor.addEventListener('keyup', saveSelection)
          editor.addEventListener('mouseup', saveSelection)
          editor.addEventListener('paste', function (event) {
            event.preventDefault()
            var text = event.clipboardData ? event.clipboardData.getData('text/plain') : ''
            insertPlainText(text)
          })

          shotsStrip = element('div', 'shots')
          shotsStrip.hidden = true

          var foot = element('div', 'foot')
          var keys = element('span', 'keys')
          keys.textContent = copy.keyHint
          sendButton = element('button', 'send')
          sendButton.type = 'button'
          sendButton.textContent = copy.send
          sendButton.disabled = true
          sendButton.addEventListener('click', function (event) { event.stopPropagation(); submit() })
          foot.append(keys, sendButton)

          panel.append(head, editor, shotsStrip, foot)
          shadow.appendChild(panel)
        }

        function restore() {
          if (prefill && prefill.draft && Array.isArray(prefill.draft.segments)) {
            prefill.draft.segments.forEach(function (segment) {
              if (segment && segment.type === 'text' && typeof segment.text === 'string') {
                var lines = segment.text.split('\n')
                for (var index = 0; index < lines.length; index += 1) {
                  if (index > 0) editor.appendChild(document.createElement('br'))
                  if (lines[index] !== '') editor.appendChild(document.createTextNode(lines[index]))
                }
              } else if (segment && segment.type === 'element' && segment.info && typeof segment.info === 'object') {
                var nextIndex = elements.length
                elements.push(segment.info)
                editor.appendChild(makeChip(segment.info, nextIndex))
              }
            })
          }
          if (prefill && Array.isArray(prefill.screenshots)) {
            screenshots = prefill.screenshots.filter(function (shot) {
              return shot && typeof shot.token === 'string'
            }).map(function (shot) {
              return { token: shot.token, thumbUrl: typeof shot.thumbUrl === 'string' ? shot.thumbUrl : '', name: typeof shot.name === 'string' ? shot.name : '' }
            })
          }
          renderShots()
          if (prefillError) showError(prefillError)
          refreshSend()
        }

        document.documentElement.appendChild(host)
        buildPanel()
        restore()
        try {
          editor.focus({ preventScroll: true })
          placeCaretAtEnd()
          saveSelection()
        } catch (error) { /* focus is best-effort */ }
        refreshSend()

        window.addEventListener('pointermove', onMove, true)
        window.addEventListener('pointerdown', onDown, true)
        window.addEventListener('pointerup', onUp, true)
        window.addEventListener('pointercancel', onPointerCancel, true)
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onScroll, true)
        document.addEventListener('selectionchange', onSelectionChange)

        var api = { cancel: cancel, exit: exit, version: 4 }
        window[GLOBAL_KEY] = api
      })
    }

    /**
     * Self-contained in-page web-selection quote pill. Serialized into the
     * visited page, so it must not reference any identifier outside its own
     * body. It stays armed until the page navigates or the host disposes it;
     * a quote resolves one Promise, and the host re-arms a fresh instance.
     * @param options - `{ lang, label, accent }`.
     * @returns `{ action: 'quote', text, title, url }`, `{ action: 'exit' }`,
     * or `{ action: 'dispose' }`.
     */
    function browserPageQuote(options) {
      var GLOBAL_KEY = '__dshBrowserQuote'
      var lang = options && options.lang === 'zh' ? 'zh' : 'en'
      var label = options && typeof options.label === 'string' && options.label !== ''
        ? options.label
        : (lang === 'zh' ? '引用文本' : 'Quote text')
      var accent = options && typeof options.accent === 'string' && options.accent ? options.accent : '#4D6BFE'
      var previous = window[GLOBAL_KEY]
      if (previous && typeof previous.cancel === 'function') {
        try { previous.cancel() } catch (error) { /* the previous pill is replaced below */ }
      }

      return new Promise(function (resolve) {
        var settled = false
        var suspended = false
        var armed = false
        var pill = null
        var host = null

        function finish(result) {
          if (settled) return
          settled = true
          cleanup()
          resolve(result)
        }

        function cleanup() {
          window.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('pointerup', onPointerUp, true)
          window.removeEventListener('keyup', onKeyUp, true)
          window.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onResize)
          document.removeEventListener('selectionchange', onSelectionChange)
          if (host && host.parentNode) host.parentNode.removeChild(host)
          if (window[GLOBAL_KEY] === api) delete window[GLOBAL_KEY]
        }

        function hide() {
          if (pill) pill.style.display = 'none'
        }

        function currentSelection() {
          var selection = window.getSelection && window.getSelection()
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
          var text = String(selection.toString() || '').replace(/\u00a0/g, ' ').trim()
          if (text === '') return null
          var range = selection.getRangeAt(0)
          var rect = range.getBoundingClientRect()
          if ((rect.width === 0 && rect.height === 0) || rect.bottom < 0 || rect.top > window.innerHeight) return null
          return { text: text, rect: rect }
        }

        function place(rect) {
          pill.style.display = 'block'
          var size = pill.getBoundingClientRect()
          var width = size.width > 0 ? size.width : 88
          var height = size.height > 0 ? size.height : 28
          var centred = rect.left + rect.width / 2
          var left = Math.min(Math.max(centred, width / 2 + 8), window.innerWidth - width / 2 - 8)
          var above = rect.top - height - 8
          var top = above >= 8
            ? above
            : Math.min(rect.bottom + 8, window.innerHeight - height - 8)
          pill.style.left = Math.round(left) + 'px'
          pill.style.top = Math.round(Math.max(8, top)) + 'px'
        }

        function show() {
          if (settled || suspended) { hide(); return }
          // The design-mode picker owns the page while it is active.
          if (window.__dshBrowserElementPicker) { hide(); return }
          var current = currentSelection()
          if (!current) { hide(); return }
          place(current.rect)
        }

        function quote() {
          if (settled) return
          var current = currentSelection()
          if (!current) { hide(); return }
          finish({
            action: 'quote',
            text: current.text,
            title: document.title,
            url: window.location.href,
          })
        }

        function onPointerDown(event) {
          var path = event.composedPath ? event.composedPath() : []
          if (path.indexOf(pill) !== -1) return
          hide()
        }

        function onPointerUp() {
          armed = true
          setTimeout(show, 0)
        }

        function onKeyUp(event) {
          if (event && event.key === 'Escape') { hide(); return }
          armed = true
          setTimeout(show, 0)
        }

        function onKeyDown(event) {
          if (event && event.key === 'Escape') hide()
        }

        function onSelectionChange() {
          if (!armed) { hide(); return }
          if (pill && pill.style.display === 'block') {
            var current = currentSelection()
            if (!current) hide()
            else place(current.rect)
          }
        }

        function onScroll() {
          hide()
        }

        function onResize() {
          hide()
        }

        function buildPill() {
          host = document.createElement('div')
          host.setAttribute('data-dsh-browser-quote', '')
          host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: 100%; height: 100%; z-index: 2147483646; pointer-events: none;'
          var shadow = host.attachShadow({ mode: 'open' })
          var style = document.createElement('style')
          style.textContent = [
            ':host { all: initial; }',
            '* { box-sizing: border-box; }',
            '.pill { position: fixed; transform: translateX(-50%); display: none; pointer-events: auto; padding: 5px 10px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; background: rgba(18,20,26,.94); color: #f5f6f8; box-shadow: 0 6px 24px rgba(0,0,0,.28); font: 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; cursor: pointer; white-space: nowrap; }',
            '.pill:hover, .pill:focus-visible { background: rgba(30,33,42,.98); outline: 1px solid ' + accent + '; }',
          ].join('\n')
          shadow.appendChild(style)
          pill = document.createElement('button')
          pill.type = 'button'
          pill.className = 'pill'
          pill.textContent = label
          pill.setAttribute('aria-label', label)
          pill.addEventListener('pointerdown', function (event) {
            event.preventDefault()
            event.stopPropagation()
          })
          pill.addEventListener('click', function (event) {
            event.preventDefault()
            event.stopPropagation()
            quote()
          })
          shadow.appendChild(pill)
          document.documentElement.appendChild(host)
        }

        var api = {
          version: 1,
          cancel: function () { finish({ action: 'exit' }) },
          hide: function () { suspended = true; hide() },
          resume: function () { suspended = false; hide() },
          dispose: function () { finish({ action: 'dispose' }) },
        }

        buildPill()
        window.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('pointerup', onPointerUp, true)
        window.addEventListener('keyup', onKeyUp, true)
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onResize)
        document.addEventListener('selectionchange', onSelectionChange)
        window[GLOBAL_KEY] = api
      })
    }

    /**
     * Self-contained guest toast for the outcome of one send. Serialized into
     * the visited page like the picker.
     * @param options - `{ text, tone }`.
     */
    function browserElementToast(options) {
      var ID = 'dsh-browser-element-report-toast'
      var previous = document.getElementById(ID)
      if (previous && previous.parentNode) previous.parentNode.removeChild(previous)
      var text = options && typeof options.text === 'string' ? options.text : ''
      if (text === '') return
      var host = document.createElement('div')
      host.id = ID
      host.style.cssText = 'all: initial; position: fixed; left: 0; right: 0; top: 0; display: flex; justify-content: center; pointer-events: none; z-index: 2147483647;'
      var shadow = host.attachShadow({ mode: 'open' })
      var style = document.createElement('style')
      style.textContent = [
        '.toast { margin-top: 52px; max-width: min(520px, 80vw); padding: 7px 12px; border-radius: 999px; color: #fff; background: rgba(18,20,26,.94); font: 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.28); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.toast.error { background: rgba(120,26,26,.96); }',
      ].join('\n')
      var adopted = false
      try {
        if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
          var sheet = new CSSStyleSheet()
          sheet.replaceSync(style.textContent)
          shadow.adoptedStyleSheets = [sheet]
          adopted = true
        }
      } catch (error) { adopted = false }
      var toast = document.createElement('div')
      toast.className = options && options.tone === 'error' ? 'toast error' : 'toast'
      toast.textContent = text
      toast.setAttribute('role', 'status')
      if (!adopted) shadow.appendChild(style)
      shadow.appendChild(toast)
      document.documentElement.appendChild(host)
      setTimeout(function () { if (host.parentNode) host.parentNode.removeChild(host) }, 2400)
    }

    // ---------------------------------------------------------------------
    // Text-selection quote source
    // ---------------------------------------------------------------------

    /**
     * Decode one address segment, keeping a malformed one verbatim.
     * @param segment - encoded id or path segment.
     * @returns the decoded segment.
     */
    function decodeSegment(segment) {
      try { return decodeURIComponent(segment) } catch { return segment }
    }

    /**
     * Split a `dsh-resource://file/…` address into its Session and path.
     * @param address - resource address carried by the preview.
     * @returns the Session scope and path, the absolute-path scope, or undefined for another resource.
     */
    function parseFileAddress(address) {
      if (typeof address !== 'string' || !address.startsWith(FILE_ADDRESS)) return undefined
      const parts = address.slice(FILE_ADDRESS.length).split('/')
      if (parts[0] === 'session' && parts.length >= 2) {
        return { sessionId: decodeSegment(parts[1]), path: parts.slice(2).map(decodeSegment).join('/') }
      }
      if (parts[0] === 'absolute') {
        return { path: `/${parts.slice(1).map(decodeSegment).join('/')}` }
      }
      return undefined
    }

    /**
     * The 1-based source line a selected node sits on, when its renderer exposes lines.
     * @param node - range boundary inside a preview.
     * @returns the source line, or undefined for a renderer without line anchors.
     */
    function sourceLine(node) {
      const element = node === null ? null
        : node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
      if (element === null || element === undefined) return undefined
      const plain = element.closest('[data-textpreview-line]')
      if (plain !== null) {
        const number = Number(plain.dataset.textpreviewLine)
        return Number.isFinite(number) ? number : undefined
      }
      // The code renderer numbers lines with a CSS counter, so the DOM carries the
      // lines themselves; the index inside its `pre` is the source line.
      const code = element.closest('[data-code-preview]')
      if (code === null) return undefined
      const line = element.closest('.line')
      if (line === null) return undefined
      const index = [...code.querySelectorAll('pre .line')].indexOf(line)
      return index < 0 ? undefined : index + 1
    }

    /**
     * Name the quoted region so the excerpt keeps its source.
     * @param path - file path from the resource address.
     * @param range - live selection range.
     * @returns `path:L12-L20`, a shorter variant, or undefined when the path is unknown.
     */
    function locationLabel(path, range) {
      if (path === undefined || path === '') return undefined
      const start = sourceLine(range.startContainer)
      if (start === undefined) return path
      const end = sourceLine(range.endContainer)
      if (end === undefined || end === start) return `${path}:L${start}`
      return end > start ? `${path}:L${start}-L${end}` : `${path}:L${end}-L${start}`
    }

    /** Elements whose edges become newlines in the quoted text. */
    const BLOCKS = new Set([
      'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION',
      'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'LI', 'MAIN',
      'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL',
    ])

    /**
     * Default binding per runtime and platform; any of them is user-remappable.
     *
     * `web:linux` is deliberately absent: the registry admits only a fixed handful of
     * combinations on Linux Web (`Mod+/`, `Mod+Shift+,`, `Mod+Shift+.`, `Ctrl+``) and
     * throws `Unsupported Web shortcut` for every other default, so Linux Web starts
     * unbound and the binding is recorded in the shortcut sheet instead.
     */
    const defaults = {
      'desktop:macos': { code: 'KeyE', modifiers: ['primary', 'shift'] },
      'desktop:windows': { code: 'KeyE', modifiers: ['primary', 'shift'] },
      'desktop:linux': { code: 'KeyE', modifiers: ['primary', 'shift'] },
      'web:macos': { code: 'KeyE', modifiers: ['primary', 'alt'] },
      'web:windows': { code: 'KeyE', modifiers: ['primary', 'alt'] },
    }

    /**
     * Whether a node is one table cell, which is separated from its siblings by a tab.
     * @param node - any child node.
     * @returns true for `td` and `th`.
     */
    function isCell(node) {
      return node.nodeType === Node.ELEMENT_NODE && (node.tagName === 'TD' || node.tagName === 'TH')
    }

    /**
     * Collect the visible text of one cloned range in blockquote shape.
     * @param node - fragment or element from `range.cloneContents()`.
     * @param out - accumulated text pieces.
     * @returns nothing; `out` receives the projected text.
     */
    function project(node, out) {
      if (node.nodeType === Node.TEXT_NODE) { out.push(node.nodeValue ?? ''); return }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        // A bare fragment (`Range.cloneContents()`) is the usual entry point.
        for (const child of node.childNodes ?? []) project(child, out)
        return
      }
      if (node.matches(SKIPPED)) return
      if (node.tagName === 'BR') { out.push('\n'); return }
      const children = [...node.childNodes]
      const block = BLOCKS.has(node.tagName)
      if (block) out.push('\n')
      children.forEach((child, index) => {
        project(child, out)
        if (isCell(child) && children.slice(index + 1).some(isCell)) out.push('\t')
      })
      if (block) out.push('\n')
    }

    /**
     * Project a selection range into the text a quote should carry.
     * @param range - live selection range.
     * @returns non-empty projected text, or ''.
     */
    function quoteText(range) {
      const out = []
      project(range.cloneContents(), out)
      return out.join('')
        .replace(/[ \t]+\n/gu, '\n')
        .replace(/\n{3,}/gu, '\n\n')
        .trim()
    }

    /**
     * Read the selection, the Session it belongs to, its quotable source, and the live range.
     * @returns the surface kind, quote text, target Session, and range; null when nothing is quotable.
     */
    function readSelection() {
      const selection = document.getSelection()
      if (selection === null || selection.rangeCount !== 1 || selection.isCollapsed) return null
      const anchor = selection.anchorNode
      const element = anchor === null ? null
        : anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement
      if (element === null) return null
      if (element.closest('input, textarea, select, [contenteditable="true"]') !== null) return null
      const range = selection.getRangeAt(0)
      const text = quoteText(range)
      if (text === '') return null

      // Settled conversation text: the same source the floating quote action accepts.
      const message = element.closest('[data-text-interaction-source]')
      if (message !== null) {
        if (!message.contains(range.startContainer) || !message.contains(range.endContainer)) return null
        const sessionId = message.closest('[data-conversation-session]')?.dataset.conversationSession
        return sessionId === undefined || sessionId === '' ? null : { kind: 'conversation', text, sessionId, range }
      }

      // A file preview docked in the right Sidebar: the excerpt needs its source.
      const preview = element.closest('[data-textpreview-content]')
      if (preview === null) return null
      if (!preview.contains(range.startContainer) || !preview.contains(range.endContainer)) return null
      const file = parseFileAddress(preview.closest('[data-textpreview-url]')?.dataset.textpreviewUrl)
      const sessionId = file?.sessionId
        ?? preview.closest('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      if (sessionId === undefined || sessionId === '') return null
      const location = locationLabel(file?.path, range)
      return { kind: 'preview', text: location === undefined ? text : `${location}\n${text}`, sessionId, range }
    }

    /** The xterm root that owns one node, or null when the node is elsewhere. */
    function terminalRootOf(node) {
      const element = node === null || node === undefined ? null
        : node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
      return element === null || element === undefined ? null : element.closest('.xterm')
    }

    /**
     * Read one xterm selection through the terminal's own copy handler.
     *
     * xterm keeps its selection in its own model and paints it in a separate layer;
     * `document.getSelection()` stays empty. Its copy listener on the root writes
     * the selected text into the `clipboardData` of a `copy` event, so dispatching
     * one with a private data object reads it without touching the clipboard,
     * focus, or the terminal's DOM selection.
     * @param root - the `.xterm` element.
     * @returns normalized selected text, or ''.
     */
    function terminalSelectionText(root) {
      try {
        const chunks = []
        const clipboardData = {
          setData(type, value) { if (type === 'text/plain') chunks.push(String(value ?? '')) },
          getData() { return chunks.length === 0 ? '' : chunks[chunks.length - 1] },
        }
        const event = new Event('copy', { cancelable: true })
        Object.defineProperty(event, 'clipboardData', { value: clipboardData })
        root.dispatchEvent(event)
        return normalizePageSelection(chunks.length === 0 ? '' : chunks[chunks.length - 1])
      } catch {
        return ''
      }
    }

    /**
     * The union rectangle of one xterm selection's painted segments.
     * @param root - the `.xterm` element.
     * @returns the visible selection rectangle, or null when nothing is painted.
     */
    function terminalSelectionRect(root) {
      let top = Infinity
      let left = Infinity
      let right = -Infinity
      let bottom = -Infinity
      for (const layer of root.querySelectorAll('.xterm-selection')) {
        for (const node of layer.childNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue
          const rect = node.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) continue
          top = Math.min(top, rect.top)
          left = Math.min(left, rect.left)
          right = Math.max(right, rect.right)
          bottom = Math.max(bottom, rect.bottom)
        }
      }
      if (!Number.isFinite(top)) return null
      return { top, left, right, bottom, width: right - left, height: bottom - top }
    }

    /**
     * Read one terminal's selection, keeping its Session and the area where it is painted.
     * @param root - the `.xterm` element, or null outside a terminal.
     * @returns quote text, owning Session, selection rectangle, and root; null without a selection.
     */
    function readTerminalSelection(root) {
      if (root === null || root === undefined) return null
      const text = terminalSelectionText(root)
      if (text === '') return null
      const sessionId = root.closest('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      if (sessionId === undefined || sessionId === '') return null
      return { kind: 'terminal', text, sessionId, root, rect: terminalSelectionRect(root) }
    }

    /** A visible terminal selection anywhere on the page, for shortcuts outside the terminal. */
    function visibleTerminalSelection() {
      for (const root of document.querySelectorAll('.xterm')) {
        const found = readTerminalSelection(root)
        if (found !== null && found.rect !== null) return found
      }
      return null
    }

    /**
     * Read the quotable selection for one input target: the terminal owns its own
     * selection when focus is inside it; elsewhere a document selection wins and a
     * visible terminal selection is the fallback for a selection made before refocusing.
     * @param target - the shortcut context's focused element, when present.
     * @returns the quote source, or null.
     */
    function readQuoteFor(target) {
      const root = terminalRootOf(target)
      if (root !== null) return readTerminalSelection(root)
      return readSelection() ?? visibleTerminalSelection()
    }

    /** The xterm Terminal instance behind one `.xterm` root, when its React ref is reachable. */
    function terminalInstance(root) {
      const host = root?.parentElement
      if (host === null || host === undefined) return null
      const key = Object.getOwnPropertyNames(host).find(name => name.startsWith('__reactFiber$'))
      if (key === undefined) return null
      let fiber
      try { fiber = host[key] } catch { return null }
      for (let depth = 0; fiber !== null && fiber !== undefined && depth < 20; depth += 1) {
        let hook = fiber.memoizedState
        for (let count = 0; hook !== null && hook !== undefined && count < 200; count += 1) {
          let current
          try { current = hook.memoizedState?.current } catch { current = undefined }
          if (current !== null && current !== undefined
            && typeof current.clearSelection === 'function'
            && typeof current.getSelection === 'function') return current
          hook = hook.next
        }
        fiber = fiber.return
      }
      return null
    }

    /**
     * Clear one xterm selection through the emulator instance held by the mounted
     * terminal screen. The terminal package does not export that instance, so this
     * walks the React fiber that owns the xterm root and looks for its ref. It is a
     * best-effort cleanup: if that private shape changes, quoting still succeeds.
     * @param root - the `.xterm` element.
     */
    function clearTerminalSelection(root) {
      const instance = terminalInstance(root)
      if (instance === null) return
      try { instance.clearSelection() } catch { /* the quote already succeeded */ }
    }

    /**
     * Insert the quote through the same per-session input facade the button uses.
     * @param ctx - Client root context carrying the Session service.
     * @param found - text and owning Session from `readQuoteFor()`.
     * @param t - localized copy.
     * @returns nothing.
     */
    function insertQuote(ctx, found, t) {
      try {
        const scope = ctx.sessions.scope(found.sessionId)
        const conversation = scope === undefined || scope === null ? undefined : scope.get('conversation')
        if (conversation === undefined || conversation === null) return
        const input = conversation.input.for(scope)
        if (!input.insertQuote(found.text)) { input.notify('error', t('quote.failed')); return }
        if (found.kind === 'terminal') clearTerminalSelection(found.root)
        else document.getSelection()?.removeAllRanges()
        input.focus()
      } catch (error) {
        // A shortcut must never disturb the keyboard dispatcher; the draft is simply left alone.
        console.warn('[reference] quote failed', error)
      }
    }

    /** Geometry of the floating quote pill, in CSS pixels. */
    const PILL = { height: 30, halfWidth: 68, gap: 8 }
    /** Viewport placement above (or below) a selection rectangle, or null when it is offscreen. */
    function pillSpot(rect, view) {
      if (rect === null || (rect.width === 0 && rect.height === 0)
        || rect.bottom < 0 || rect.top > view.innerHeight) return null
      const above = rect.top - PILL.gap - PILL.height
      const top = above >= PILL.gap
        ? above
        : Math.min(rect.bottom + PILL.gap, view.innerHeight - PILL.height - PILL.gap)
      const centred = rect.left + rect.width / 2
      const left = Math.min(Math.max(centred, PILL.halfWidth), view.innerWidth - PILL.halfWidth)
      return { left, top }
    }
    /** Styling shared with the Chat selection action so both pills look like one control. */
    const PILL_CSS = '.dsh-sq-pill{position:fixed;transform:translateX(-50%);pointer-events:auto;'
      + 'padding:5px 10px;border:none;border-radius:999px;corner-shape:round;'
      + 'background:var(--dsw-alias-button-floating-fill);'
      + '--dsw-elevation-stroke-color:var(--dsw-alias-border-l3);'
      + 'box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);'
      + 'font:var(--dsw-font-xs-13);cursor:pointer;white-space:nowrap;'
      // Portalled beside #root, so it must outrank the fullscreen right panel (40) itself.
      + 'z-index:60}'
      + '.dsh-sq-pill:hover,.dsh-sq-pill:focus-visible{background:var(--dsw-alias-button-floating-hover)}'

    /**
     * The quote action floating over a selection inside a right-Sidebar file preview
     * or an xterm terminal screen.
     *
     * Chat owns the equivalent surface for transcript text, so this entry claims preview
     * and terminal selections only and the surfaces never compete. The frame-wide layer
     * sits outside every column and scroll container, so the pill places itself from
     * viewport coordinates and disappears as soon as the content moves underneath it.
     * @param props - Client context and bound copy.
     * @returns the stylesheet plus the pill while a preview or terminal selection is quotable.
     */
    function QuotePill({ ctx, t }) {
      const [found, setFound] = useState(null)
      const [spot, setSpot] = useState(null)
      const button = useRef(null)
      const shownKind = useRef(null)
      const lastTerminal = useRef(null)

      useEffect(() => {
        const view = window
        const hide = () => { shownKind.current = null; setFound(null); setSpot(null) }
        const show = (current, where) => { shownKind.current = current.kind; setFound(current); setSpot(where) }
        const evaluate = (event) => {
          if (event?.type === 'keyup' && event.key === 'Escape') { hide(); return }
          // A terminal paints its own selection; a document selection elsewhere has no
          // xterm root, so the two surfaces never compete for the same pill.
          const root = terminalRootOf(event?.target)
            ?? terminalRootOf(document.activeElement)
            ?? lastTerminal.current
          const current = root !== null ? readTerminalSelection(root) : readSelection()
          // Transcript selections already have Chat's own action; only previews and
          // terminals get this pill.
          if (current === null || (current.kind !== 'preview' && current.kind !== 'terminal')) { hide(); return }
          const rect = current.kind === 'terminal' ? current.rect : current.range.getBoundingClientRect()
          const where = pillSpot(rect, view)
          if (where === null) { hide(); return }
          show(current, where)
        }
        const onSelectionChange = () => {
          const selection = document.getSelection()
          if (selection === null || selection.isCollapsed) {
            // Terminal selections never reach the DOM selection, so they survive this event.
            if (shownKind.current !== 'terminal') hide()
            return
          }
          hide()
        }
        const onPointerDown = (event) => {
          // Pressing the pill must keep the selection it is about to quote.
          if (button.current !== null && event.target instanceof Node && button.current.contains(event.target)) return
          lastTerminal.current = terminalRootOf(event.target)
          hide()
        }
        const onKeyDown = (event) => { if (event.key === 'Escape') hide() }
        const onWheel = (event) => {
          // xterm scrolls its own buffer instead of a scrollable child.
          if (terminalRootOf(event.target) !== null) hide()
        }

        document.addEventListener('selectionchange', onSelectionChange)
        document.addEventListener('pointerup', evaluate)
        document.addEventListener('keyup', evaluate)
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('wheel', onWheel, true)
        view.addEventListener('scroll', hide, true)
        view.addEventListener('resize', hide)
        return () => {
          document.removeEventListener('selectionchange', onSelectionChange)
          document.removeEventListener('pointerup', evaluate)
          document.removeEventListener('keyup', evaluate)
          document.removeEventListener('keydown', onKeyDown)
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('wheel', onWheel, true)
          view.removeEventListener('scroll', hide, true)
          view.removeEventListener('resize', hide)
        }
      }, [])

      // A portal beside #root: the frame-wide layer stacks at 20, below the fullscreen
      // right panel at 40, which is exactly the state a reader maximizes for a document.
      // The stylesheet stays mounted while the entry is, so showing the pill never paints
      // an unstyled frame.
      return createPortal(h(React.Fragment, null,
        h('style', { key: 'style' }, PILL_CSS),
        found === null || spot === null ? null : h('button', {
          key: 'pill',
          ref: button,
          type: 'button',
          className: 'dsh-sq-pill',
          'aria-label': t('quote.add'),
          style: { left: `${spot.left}px`, top: `${spot.top}px` },
          onPointerDown: (event) => { event.preventDefault() },
          onClick: () => {
            insertQuote(ctx, found, t)
            shownKind.current = null
            setFound(null)
            setSpot(null)
          },
        }, t('quote.add'))), document.body)
    }

    return {
      /** Headless-test seams for the pure format and send paths. */
      __test: {
        buildDraftText, sendDraftPrompt, browserElementPicker, browserPageQuote,
        normalizePageSelection, pageSelectionQuoteSummary,
      },
      // Only the services both sources need. The element transcript rules and
      // the quote command are mounted through `ctx.inject`, so a profile that
      // lacks one of them keeps the other half alive.
      inject: ['locale', 'slots', 'sessions'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        const notify = (text, success) => {
          const menus = ctx.get('contextMenus')
          if (menus !== undefined && typeof menus.notify === 'function') menus.notify(text, success)
          else console.warn('[reference]', text)
        }
        const runs = createPickerRuns(ctx, t, notify)

        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'reference: copy')
        // Message rendering: one rule finds the element block, one hides the
        // user-input wrapper, and the chip renders the element as a reference.
        ctx.effect(() => ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
          name: 'conversation.user.text.node',
          key: 'browserElement',
          locale: NS,
        }, props => h(ElementReferenceChip, {
          ...props, t: typeof props.t === 'function' ? props.t : fallbackT,
        }))), 'reference: element chip')
        // The chip and dialog styles need a root host; the design-mode tab
        // marker rides the same signal, so this entry renders only CSS.
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: STYLES_ID,
          order: 26,
        }, props => h(PluginStyles, { ...props, runs }))), 'reference: element styles')
        // The quote pill for right-Sidebar previews is the same control Chat
        // renders for transcript text; the two surfaces never overlap.
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'reference.quote.pill', order: 30,
          label: () => t('quote.add'),
          // No `locale` seat: the component takes the bound copy as a prop, and the
          // documented options for this slot stay unchanged.
        }, () => h(QuotePill, { ctx, t }))), 'reference: quote pill')

        ctx.inject(['uiConversation'], (scope) => {
          scope.effect(() => scope.uiConversation.userText.register(domInfoRule), 'reference: dom_info rule')
          scope.effect(() => scope.uiConversation.userText.register(userInputRule), 'reference: user_input rule')
        })

        ctx.inject(['shortcuts'], (scope) => {
          scope.effect(() => scope.shortcuts.register({
            id: QUOTE_COMMAND_ID,
            label: () => t('quote.add'),
            aliases: ['quote', 'cite', '引用', '引用文本'],
            defaults,
            // Terminal focus owns a terminal selection; the composer stays allowed so a
            // selection made before refocusing still works.
            regions: ['page', 'editable', 'terminal'],
            modals: [],
            resolve(context) {
              const found = readQuoteFor(context?.target)
              if (found === null) return { status: 'blocked', reason: t('quote.none') }
              return { status: 'handled', run: () => { insertQuote(ctx, found, t) } }
            },
          }), 'reference: quote command')
        })

        ctx.effect(() => () => runs.dispose(), 'reference: runs')

        const carrier = globalThis.dshDesktop
        const desktopBrowser = carrier !== undefined && carrier !== null
          && carrier.protocolVersion === 1 && carrier.browser !== undefined
        if (!desktopBrowser) return

        const sidebarOf = () => ctx.get('sidebarRight')

        /** Toggle design mode for one browser tab; entering reveals the tab first. */
        const toggleDesignMode = async (tabId) => {
          if (runs.modeOf(tabId) === 'design') {
            runs.exitMode(tabId)
            return
          }
          const sidebar = sidebarOf()
          if (sidebar === undefined) throw new Error(t('error.session'))
          if (!sidebar.isExpanded()) sidebar.toggleExpanded()
          sidebar.focus(tabId)
          const frame = await waitForTabFrame(tabId, 2000)
          if (frame === null) throw new Error(t('error.tabClosed'))
          runs.enterMode(tabId, frame)
        }

        /** The tab to pick in: the captured one, then a tab already designing, else any browser tab. */
        const pickBrowserTab = (target) => {
          const sidebar = sidebarOf()
          if (sidebar === undefined) return undefined
          const tabs = sidebar.openTabs.getSnapshot()
            .filter(tab => tab.sessionId === target.sessionId && tab.kind === BROWSER_KIND)
          if (tabs.length === 0) return undefined
          const captured = tabs.find(tab => tab.tabId === target.tabId)
          if (captured !== undefined) return captured
          const designing = tabs.find(tab => runs.modeOf(tab.tabId) === 'design')
          return designing ?? tabs[0]
        }

        /** Reveal a tab, wait for its frame, and wait for the guest document when it is still loading. */
        const revealTabFrame = async (tabId) => {
          const sidebar = sidebarOf()
          if (sidebar !== undefined) {
            try {
              if (!sidebar.isExpanded()) sidebar.toggleExpanded()
              sidebar.focus(tabId)
            } catch { /* focus/expand is best-effort; the frame lookup below still reports failure */ }
          }
          const frame = await waitForTabFrame(tabId, 2000)
          if (frame === null) throw new Error(t('error.tabClosed'))
          if (typeof frame.isLoading === 'function' && frame.isLoading()) {
            await waitForDomReady(frame, t('error.notReady'))
          }
          return frame
        }

        /** The per-Session conversation face and input facade for one tab action. */
        const sessionInput = (sessionId) => {
          try {
            const scope = ctx.sessions.scope(sessionId)
            if (scope === undefined || scope === null) throw new Error('missing scope')
            const conversation = scope.get('conversation')
            if (conversation === undefined || conversation === null) throw new Error('missing conversation')
            return { scope, conversation, input: conversation.input.for(scope) }
          } catch { throw new Error(t('error.session')) }
        }

        /**
         * The two guest hosts the plugin injects (design-mode picker and toast)
         * must not appear in a screenshot. The hide script reports the previous
         * display values after the guest has painted the hidden state.
         */
        const CAPTURE_HOSTS = "[document.querySelector('[data-dsh-browser-picker]'), document.getElementById('dsh-browser-element-report-toast'), document.querySelector('[data-dsh-browser-quote]')]"

        const hideCaptureOverlays = (frame) => frame.executeJavaScript(`(() => {
          const hosts = ${CAPTURE_HOSTS}
          const previous = hosts.map(host => host === null ? null : host.style.display)
          for (const host of hosts) if (host !== null) host.style.display = 'none'
          return new Promise(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(previous)))
          })
        })()`)

        const restoreCaptureOverlays = (frame, previous) => frame.executeJavaScript(`(() => {
          const hosts = ${CAPTURE_HOSTS}
          const previous = ${JSON.stringify(Array.isArray(previous) ? previous : [])}
          hosts.forEach((host, index) => { if (host !== null) host.style.display = previous[index] ?? '' })
        })()`)

        /** Capture the visible page as a PNG and add it to the Session's draft attachments. */
        const screenshotTab = async (tabId, sessionId) => {
          const frame = await revealTabFrame(tabId)
          if (typeof frame.capturePage !== 'function') throw new Error(t('error.screenshotUnsupported'))
          const { conversation, input } = sessionInput(sessionId)
          if (typeof conversation.createDrafts !== 'function') throw new Error(t('error.attachmentUnsupported'))
          let previous
          try {
            previous = await withTimeout(hideCaptureOverlays(frame), TAB_ACTION_TIMEOUT, t('error.timeout'))
          } catch { previous = undefined }
          let image
          try {
            image = await withTimeout(frame.capturePage(), TAB_ACTION_TIMEOUT, t('error.timeout'))
          } catch (error) {
            throw new Error(t('error.screenshot', { message: rawError(error) }))
          } finally {
            if (Array.isArray(previous)) {
              try {
                await withTimeout(restoreCaptureOverlays(frame, previous), TAB_ACTION_TIMEOUT, t('error.timeout'))
              } catch { /* restoring the overlay is best-effort */ }
            }
          }
          if (image === null || typeof image !== 'object'
            || (typeof image.isEmpty === 'function' && image.isEmpty())) {
            throw new Error(t('error.screenshotEmpty'))
          }
          const dataUrl = typeof image.toDataURL === 'function' ? image.toDataURL() : ''
          if (!dataUrl.startsWith('data:image/')) throw new Error(t('error.screenshotUnsupported'))
          let file
          try {
            file = pngFileFromDataUrl(dataUrl, safePageFileName(safeFrameTitle(frame)))
          } catch (error) {
            throw new Error(t('error.screenshot', { message: rawError(error) }))
          }
          const binding = ctx.sessions.binding(sessionId)
          const ordinary = binding?.session.getSnapshot().subagent === null
          let drafts
          try {
            drafts = conversation.createDrafts(sessionId, [file], ordinary)
          } catch (error) {
            throw new Error(t('error.screenshot', { message: rawError(error) }))
          }
          const ids = drafts.map(draft => draft.id)
          if (!input.addAttachments(ids)) {
            conversation.releaseDraftAttachments(drafts)
            throw new Error(t('error.attachmentBusy'))
          }
          input.focus()
          notify(t('toast.screenshotAdded'), true)
        }

        /** Read the visible page text and insert it as a whole-page quote. */
        const quoteTabPage = async (tabId, sessionId) => {
          const frame = await revealTabFrame(tabId)
          if (typeof frame.executeJavaScript !== 'function') throw new Error(t('error.unsupported'))
          const { input } = sessionInput(sessionId)
          let result
          try {
            result = await withTimeout(frame.executeJavaScript(PAGE_TEXT_SCRIPT), TAB_ACTION_TIMEOUT, t('error.timeout'))
          } catch (error) {
            throw new Error(t('error.pageText', { message: rawError(error) }))
          }
          const rawText = result !== null && typeof result === 'object' ? result.text : result
          const text = normalizePageText(rawText)
          if (text === '') throw new Error(t('error.pageEmpty'))
          const fullLength = result !== null && typeof result === 'object' && Number.isFinite(result.length)
            ? result.length
            : text.length
          const truncated = result !== null && typeof result === 'object' && result.truncated === true
          const body = truncated ? `${text}\n\n${t('page.truncated')}` : text
          const summary = pageQuoteSummary(frame, text, fullLength, t)
          // Focus before inserting: `insertQuote` also focuses afterwards, and an
          // unfocused composer would restore its stored (start) selection there,
          // leaving the caret before the quote. Focusing first makes the post-insert
          // focus a no-op so the caret stays after the quote node.
          input.focus()
          if (!input.insertQuote(body, summary)) throw new Error(t('quote.failed'))
          notify(t('toast.pageQuoted'), true)
        }

        /** Insert one guest web selection into the composer as a page quote. */
        const insertPageSelectionQuote = (frame, result) => {
          const text = normalizePageSelection(result !== null && typeof result === 'object' ? result.text : '')
          if (text === '') throw new Error(t('error.pageEmpty'))
          const sessionId = sessionIdOf(frame)
          if (!sessionId) throw new Error(t('error.session'))
          const { input } = sessionInput(sessionId)
          const summary = pageSelectionQuoteSummary(frame, text, t)
          input.focus()
          if (!input.insertQuote(text, summary)) throw new Error(t('quote.failed'))
          notify(t('toast.pageSelectionQuoted'), true)
        }

        /**
         * Keep one web-selection quote pill armed in every mounted in-app
         * Browser page. The guest resolves once per quote; the host inserts the
         * quote, then re-arms a fresh guest instance. Navigation re-arms after
         * dom-ready, and a MutationObserver picks up browser tabs opened later.
         */
        const pageQuoteFrames = new Map()
        let pageQuoteSequence = 0
        let pageQuotesDisposed = false

        const pageQuoteLoop = async (frame, token) => {
          const isActive = () => !pageQuotesDisposed
            && pageQuoteFrames.get(frame) === token
            && frame.isConnected
          while (isActive()) {
            if (typeof frame.isLoading === 'function' && frame.isLoading()) {
              try {
                await waitForDomReady(frame, t('error.notReady'))
              } catch {
                if (!isActive()) return
                continue
              }
              if (!isActive()) return
            }
            let result
            try {
              result = await armPageQuote(frame, {
                lang: languageOf(ctx),
                label: t('quote.add'),
                accent: accentColor(),
              })
            } catch (error) {
              if (!isActive()) return
              if (!frame.isConnected || (error instanceof Error && error.message === 'page gone')) {
                pageQuoteFrames.delete(frame)
                return
              }
              try {
                await waitForDomReady(frame, t('error.notReady'))
              } catch {
                if (!isActive()) return
                pageQuoteFrames.delete(frame)
                return
              }
              continue
            }
            if (!isActive()) return
            if (result !== null && typeof result === 'object' && result.action === 'dispose') {
              pageQuoteFrames.delete(frame)
              return
            }
            if (result !== null && typeof result === 'object' && result.action === 'quote') {
              try {
                insertPageSelectionQuote(frame, result)
              } catch (error) {
                notify(rawError(error), false)
              }
            }
            // The page selection is still present. The next guest instance
            // deliberately waits for a fresh pointerup/keyup before showing.
          }
        }

        const attachPageQuote = (frame) => {
          if (pageQuotesDisposed || pageQuoteFrames.has(frame)) return
          if (typeof frame.executeJavaScript !== 'function') return
          const token = ++pageQuoteSequence
          pageQuoteFrames.set(frame, token)
          void pageQuoteLoop(frame, token)
        }

        const scanPageQuotes = () => {
          const frames = typeof document.querySelectorAll === 'function'
            ? document.querySelectorAll(FRAME_SELECTOR)
            : []
          for (const frame of frames) attachPageQuote(frame)
          for (const frame of pageQuoteFrames.keys()) {
            if (!frame.isConnected) pageQuoteFrames.delete(frame)
          }
        }

        const pageQuoteObserver = typeof MutationObserver === 'function'
          ? new MutationObserver(scanPageQuotes)
          : null
        if (pageQuoteObserver !== null) {
          pageQuoteObserver.observe(document.documentElement, { childList: true, subtree: true })
        }
        scanPageQuotes()
        ctx.effect(() => () => {
          pageQuotesDisposed = true
          if (pageQuoteObserver !== null) pageQuoteObserver.disconnect()
          for (const frame of pageQuoteFrames.keys()) {
            try {
              frame.executeJavaScript("window.__dshBrowserQuote && window.__dshBrowserQuote.dispose && window.__dshBrowserQuote.dispose()")
            } catch { /* best effort */ }
          }
          pageQuoteFrames.clear()
        }, 'reference: page quote runs')

        /** Run one menu action and surface its localized failure as a toast. */
        const runTabAction = (action) => action().catch((error) => {
          notify(error instanceof Error ? error.message : String(error), false)
        })

        /**
         * Register one whole-tab shortcut command. There is deliberately no
         * platform default: the command appears unbound in the shortcut sheet
         * until the user records a key.
         */
        const registerBrowserTabCommand = (scope, spec) => {
          scope.effect(() => scope.shortcuts.register({
            id: spec.id,
            label: () => t(spec.labelKey),
            aliases: spec.aliases,
            defaults: {},
            regions: ['page', 'editable'],
            modals: [],
            resolve: ({ target }) => {
              const sidebar = sidebarOf()
              const captured = sidebar?.commandTarget(target ?? null)
              if (captured === undefined) return { status: 'blocked', reason: t('shortcut.noSession') }
              const tab = pickBrowserTab(captured)
              if (tab === undefined) return { status: 'blocked', reason: t('shortcut.noBrowser') }
              return {
                status: 'handled',
                run: () => { void runTabAction(() => spec.run(tab)) },
              }
            },
          }), spec.effect)
        }

        ctx.inject(['contextMenus', 'sidebarRight', 'slots'], (scope) => {
          scope.effect(() => scope.contextMenus.register({
            id: MENU_ID,
            target: 'tab',
            order: 110,
            observe: () => [runs.signal],
            resolve: ({ sessionId, tab }) => {
              if (tab.kind !== BROWSER_KIND) return []
              const design = runs.modeOf(tab.id) === 'design'
              return [
                {
                  id: 'pick',
                  label: design ? t('menu.modeOff')
                    : (runs.hasDraft(tab.id) ? t('menu.resume') : t('menu.modeOn')),
                  commandId: PICK_COMMAND_ID,
                  separatorBefore: true,
                  icon: { key: PICK_COMMAND_ID },
                  failureLabel: t('menu.failure'),
                  run: () => toggleDesignMode(tab.id),
                },
                {
                  id: 'screenshot',
                  label: t('menu.screenshot'),
                  commandId: SCREENSHOT_COMMAND_ID,
                  separatorBefore: true,
                  icon: { key: SCREENSHOT_ICON_KEY },
                  failureLabel: t('menu.screenshotFailure'),
                  run: () => runTabAction(() => screenshotTab(tab.id, sessionId)),
                },
                {
                  id: 'quote-page',
                  label: t('menu.quotePage'),
                  commandId: QUOTE_PAGE_COMMAND_ID,
                  icon: { key: PAGE_TEXT_ICON_KEY },
                  failureLabel: t('menu.quotePageFailure'),
                  run: () => runTabAction(() => quoteTabPage(tab.id, sessionId)),
                },
              ]
            },
          }), 'reference: tab menu')
          scope.effect(() => scope.slots.inject('contextMenu.icon', () => scope.slots.register({
            name: 'contextMenu.icon',
            key: PICK_COMMAND_ID,
          }, PickerIcon)), 'reference: menu icon')
          scope.effect(() => scope.slots.inject('contextMenu.icon', () => scope.slots.register({
            name: 'contextMenu.icon',
            key: SCREENSHOT_ICON_KEY,
          }, ScreenshotIcon)), 'reference: screenshot icon')
          scope.effect(() => scope.slots.inject('contextMenu.icon', () => scope.slots.register({
            name: 'contextMenu.icon',
            key: PAGE_TEXT_ICON_KEY,
          }, PageTextIcon)), 'reference: page text icon')
        })

        ctx.inject(['shortcuts', 'sidebarRight'], (scope) => {
          scope.effect(() => scope.shortcuts.register({
            id: PICK_COMMAND_ID,
            label: () => t('label'),
            aliases: [
              'element', 'dom', 'browser element', 'select element', 'page element',
              'reference', 'design mode', '元素', '页面元素', '引用', '引用元素',
              '网页元素引用', '设计模式',
            ],
            defaults: {
              'desktop:macos': { code: 'KeyD', modifiers: ['primary', 'shift'] },
              'desktop:windows': { code: 'KeyD', modifiers: ['primary', 'shift'] },
              'desktop:linux': { code: 'KeyD', modifiers: ['primary', 'shift'] },
            },
            regions: ['page', 'editable'],
            modals: [],
            resolve: ({ target }) => {
              const sidebar = sidebarOf()
              const captured = sidebar?.commandTarget(target ?? null)
              if (captured === undefined) return { status: 'blocked', reason: t('shortcut.noSession') }
              const tab = pickBrowserTab(captured)
              if (tab === undefined) return { status: 'blocked', reason: t('shortcut.noBrowser') }
              return {
                status: 'handled',
                run: () => {
                  void toggleDesignMode(tab.tabId).catch((error) => { notify(rawError(error), false) })
                },
              }
            },
          }), 'reference: shortcut')
          registerBrowserTabCommand(scope, {
            id: SCREENSHOT_COMMAND_ID,
            labelKey: 'menu.screenshot',
            aliases: [
              'screenshot', 'capture', 'tab screenshot',
              '截图', '网页截图', '页面截图', '截图到对话',
            ],
            effect: 'reference: screenshot command',
            run: tab => screenshotTab(tab.tabId, tab.sessionId),
          })
          registerBrowserTabCommand(scope, {
            id: QUOTE_PAGE_COMMAND_ID,
            labelKey: 'menu.quotePage',
            aliases: [
              'quote page', 'whole page', 'page text',
              '整页', '引用整页', '页面文本', '引用页面',
            ],
            effect: 'reference: quote page command',
            run: tab => quoteTabPage(tab.tabId, tab.sessionId),
          })
        })
      },
    }
  },
})
