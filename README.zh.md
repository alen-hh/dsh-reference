[English](README.md) | [简体中文](README.zh.md)

# 引用

[![npm 版本](https://img.shields.io/npm/v/dsh-reference.svg)](https://www.npmjs.com/package/dsh-reference) [![许可证：MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

把两类能力合成一个插件：**选区引用**（对话、右侧栏文件预览、侧边栏终端或内置浏览器页面里的文字）和**页面元素引用**（内置浏览器里的 DOM 元素）。两者都是把选中的东西变成对话引用，但落点不同：选区进入输入框草稿，可以继续编辑；页面元素进入页面底部的悬浮 composer，可以多选元素、交错写文本、框选截图，再从 composer 发送。没有统一快捷键，也没有统一的插入行为，各自保留最合适的入口。

## 安装

本插件是一个 DSH bundle，没有构建步骤，也没有依赖；已发布到 npm：[`dsh-reference`](https://www.npmjs.com/package/dsh-reference)。

- **在应用内**：打开侧栏的**插件**（Plugins），选择**添加插件**（Add plugin），填入 `dsh-reference`（或 `github:alen-hh/dsh-reference`；如果要从本地检出目录安装，则填入该目录的绝对路径）。点击**安装**，完成后点击**立即启用**（Enable now），插件会以 **Reference** 的名字出现。
- **在命令行**：用你使用的 profile（例如 `web` 或 `desktop`）执行下面任意一条：

  ```sh
  dsh plugin --profile <profile> add dsh-reference
  dsh plugin --profile <profile> add github:alen-hh/dsh-reference
  dsh plugin --profile <profile> add /absolute/path/to/dsh-reference
  ```

如果已经安装了名为 `dsh-reference` 的组合包，先在**插件**页卸载，或执行 `dsh plugin --profile <profile> remove dsh-reference`，再重新安装。页面元素引用和内置浏览器相关功能要求 Desktop 版 DSH；见[限制](#限制)。

## 引用来源

| 来源 | 怎么触发 | 进入哪里 | 发送后的样子 |
| --- | --- | --- | --- |
| 对话 / 侧边栏文件预览的选区 | 浮层「引用文本」按钮，或快捷键 | 输入框草稿（可继续写） | Markdown blockquote；文件预览的引用带 `path:L12-L20` |
| 侧边栏终端的选区 | 浮层「引用文本」按钮，或快捷键 | 输入框草稿（可继续写） | Markdown blockquote；只包含选中文本 |
| 内置浏览器页面的文本 | 页面内划选 →「引用文本」胶囊 | 输入框草稿（可继续写） | Markdown blockquote；摘要带页面标题、URL、选区字数 |
| 内置浏览器的页面元素 | 标签页右键「开启设计模式」，或快捷键 | 页面底部悬浮 composer（文本 + 元素 chip + 框选截图） | 交错的文本 / `<dom_info>` 快照显示为多个引用胶囊；截图显示为图片附件 |

## 选区引用


1. 选中一段文本：
   - **对话里**：用户消息、已完成的助手消息、非运行中的思考内容；
   - **右侧栏文件预览里**：代码、纯文本、Markdown、PDF、表格等渲染器；
   - **侧边栏终端里**：xterm 终端屏幕中划选的文字（鼠标拖动、双击、三击或全选）；
   - **内置浏览器页面里**：页面内浮出「引用文本」胶囊（见「内置浏览器页面文本」）。
2. 点浮出的「引用文本」按钮，或按快捷键（页面内选区走页面胶囊，不走这里的快捷键）：

   | 运行端 / 平台 | 默认键位 | 速查里的显示 |
   | --- | --- | --- |
   | Desktop macOS | `⌘ ⇧ E` | `⇧ ⌘ E` |
   | Desktop Windows / Linux | `Ctrl + Shift + E` | `Ctrl + Shift + E` |
   | Web macOS | `⌘ ⌥ E` | `⌥ ⌘ E` |
   | Web Windows | `Ctrl + Alt + E` | `Ctrl + Alt + E` |
   | Web Linux | 无默认键位 | 暂无快捷键 |

   键帽按注册表的规范顺序（Ctrl、Alt、Shift、⌘）渲染，所以 macOS 显示为 `⇧ ⌘ E`，与按下的先后无关。

3. 引用进入目标会话的输入框，焦点回到输入框，选区被清空。

改键：**设置 → 快捷键**（或 `Mod + /` 打开速查后搜「引用文本」）。键位按设备保存（Web 用 `localStorage` 的 `dsh.keybindings.v1`，Desktop 用 `userData/keybindings.json`）。

### Web / Linux 为什么没有默认键位

`isWebBindingAllowed()` 在 Linux Web 上只放行 `Mod+/`、`Mod+Shift+,`、`Mod+Shift+.` 和 `Ctrl+反引号` 这几组，其余组合作为默认值会让 `ctx.shortcuts.register()` 抛 `Unsupported Web shortcut: local.quote.add`，整个客户端插件的同步都会失败（插件列表里显示「本页面的插件未能完成同步」）。所以 Linux Web 不声明默认值，需要在速查里自己录，且同样受这份白名单约束。

### 右侧栏预览与终端的浮层按钮

对话里的「引用文本」是 `dsh-message-quotes` 通过 Chat 的选区操作位渲染的；侧边栏文件预览和终端都没有这个位，所以本插件用 `shell.overlay`（frame-wide floating layer）自己画一颗同等外观的胶囊按钮：选中预览或终端里的文字后浮在选区上方，点击即引用，样式与 Chat 那颗共用同一组 `--dsw-alias-button-floating-*` token。

- 只对**预览**和**终端**选区出现；对话选区委派给 Chat 自己的按钮，两者不会同时冒出来。
- 滚动、缩放窗口、按 Esc、在别处按下指针或选区塌陷时自动消失（浮层在滚动容器之外，位置不会跟着内容走，所以选择直接收起来）。
- 按下按钮时会 `preventDefault()`，不会破坏即将引用的选区。
- 按钮用 `createPortal` 挂到 `#root` 旁边、`z-index: 60`：frame 的 `shell.overlay` 层是 20，而「右侧栏全屏」面板是 40 —— 那个状态恰好是读文档最常用的，直接放在 overlay 层里会被面板盖住。
- 终端选区由 xterm 自己保存和绘制，不在 `document.getSelection()` 里。浮层通过向 `.xterm` 派发一个带私有 `clipboardData` 的 `copy` 事件读取 xterm 的选中文本（不写系统剪贴板、不改变焦点），位置取 `.xterm-selection` 中可见高亮矩形的并集。
- 引用终端选区后，插件尽力通过终端屏幕组件持有的 xterm 实例调用 `clearSelection()`；这层内部接入若在 DSH 升级后改变，引用仍会成功，只是选区高亮可能保留。

### 宿主侧选区来源

| 来源 | 准入条件 | 会话归属 | 引用内容 |
| --- | --- | --- | --- |
| 对话正文 | 选区在 `[data-text-interaction-source]` 内 | 最近的 `[data-conversation-session]` | 选中文本 |
| 文件预览 | 选区在 `[data-textpreview-content]` 内（预览头部与工具栏不算） | 预览地址里的 Session；绝对路径地址回落到侧边栏的 Session | `path:L12-L20` + 选中文本 |
| 侧边栏终端 | 选区在 `.xterm` 内（xterm 自己绘制的选区，不是 DOM Selection） | 最近的 `[data-sidebar-right-session]` | 选中文本（归一化换行、NBSP 和行尾空白） |

代码预览的行号是 CSS 计数器（`content: counter(source-line)` + `user-select: none`），**不在 DOM 文本里**，所以引用的代码本身是干净的；行号由 `pre .line` 的序号还原。纯文本预览的每一行带 `data-textpreview-line`，直接读。

终端选区不能走宿主侧的文件/对话选区投影：xterm 把选区保存在自己的缓冲区模型中，DOM 里的高亮层只有位置矩形。焦点位于终端时快捷键引用该终端的选区；焦点在草稿等位置时，若没有 DOM 选区，则回落到页面上可见的终端选区，这样先划选终端、再点回输入框也能继续引用。

## 内置浏览器页面文本

1. 在右侧栏内置浏览器页面里划选一段文字；页面内浮出 **「引用文本」** 胶囊（在选区上方或下方，按视口定位）。
2. 点击胶囊后，选区进入该浏览器标签页所属对话的输入框，焦点回到输入框；**不自动发送**。
3. 输入框里的引用摘要带页面标题、URL、「网页选区 · N 字」和正文预览；发送出去的是完整选区文本。
4. 滚动、缩放窗口、按 Esc 或点击别处会让胶囊消失；引用后选区保留，但**需要重新划选**才会再次出现胶囊，避免刚引用完又弹一次。

实现上，页面内注入一个很轻的 shadow DOM 胶囊和选区监听：

- 仅桌面版 Electron `<webview>` 可注入；Web 的跨域 iframe 不行。
- 只读取顶层页面的 `window.getSelection()`；跨域 iframe、PDF、canvas、图片里的文字拿不到；输入框/textarea 的选区要单独读，当前不处理。
- 页面自己的选区 UI、滚动容器或顶层弹层可能影响胶囊位置；设计模式期间胶囊会自动收起，截图时也会隐藏。
- 页面导航后自动重新注入；宿主通过 `MutationObserver` 发现新打开的浏览器标签页。页面内容本身不会被修改。

## 页面元素引用

### 开启与关闭

- 鼠标：在浏览器标签页上点右键 → **「开启设计模式」**。
- 键盘：在对话输入框或浏览器页面内按 **⌘⇧D**（Windows/Linux 为 Ctrl⇧D，可在 **设置 → 快捷键** 修改）。
- 开启后：
  - 浏览器**标签页标题变成强调色**，并在标题前出现一个**小圆点**；
  - 页面顶部出现 **「设计模式 · 点击引用 · 拖动框选截图」** 胶囊，右侧「退出」按钮；
  - 页面底部出现**悬浮 composer**（消息草稿区）。
- 关闭：再次右键菜单（此时显示「退出设计模式」）、再按一次 ⌘⇧D、点页面胶囊的「退出」、或 composer 的 × / `Esc`。

### 悬浮 composer 与多元素

设计模式打开期间，composer 始终在页面底部；页面点击不会把焦点抢走，因此可以「打字 → 点元素 → 继续打字」。

- **每次点击**页面元素：在 composer 当前**光标处**插入一个元素 chip；可连续点击多个，不需要 Shift，也不会替换已有 chip。
- 文本可以写在 chip 前、chip 之间、chip 后；发送时按草稿顺序原样保留。
- 页面点击不会抢走 composer 焦点；如果页面点击导致焦点移走，插入前会先恢复最近一次保存的光标位置。
- chip 右侧 `×` 删除该元素；截图 thumbnail 的 `×` 删除该截图。
- 最多 20 个元素、8 张截图；超出会提示。
- `Enter` 发送；`Shift+Enter` 换行；`Esc` 退出设计模式并保留草稿；输入法组合期间 `Enter` 不会误发送。
- 设计模式下页面自身的链接、按钮和文本选择会被抑制（点击用于选元素/框选），这是模式的语义。

### 框选截图

- 在页面上按住左键拖动超过 6px：出现选框；松开后把**框选区域**截成 PNG，作为图片附件加入当前 composer。
- picker 在截图前会先关闭，所以截图**不会包含** composer、顶部胶囊、选框或元素高亮。
- 可连续框选多张；composer 中显示缩略图；`×` 删除；发送时与文本一起作为图片附件发送。
- 页面滚动或窗口 resize 会取消当前框选；过小的选框按普通点击处理。
- 截图坐标按 webview 的 zoom factor 换算；失败（空图、页面切换、超时）会保留草稿并提示。

### 发送的内容

多元素消息按草稿顺序把文本和元素快照拼成一段文本，没有 `<user_input>` 包装：

```text
userMsg <dom_info>{"url":"…","selector":"…","tag":"…","attrs":{…},"text":"…","html":"…"}</dom_info> userMsg <dom_info>{…}</dom_info>
```

- 每个 `<dom_info>` 是选中元素的快照：页面标题与地址、CSS 选择器、标签与关键属性、文本、计算样式、尺寸位置、`outerHTML`；单行 JSON，内部 `</dom_info>` 会转义，网页内容无法伪造块边界。
- 用户文本中出现的 `<dom_info>` / `</dom_info>` / `<user_input>` / `</user_input>` 会转成 HTML 实体，避免被误认为引用块。
- 对话里每个 `<dom_info>` 显示成引用胶囊（例如 `百度一下 · div#u1 · 设置登录`），中间的文本正常显示；点开胶囊可以看到完整快照。
- 截图作为图片附件进入消息，不参与文本块顺序；transcript 按现有附件布局显示图片。
- **旧消息**仍然使用 `<dom_info>` + `<user_input>` 的旧格式，本插件保留旧规则；新消息不再带 `<user_input>`。

### 未发送的草稿

- 退出设计模式（胶囊 / × / `Esc` / 再次 ⌘⇧D）会保留完整的「文本 + 元素 chips + 截图」；
- 发送失败或截图失败会保留草稿并在 composer 里显示错误；再次右键标签页，菜单项变成 **「继续上次未发送的选择」**，点它或按 ⌘⇧D 恢复。
- 页面导航/刷新会丢失尚未返回给宿主的页面内草稿（当前架构限制）。

### 标签页右键的整页操作

浏览器标签页右键菜单在设计模式项之后还有两项（仅浏览器标签页）：

- **截图并添加至对话**：截取 webview 当前**可见视口**（不是整页长图），以 PNG 图片附件加入该标签页所属会话的输入框，不自动发送。设计模式开启时，页面里的插件浮层会临时隐藏，不会截进图片；附件上传进度/失败在输入框附件栏处理。
- **引用整页**：读取页面可见文本（`document.body.innerText`），规范化后作为引用加入输入框，不自动发送。输入框显示「页面标题 / URL / 字数 / 正文摘要」的紧凑引用，发送出去的是完整可见正文；最多 20,000 字，超出会追加截断标记。脚本/样式/隐藏节点由 `innerText` 排除；跨域 iframe、canvas 或图片里的文字不包含；不额外拼接标题或 URL 到正文。

两项都会先展开/聚焦目标标签页，结束时焦点回到输入框；成功/失败以 toast 提示。全屏右侧栏下输入框可能被面板遮住，需要自行退出全屏查看。

这两项也注册为窗口快捷键命令（`reference.capture-tab`、`reference.quote-page`），**默认不绑定任何键位**。在 **设置 → 快捷键** 或 `Mod + /` 速查里搜「截图并添加至对话」/「引用整页」录一个键即可；分配后标签页右键菜单会显示对应键位。

## 限制

- **网页文本引用、页面元素引用、框选截图与引用整页仅在桌面版 DSH 的内置浏览器中可用。** 普通浏览器里该浏览器用跨域 `iframe` 承载页面，宿主无法注入选区监听或读取页面 DOM，因此这些入口都不会出现。
- 网页文本引用只读取顶层页面的 `window.getSelection()`：跨域 iframe、PDF、canvas、图片里的文字拿不到；输入框/textarea 的选区也不处理。页面自己的选区 UI 或顶层弹层可能盖住胶囊。
- 终端选区引用依赖 xterm 自己的选区模型和 `copy` 处理器；xterm 之外的区域、终端里的输入框/输入法组合文本不在选区模型里。Web 与 Desktop 的侧边栏终端都支持这个入口。
- 终端必须处于 xterm 的选区状态（鼠标拖动、双击、三击或全选）才可引用。焦点在终端里时只引用该终端的选区；焦点离开终端后，快捷键才会回落到页面上可见的终端选区。
- 终端引用只发送选中文本，不附带终端标题、标签页名或命令来源；换行、NBSP 和行尾空白会归一化。清除终端选区高亮依赖终端组件的内部 ref，DSH 升级后可能失效（引用本身仍可用）。
- 网页「引用文本」胶囊在**设计模式期间自动收起**，标签页截图时也会隐藏；页面导航后自动重新注入。引用完成后选区保留，但需要重新划选才会再次出现胶囊。
- 设计模式的悬浮 composer 在页面内；页面导航/刷新会丢失尚未返回给宿主的草稿（当前架构限制）。退出/发送失败/截图失败仍会保留草稿，可从标签页菜单恢复。
- 每次点击都在 composer 光标处插入一个元素 chip，最多 20 个元素；页面自身的链接、按钮和文本选择在设计模式下被抑制。
- 框选截图是**区域截图**，不是整页长图；页面滚动/resize 会取消当前框选；最多 8 张。截图上传受 Host 图片大小/数量限制，失败会保留草稿。
- 标签页右键的「截图并添加至对话」仍是 webview **当前可见视口**，与设计模式的框选区域截图是两条不同路径。
- 引用整页上限 20,000 字，超出追加截断标记；跨域 iframe、canvas 或图片内文字不会进入文本，脚本/样式/隐藏节点由 `innerText` 排除。
- 截图会作为普通图片附件上传；上传失败可在附件栏/草稿重试；截图可能包含页面上的敏感内容，请确认后再发送。
- 每次发送或截图后都会重新注入页面内的 picker/composer，中间有一小段空档；期间点击可能落到页面上。截图路径会重建 composer（轻微闪烁）。
- 页面自身打开顶层弹层（如模态 `<dialog>`）时，页面内的 composer/选择浮层可能被它盖住。
- 页面 CSP 可能阻止 `data:` 缩略图显示；截图仍会作为附件进入草稿并发送。
- 多元素消息没有 `<user_input>` 包装；旧消息仍按旧格式渲染。用户文本里的保留标签会转成 HTML 实体。
- 元素 chip/框选截图依赖页面内 `contenteditable` 与 `capturePage`；粘贴按纯文本处理，输入法组合期间 Enter 不发送。
- 元素选择/框选是鼠标操作；键盘用户暂时无法在页面中遍历并选中元素。
- 标签页高亮依赖 DSH 标签页标题上的 `data-sidebar-right-tab` 标记；入口依赖公开的 `tab` 右键菜单和快捷键服务。
- 元素引用发送使用当前对话普通的排队消息通道：AI 正在执行时消息会排队，不会打断。
- 输入框正在发送/裁决时，`insertQuote()` 会拒绝写入，此时输入框会收到一条「输入框暂时不接受引用」提示。
- 选区文本投影是本插件自己的简化实现：保留块级换行、表格单元格制表符、`<br>`；丢弃 KaTeX 的 MathML 副本、`sr-only`、`aria-hidden` 修饰节点、`[data-text-interaction-exclude]`、按钮文本；未处理 `white-space` 空白归一化。
- 除中文、英文外的界面语言暂时显示英文。

## 关闭插件

在 **设置 → 插件** 中停用 **「引用」** 即可，无需重启；停用后标签页高亮、菜单项、快捷键、选区浮层按钮全部消失，页面不再注入任何脚本。

## 与上游的关系

- 选区一半是临时方案。内置 `dsh-message-quotes` 若要自带快捷键，正确做法是在它自己的 `apply()` 里 `ctx.shortcuts.register()` 一条命令，并让按钮和命令共用同一个「选区 → 文本」函数；文件预览这一半则更适合做进 Sidebar 的预览组件，而不是逐个爬 DOM。那时可以删掉这一半（命令 ID 是 `local.quote.add`，不会冲突）。
- 终端选区一半依赖 xterm 的实现细节：`.xterm` 上的 `copy` 事件处理器负责提供 `selectionText`，`.xterm-selection` 的高亮层提供位置矩形，清除高亮则通过终端屏幕组件的 React ref 取得 xterm 实例。这些都不是公开契约，DSH/xterm 升级后需要复查。
- 元素一半依赖 `data-sidebar-right-tab`、`tab` 右键菜单、`ctx.shortcuts`、`dshDesktop.browser` 的 `executeJavaScript`/`capturePage`、页面内 `contenteditable`，以及 `fileUpload.uploadImage` + `session.prompt` 的图片 receipt。这些不是公开契约，DSH 升级后需要复查。
- 网页文本引用依赖页面内注入的 `browserPageQuote` 胶囊、`window.getSelection()`、宿主侧的 `MutationObserver`/`dom-ready` 重注入，以及输入框的 `insertQuote(text, summary)`。这些也不是公开契约，DSH 升级后需要复查。
- 页面内草稿没有 `<user_input>` 包装，依赖 `domInfoRule` 的逐块匹配；旧消息规则 `userInputRule` 已收紧为旧格式，避免误吞新消息。
- 标签页右键的截图/引用整页两半仍依赖 `<webview>.capturePage`、`NativeImage.toDataURL` 以及 `ConversationController.createDrafts`（内置文件拖放使用的草稿附件工厂，不在 `IConversation` 接口里）。DSH 升级后若这些能力变化，截图动作会以「这个版本不支持图片附件」失败，需要复查。

## 测试

新 bundle 沿用原选区插件的无头测试方式：

```sh
node test/client.test.mjs
node test/picker.test.mjs
```

`client.test.mjs` 用最小 DOM shim 跑真实的 `client.js`，覆盖：一个模块/合并注册、网页选区归一化/摘要、终端选区文本提取/归一化/会话归属/选区清除、焦点离开终端后的可见选区回落、多元素交错 `<dom_info>` 规则、旧 `<user_input>` 兼容、draft 文本构建/转义、图片 receipt 发送、桌面元素命令与右键菜单、命令注册与默认键位、对话文本投影、代码预览行号、纯文本行号、绝对路径地址的会话回落、无选区、不可引用区域、会话缺失。

`picker.test.mjs` 用最小 DOM shim 直接执行 shipped 的页面内 `browserElementPicker` 和 `browserPageQuote`，覆盖：composer 初始化、prefill 恢复与序列化、连续点击、光标位置插入、拖动框选返回 capture rect、退出清理，以及网页选区胶囊的显示/点击/引用结果。真实页面里的渲染、输入法、`capturePage`、图片上传和页面导航仍需实机验证。

改默认键位后，别只跑 `test/client.test.mjs` —— 它不加载 DSH 的注册表规则。想复现真实校验，把安装里那份零依赖的协议模块复制出来跑一遍 `register()` 的循环：

```sh
cp "$DSH_INSTALL_DIR/node_modules/@deepseek-ai/dsh-client-shortcuts/lib/protocol.js" /tmp/verify/protocol.js
```

然后对每个 `runtime × platform` 调 `resolveShortcutDefault` → `normalizeBinding` → `isWebBindingAllowed`（仅 Web）→ `bindingIssue` → 与已有命令比 `overlappingBindings`。`Unsupported Web shortcut` 就是这一步能提前抓到的错。

## 许可证

MIT © Alen Hu，见 [LICENSE](LICENSE)。
