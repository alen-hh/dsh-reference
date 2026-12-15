[English](README.md) | [简体中文](README.zh.md)

# Reference

[![npm version](https://img.shields.io/npm/v/dsh-reference.svg)](https://www.npmjs.com/package/dsh-reference) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Combines two capabilities into one plugin: **selection quoting** (text in the conversation, right-sidebar file preview, sidebar terminal, or built-in browser page) and **page-element quoting** (DOM elements in the built-in browser). Both turn what you select into a conversation reference, but they land in different places: selections go into the composer draft, where you can keep editing; page elements go into a floating composer at the bottom of the page, where you can select multiple elements, interleave text, capture a boxed screenshot, and then send from the composer. There is no unified shortcut and no unified insertion behavior; each keeps the most suitable entry point.

## Installation

This plugin is a DSH bundle with no build step and no dependencies. It is published on npm as [`dsh-reference`](https://www.npmjs.com/package/dsh-reference).

- **In the app**: open **Plugins** in the sidebar, select **Add plugin**, and enter `dsh-reference` (or `github:alen-hh/dsh-reference`; for a local checkout, enter its absolute path). Select **Install**, then **Enable now**; the plugin is listed as **Reference**.
- **From the CLI**: run one of the following with the profile you use (for example `web` or `desktop`):

  ```sh
  dsh plugin --profile <profile> add dsh-reference
  dsh plugin --profile <profile> add github:alen-hh/dsh-reference
  dsh plugin --profile <profile> add /absolute/path/to/dsh-reference
  ```

If a bundle named `dsh-reference` is already installed, uninstall it first (from **Plugins**, or with `dsh plugin --profile <profile> remove dsh-reference`), then install again. Page-element quoting and the built-in browser features require the Desktop version of DSH; see [Limitations](#limitations).

## Reference sources

| Source | How to trigger | Where it goes | What it looks like after sending |
| --- | --- | --- | --- |
| Selection in the conversation / sidebar file preview | Floating "Quote text" button, or a shortcut | Composer draft (can keep writing) | Markdown blockquote; file-preview quotes include `path:L12-L20` |
| Selection in the sidebar terminal | Floating "Quote text" button, or a shortcut | Composer draft (can keep writing) | Markdown blockquote; just the selected text |
| Text in a built-in browser page | Select in the page → "Quote text" pill | Composer draft (can keep writing) | Markdown blockquote; summary includes page title, URL, selection character count |
| Page element in the built-in browser | Right-click the tab → "Start design mode", or a shortcut | Floating composer at the bottom of the page (text + element chips + boxed screenshot) | Interleaved text / `<dom_info>` snapshots shown as multiple quote chips; screenshots shown as image attachments |

## Selection quoting

1. Select a piece of text:
   - **In the conversation**: user messages, completed assistant messages, thinking content that is not running;
   - **In the right-sidebar file preview**: code, plain text, Markdown, PDF, tables, and other renderers;
   - **In the sidebar terminal**: text selected in an xterm terminal screen (drag, double-click, triple-click, or select all);
   - **In a built-in browser page**: a "Quote text" pill floats in the page (see "Built-in browser page text").
2. Click the floating "Quote text" button, or press the shortcut (in-page selections use the page pill, not the shortcut here):

   | Runtime / platform | Default keys | Shown in the cheatsheet |
   | --- | --- | --- |
   | Desktop macOS | `⌘ ⇧ E` | `⇧ ⌘ E` |
   | Desktop Windows / Linux | `Ctrl + Shift + E` | `Ctrl + Shift + E` |
   | Web macOS | `⌘ ⌥ E` | `⌥ ⌘ E` |
   | Web Windows | `Ctrl + Alt + E` | `Ctrl + Alt + E` |
   | Web Linux | No default binding | No shortcut yet |

   Keycaps render in the registry's canonical order (Ctrl, Alt, Shift, ⌘), so macOS shows `⇧ ⌘ E`, regardless of the order pressed.

3. The quote enters the target session's composer, focus returns to the composer, and the selection is cleared.

To rebind: **Settings → Shortcuts** (or open the cheatsheet with `Mod + /` and search for "Quote text"). Keybindings are saved per device (Web uses `localStorage` key `dsh.keybindings.v1`, Desktop uses `userData/keybindings.json`).

### Why Web / Linux has no default binding

`isWebBindingAllowed()` on Linux Web only allows `Mod+/`, `Mod+Shift+,`, `Mod+Shift+.`, and `Ctrl+backtick`; using any other combination as a default would make `ctx.shortcuts.register()` throw `Unsupported Web shortcut: local.quote.add`, and the whole client plugin's synchronization would fail (the plugin list shows "Plugins on this page failed to sync"). So Linux Web declares no default value and you have to record one yourself in the cheatsheet, and it is likewise subject to that whitelist.

### The floating button for sidebar previews and terminals

In the conversation, "Quote text" is rendered by `dsh-message-quotes` through Chat's selection action slot; sidebar file previews and terminals have no such slot, so this plugin draws an equally styled pill button itself with `shell.overlay` (a frame-wide floating layer): after selecting text in a preview or terminal, it floats above the selection, and clicking it quotes the text; its style shares the same set of `--dsw-alias-button-floating-*` tokens as Chat's button.

- It appears only for **preview** and **terminal** selections; conversation selections are delegated to Chat's own button, so the two never appear at the same time.
- It disappears automatically when scrolling, resizing the window, pressing Esc, pressing the pointer elsewhere, or when the selection collapses (the overlay is outside the scroll container and its position does not follow the content, so it simply hides).
- Pressing the button calls `preventDefault()` so it does not destroy the selection about to be quoted.
- The button is mounted via `createPortal` next to `#root` with `z-index: 60`: the frame's `shell.overlay` layer is 20, while the "right sidebar fullscreen" panel is 40 — that state happens to be the most common one for reading documents, and if placed directly in the overlay layer it would be covered by the panel.
- A terminal selection is owned and painted by xterm and is not in `document.getSelection()`. The pill reads xterm's selected text by dispatching a `copy` event with a private `clipboardData` to `.xterm` (it neither writes the system clipboard nor changes focus), and takes its position from the union of visible highlight rectangles in `.xterm-selection`.
- After quoting a terminal selection, the plugin makes a best effort to call `clearSelection()` on the xterm instance held by the mounted terminal screen. If that private integration changes in a DSH upgrade, quoting still succeeds and only the highlight may remain.

### Selection sources on the host side

| Source | Admission condition | Session attribution | Quoted content |
| --- | --- | --- | --- |
| Conversation body | Selection inside `[data-text-interaction-source]` | Nearest `[data-conversation-session]` | Selected text |
| File preview | Selection inside `[data-textpreview-content]` (preview header and toolbar do not count) | The Session from the preview address; absolute-path addresses fall back to the sidebar's Session | `path:L12-L20` + selected text |
| Sidebar terminal | Selection inside `.xterm` (xterm's own selection, not a DOM Selection) | Nearest `[data-sidebar-right-session]` | Selected text (newlines, NBSP, and trailing whitespace normalized) |

Code preview line numbers are CSS counters (`content: counter(source-line)` + `user-select: none`), **not in the DOM text**, so the quoted code itself is clean; line numbers are reconstructed from the ordinal of `pre .line`. Each line of the plain-text preview carries `data-textpreview-line` and is read directly.

Terminal selections cannot use the host-side file/conversation projection: xterm keeps its selection in its own buffer model, and the DOM highlight layer only carries position rectangles. When focus is inside a terminal, the shortcut quotes that terminal's selection; when focus is elsewhere, the composer included, and there is no DOM selection, the shortcut falls back to a visible terminal selection — so selecting in a terminal and then clicking back into the composer still works.

## Built-in browser page text

1. Select a piece of text in the right sidebar's built-in browser page; a **"Quote text"** pill floats in the page (above or below the selection, positioned by the viewport).
2. After clicking the pill, the selection enters the composer of the conversation that owns the browser tab, and focus returns to the composer; **it is not sent automatically**.
3. The quote summary in the composer includes page title, URL, "Page selection · N chars", and a body preview; what is sent is the full selected text.
4. Scrolling, resizing the window, pressing Esc, or clicking elsewhere makes the pill disappear; after quoting, the selection remains, but you must **select again** for the pill to reappear, to avoid popping up again right after quoting.

In implementation, a very light shadow-DOM pill and a selection listener are injected into the page:

- It can be injected only into the Desktop Electron `<webview>`; cross-origin iframes in Web cannot.
- It only reads the top-level page's `window.getSelection()`; text inside cross-origin iframes, PDFs, canvas, or images cannot be obtained; selections in input/textarea must be read separately and are currently not handled.
- The page's own selection UI, scroll containers, or top-level popups may affect the pill's position; the pill automatically folds during design mode and is hidden during screenshots.
- It re-injects automatically after page navigation; the host discovers newly opened browser tabs via `MutationObserver`. The page content itself is never modified.

## Page-element quoting

### Enabling and disabling

- Mouse: right-click a browser tab → **"Start design mode"**.
- Keyboard: press **⌘⇧D** in the conversation composer or inside the browser page (Ctrl⇧D on Windows/Linux; changeable in **Settings → Shortcuts**).
- Once enabled:
  - The browser **tab title turns an accent color**, and a **small dot** appears before the title;
  - A **"Design mode · click to quote · drag to capture"** pill appears at the top of the page, with an "Exit" button on its right;
  - A **floating composer** (message draft area) appears at the bottom of the page.
- To disable: the right-click menu again (it now shows "Exit design mode"), press ⌘⇧D again, click "Exit" on the page pill, or the composer's × / `Esc`.

### Floating composer and multiple elements

While design mode is open, the composer stays at the bottom of the page; clicking the page does not take focus away, so you can "type → click an element → keep typing".

- **Each click** on a page element inserts an element chip at the composer's current **cursor position**; you can click several in a row without Shift, and existing chips are not replaced.
- Text can be written before, between, and after chips; when sent, the draft order is preserved exactly.
- Page clicks do not steal composer focus; if a page click moves focus away, the most recently saved cursor position is restored before insertion.
- The `×` on the right of a chip deletes that element; the `×` on a screenshot thumbnail deletes that screenshot.
- At most 20 elements and 8 screenshots; going over shows a notice.
- `Enter` sends; `Shift+Enter` inserts a newline; `Esc` exits design mode and keeps the draft; during IME composition `Enter` does not accidentally send.
- In design mode, the page's own links, buttons, and text selection are suppressed (clicks are used to select elements / capture boxes), which is the semantics of the mode.

### Boxed screenshots

- Press the left button and drag more than 6px on the page: a selection box appears; on release the **boxed region** is captured as a PNG and added to the current composer as an image attachment.
- The picker closes before capture, so the screenshot **does not contain** the composer, the top pill, the selection box, or element highlights.
- You can capture several in a row; thumbnails show in the composer; `×` deletes; on send they are sent as image attachments together with the text.
- Page scrolling or window resize cancels the current box selection; a box that is too small is treated as a normal click.
- Screenshot coordinates are converted by the webview's zoom factor; failure (empty image, page switch, timeout) keeps the draft and shows a notice.

### What is sent

A multi-element message concatenates text and element snapshots into one piece of text in draft order, with no `<user_input>` wrapper:

```text
userMsg <dom_info>{"url":"…","selector":"…","tag":"…","attrs":{…},"text":"…","html":"…"}</dom_info> userMsg <dom_info>{…}</dom_info>
```

- Each `<dom_info>` is a snapshot of the selected element: page title and address, CSS selector, tag and key attributes, text, computed styles, size and position, `outerHTML`; single-line JSON, with internal `</dom_info>` escaped, so web content cannot forge block boundaries.
- `<dom_info>` / `</dom_info>` / `<user_input>` / `</user_input>` appearing in user text are converted to HTML entities, to avoid being mistaken for quote blocks.
- In the conversation, each `<dom_info>` is displayed as a quote chip (for example `百度一下 · div#u1 · 设置登录`), while the text in between is displayed normally; clicking the chip shows the full snapshot.
- Screenshots enter the message as image attachments and do not participate in text block order; the transcript displays images with the existing attachment layout.
- **Old messages** still use the old `<dom_info>` + `<user_input>` format, and this plugin keeps the old rules; new messages no longer carry `<user_input>`.

### Unsent drafts

- Exiting design mode (pill / × / `Esc` / ⌘⇧D again) preserves the complete "text + element chips + screenshots";
- A failed send or screenshot keeps the draft and shows the error in the composer; right-click the tab again and the menu item becomes **"Resume last unsent selection"**; click it or press ⌘⇧D to restore.
- Page navigation/refresh loses the in-page draft that has not yet returned to the host (current architecture limitation).

### Whole-page actions in the tab context menu

After the design-mode item, the browser tab context menu has two more items (browser tabs only):

- **Capture and add to conversation**: captures the webview's current **visible viewport** (not a full-page long image), and adds it as a PNG image attachment to the composer of the session that owns the tab, without sending automatically. When design mode is on, the plugin's in-page overlays are temporarily hidden so they are not captured; attachment upload progress/failure is handled in the composer's attachment bar.
- **Quote whole page**: reads the page's visible text (`document.body.innerText`), normalizes it, and adds it to the composer as a quote, without sending automatically. The composer shows a compact quote of "page title / URL / character count / body summary"; what is sent is the full visible body; at most 20,000 characters, beyond which a truncation marker is appended. Scripts/styles/hidden nodes are excluded by `innerText`; text in cross-origin iframes, canvas, or images is not included; the title or URL is not additionally concatenated into the body.

Both first expand/focus the target tab and return focus to the composer at the end; success/failure is shown with a toast. In a fullscreen right sidebar the composer may be covered by the panel, so you need to exit fullscreen yourself to see it.

Both are also registered as window shortcut commands (`reference.capture-tab`, `reference.quote-page`), **with no default keybinding**. Search for "Capture and add to conversation" / "Quote whole page" in **Settings → Shortcuts** or the `Mod + /` cheatsheet to record a key; once assigned, the tab context menu shows the corresponding keybinding.

## Limitations

- **Web page text quoting, page element quoting, boxed screenshots, and quote whole page are available only in the Desktop version of DSH's built-in browser.** In an ordinary browser, the built-in browser hosts pages in a cross-origin `iframe`; the host cannot inject selection listeners or read the page DOM, so none of these entry points appear.
- Web page text quoting only reads the top-level page's `window.getSelection()`: text in cross-origin iframes, PDFs, canvas, or images cannot be obtained; selections in input/textarea are not handled either. The page's own selection UI or top-level popups may cover the pill.
- Terminal selection quoting depends on xterm's own selection model and `copy` handler; text outside xterm, and input/IME composition text inside the terminal, is not part of that model. Both Web and Desktop sidebar terminals support this entry point.
- A terminal can be quoted only while it has an xterm selection (drag, double-click, triple-click, or select all). With focus inside the terminal, only that terminal's selection is quoted; only after focus leaves the terminal does the shortcut fall back to a visible terminal selection on the page.
- A terminal quote carries just the selected text — no terminal title, tab name, or command source — with newlines, NBSP, and trailing whitespace normalized. Clearing the terminal highlight relies on the terminal component's internal ref; it may stop working after a DSH upgrade, while quoting itself still works.
- The web "Quote text" pill **automatically folds during design mode** and is also hidden during tab screenshots; it re-injects automatically after page navigation. The selection stays after quoting, but you need to select again for the pill to reappear.
- The design-mode floating composer is inside the page; page navigation/refresh loses the draft that has not yet returned to the host (current architecture limitation). Exiting / send failure / screenshot failure still keep the draft, which can be restored from the tab menu.
- Each click inserts an element chip at the composer cursor, at most 20 elements; the page's own links, buttons, and text selection are suppressed in design mode.
- Boxed screenshots are **region screenshots**, not full-page long images; page scroll/resize cancels the current box; at most 8. Screenshot uploads are subject to Host image size/count limits, and failure keeps the draft.
- The tab context menu's "Capture and add to conversation" still captures the webview's **current visible viewport**, which is a different path from design mode's boxed region capture.
- Quote whole page is limited to 20,000 characters, appending a truncation marker beyond that; text in cross-origin iframes, canvas, or images does not enter the text; scripts/styles/hidden nodes are excluded by `innerText`.
- Screenshots are uploaded as ordinary image attachments; upload failures can be retried in the attachment bar/draft; screenshots may contain sensitive content on the page, so confirm before sending.
- After each send or screenshot, the in-page picker/composer is re-injected, with a short gap in between; clicks during that gap may fall through to the page. The screenshot path rebuilds the composer (slight flicker).
- When the page itself opens a top-level popup (such as a modal `<dialog>`), the in-page composer/selection overlay may be covered by it.
- The page's CSP may prevent `data:` thumbnails from displaying; the screenshot still enters the draft as an attachment and is sent.
- Multi-element messages have no `<user_input>` wrapper; old messages still render in the old format. Reserved tags in user text are converted to HTML entities.
- Element chips / boxed screenshots depend on in-page `contenteditable` and `capturePage`; pasting is treated as plain text, and Enter does not send during IME composition.
- Element selection / box capture is a mouse operation; keyboard users cannot traverse and select elements in the page for now.
- Tab highlighting depends on the `data-sidebar-right-tab` marker on DSH tab titles; the entry points depend on the public `tab` context menu and shortcut services.
- Element quoting sends through the current conversation's normal queued message channel: when the AI is running, the message queues rather than interrupting.
- When the composer is sending/deciding, `insertQuote()` refuses to write, and the composer receives a "the composer does not accept quotes right now" notice (`输入框暂时不接受引用`).
- The selection text projection is this plugin's own simplified implementation: it keeps block-level line breaks, table cell tabs, and `<br>`; it discards KaTeX's MathML copy, `sr-only`, `aria-hidden` decoration nodes, `[data-text-interaction-exclude]`, and button text; it does not handle `white-space` whitespace normalization.
- UI languages other than Chinese and English temporarily display English.

## Disabling the plugin

Disable **"Reference"** in **Settings → Plugins**; no restart is needed. After disabling, the tab highlight, menu items, shortcuts, and selection overlay button all disappear, and the page no longer injects any scripts.

## Relationship to upstream

- The selection half is a temporary solution. If the built-in `dsh-message-quotes` wants its own shortcut, the right approach is to `ctx.shortcuts.register()` a command in its own `apply()` and have the button and command share the same "selection → text" function; the file preview half is better built into the Sidebar's preview component than scraping the DOM one by one. Then this half can be removed (the command ID is `local.quote.add`, so there is no conflict).
- The terminal selection half depends on xterm implementation details: the `copy` event handler on `.xterm` supplies `selectionText`, the `.xterm-selection` highlight layer supplies position rectangles, and clearing the highlight reaches the xterm instance through the React ref of the mounted terminal screen. These are not public contracts and need re-checking after DSH/xterm upgrades.
- The element half depends on `data-sidebar-right-tab`, the `tab` context menu, `ctx.shortcuts`, `dshDesktop.browser`'s `executeJavaScript`/`capturePage`, in-page `contenteditable`, and the image receipt of `fileUpload.uploadImage` + `session.prompt`. These are not public contracts and need re-checking after DSH upgrades.
- Web page text quoting depends on the in-page injected `browserPageQuote` pill, `window.getSelection()`, host-side `MutationObserver`/`dom-ready` re-injection, and the composer's `insertQuote(text, summary)`. These are not public contracts either and need re-checking after DSH upgrades.
- In-page drafts have no `<user_input>` wrapper and rely on `domInfoRule` matching block by block; the old-message rule `userInputRule` has been tightened to the old format so it does not mistakenly swallow new messages.
- The tab context menu's screenshot / quote-whole-page halves still depend on `<webview>.capturePage`, `NativeImage.toDataURL`, and `ConversationController.createDrafts` (the draft attachment factory used by built-in file drag-and-drop, not in the `IConversation` interface). If these capabilities change in a DSH upgrade, the screenshot action will fail with "this version does not support image attachments" and needs review.

## Tests

The new bundle follows the headless testing approach of the original selection plugin:

```sh
node test/client.test.mjs
node test/picker.test.mjs
```

`client.test.mjs` runs the real `client.js` with a minimal DOM shim, covering: one module / merged registration, web selection normalization/summary, terminal selection text extraction/normalization/session attribution/selection clearing, fallback to a visible selection after focus leaves the terminal, multi-element interleaved `<dom_info>` rules, old `<user_input>` compatibility, draft text building/escaping, image receipt sending, desktop element commands and context menus, command registration and default bindings, conversation text projection, code preview line numbers, plain-text line numbers, session fallback for absolute-path addresses, no selection, non-quotable areas, and missing session.

`picker.test.mjs` uses a minimal DOM shim to directly execute the shipped in-page `browserElementPicker` and `browserPageQuote`, covering: composer initialization, prefill restoration and serialization, consecutive clicks, cursor-position insertion, drag box capture returning capture rect, exit cleanup, and the web selection pill's display/click/quote result. Rendering, IME, `capturePage`, image upload, and page navigation in real pages still need on-device verification.

After changing default bindings, do not only run `test/client.test.mjs` — it does not load DSH's registry rules. To reproduce the real validation, copy the zero-dependency protocol module from the installation and run the `register()` loop:

```sh
cp "$DSH_INSTALL_DIR/node_modules/@deepseek-ai/dsh-client-shortcuts/lib/protocol.js" /tmp/verify/protocol.js
```

Then for each `runtime × platform` call `resolveShortcutDefault` → `normalizeBinding` → `isWebBindingAllowed` (Web only) → `bindingIssue` → compare `overlappingBindings` against existing commands. `Unsupported Web shortcut` is the kind of error this step can catch early.

## License

MIT © Alen Hu. See [LICENSE](LICENSE).
