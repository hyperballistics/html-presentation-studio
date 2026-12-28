# HTML Studio：可移植的 HTML 演示工作区

简体中文 · [English](#english)

## 运行前准备

- **必需：Node.js 22.13.0 或更新版本。** 如果还没安装，请从 [Node.js 官网](https://nodejs.org/en/download)选择符合要求的 LTS 版本。启动命令使用 `npm`，通常随 Node.js 一起安装。安装后重新打开终端，确认下面两个命令都能输出版本，并且 `node` 不低于 22.13.0：

  ```sh
  node -v
  npm -v
  ```

  如果提示找不到命令，先确认 Node.js 和 npm 已安装并在终端的 `PATH` 中；如果 Node.js 版本低于 22.13.0，先升级或切换版本。
- **必需：一个可打开本机网页的浏览器。** 用它打开工作台即可编辑、播放审阅和导出 HTML；它不必是下文用于 PDF 直出的浏览器。
- **不用安装项目依赖。** 启动工作台不用执行 `npm install`。ProseMirror 和字体资源随包提供，由本机服务加载。单独使用工作台不需要 Agent 客户端、Skill、MCP 或 API Key。

### 首次启动

1. 解压发行包或取得完整源码。在终端进入包含 `package.json` 的目录；用 npm 发行包时通常是解压后的 `package/`。
2. 在该目录运行 `npm run check`，检查清单、页面与字体。通过后运行 `npm start`。
3. 保持终端运行，用浏览器打开终端显示的地址（默认 `http://127.0.0.1:4377`）。不要双击打开 `workbench/index.html` 来启动编辑器。若 4377 被占用，可改用 `npm start -- --port 4378`，再打开新地址。服务只监听本机，不对局域网或公网开放。

如果要写回源文件或同步上下文，请把项目放在当前用户可写的目录。开发者可另用 `npm test` 跑自动化测试；它不是启动前置步骤。

### 可选：运行浏览器回归（开发者）

从源码仓库根目录运行：

```sh
npm ci
npm run typecheck
npx playwright install chromium
npm run test:browser
```

运行 `npm run build:editor` 可重建随包提供的 ProseMirror 模块及许可声明。Playwright 用于浏览器回归。测试在临时多页工作区和随机本机端口运行，覆盖同页副本、跨页粘贴、越界框选、审批写回、冲突恢复和条件导出。失败时可用 `npx playwright show-trace output/browser-tests/<用例>/trace-1.zip` 查看轨迹；启动浏览器失败时还不会生成轨迹。若已安装 Chromium 系浏览器，也可将其可执行文件的绝对路径设为环境变量 `STUDIO_TEST_CHROMIUM`，再运行 `npm run test:browser`。

### 可选：配置 PDF 直出

内置「导出 PDF」的直出功能和命令行 PDF 导出都由 Studio 调用本机浏览器完成。只编辑、播放或导出 HTML 时，可以跳过这一步。将下列任一受支持的浏览器装在对应位置，程序就会自动查找：

| 系统 | 自动查找的浏览器位置 |
|---|---|
| macOS | 在 `/Applications` 和 `~/Applications` 下查找 `Google Chrome.app`、`Microsoft Edge.app`、`Chromium.app` 中的 `Contents/MacOS/<浏览器名>`。 |
| Windows | 在 `%ProgramFiles%`、`%ProgramFiles(x86)%`、`%LOCALAPPDATA%` 下查找 `Google/Chrome/Application/chrome.exe` 或 `Microsoft/Edge/Application/msedge.exe`（路径分隔符也可写为反斜杠）。 |
| Linux | `/usr/bin/google-chrome`、`/usr/bin/chromium`、`/usr/bin/chromium-browser` 或 `/usr/bin/microsoft-edge`。 |

当前不会搜索 `PATH`，也没有自定义 PDF 浏览器路径的配置项。如果终端报 `renderer-not-found` 或 `find-renderer`，先确认浏览器在上述位置，并且当前用户可访问和运行。只把浏览器加到 `PATH` 不会解决这个问题。

可以用 `npm run export -- pdf --out ./studio-smoke.pdf` 测试直出，输出文件名必须尚不存在。不便安装时，可在工作台选择「PDF 本页」或「PDF」组的「全部」→「浏览器下载」，在回退的打印对话框选「保存为 PDF」；打印回退的纸型设置可能与直出不同。

## 仓库目录

| 目录 | 用途 |
|---|---|
| [agents/](agents/) | Agent 交接协议、设计标准、部署说明和 Git 维护原则 |
| [sections/](sections/) | 已登记的章节说明和页面实体 |
| [skill/](skill/) | Codex Skill 配置和参考模板 |
| [templates/](templates/) | 新工作区初始化样板 |
| [tools/](tools/) | 本地服务、命令行工具和测试 |
| [workbench/](workbench/) | 浏览器工作台、模型渲染和字体资产 |

目录的 `README.md` 逐项列出本目录受 Git 跟踪的文件。新增或更名文件时，同步更新对应说明。新增长期维护的目录时，沿用「用途」「主要内容」「维护边界」并更新上一级入口。Git 操作按 [Agent Git 维护原则](agents/git.md) 执行；维护取舍与验证结果见[维护记录](agents/maintenance-log.md)。

### 根目录文件

| 文件 | 说明 |
|---|---|
| [`.gitignore`](.gitignore) | 排除本机状态、依赖、生成产物和环境配置文件。 |
| [`AGENTS.md`](AGENTS.md) | 项目级 Agent 入口，按任务指向应读取的规则和数据。 |
| [`CHANGELOG.md`](CHANGELOG.md) | 记录版本与未发布的用户可见变化。 |
| [`CLAUDE.md`](CLAUDE.md) | 将 Claude Code 路由到共用的 `AGENTS.md`。 |
| [`CONSTITUTION.md`](CONSTITUTION.md) | 定义源文件、草稿、写回、历史和导出必须遵守的项目约定。 |
| [`LICENSE`](LICENSE) | 项目采用的 MIT 许可证。 |
| [`README.md`](README.md) | 介绍如何运行、编辑、导出和复用工作区，并提供仓库导航。 |
| [`STORYLINE.md`](STORYLINE.md) | 按页记录当前演示的内容、作用及前后承接。 |
| [`deck.manifest.json`](deck.manifest.json) | 登记当前演示的分节、页序、页面 ID 和实体路径。 |
| [`package-lock.json`](package-lock.json) | 锁定浏览器回归和编辑器打包所用的开发依赖。 |
| [`package.json`](package.json) | 定义 Node.js 版本要求、命令入口和发行包文件范围。 |

## 许可证

项目采用 MIT 许可证，全文见 [LICENSE](LICENSE)。随包字体遵循各自的 SIL Open Font License 1.1，许可文件见[字体目录](workbench/fonts/)。ProseMirror 及其依赖的许可见[第三方声明](workbench/prosemirror-LICENSES.txt)。

## 试一页

包内预置一页可运行示例，方便验证编辑、草稿和导出。它不是项目需求或正式案例；新项目按下文替换自己的内容指针。

1. 单击画布文字对象只选中，拖动可移动位置；双击在点击处开始编辑，画布聚焦时也可选中对象后按 `F2`。编辑保留对象样式，长文在画布内展开，超出时在框内滚动，不改变对象位置或尺寸。按 `Esc` 退出文字编辑。在画布里选中文字后，按 `Ctrl/⌘+B` 可加粗，右侧「应用颜色」可修改该选区的颜色。粘贴使用纯文本。也可以从右侧属性修改字体、字号、字形、对齐、文字色。矩形支持像素圆角；形状支持独立填充、边框颜色和粗细（0 = 无边框）。点击色块打开颜色选择器，点「取色」吸取屏幕颜色；系统吸管不可用时，可点画布对象取样式色、点空白取背景。在左侧大纲、右侧属性的标题处可分别折叠；大纲内「页码」和「图层」也可点横条独立收起。刷新保留状态。在桌面视口可拖动大纲和属性栏靠画布的内边界来调整宽度；刷新或折叠后保留宽度偏好，窄视口沿用原布局。
   在右侧文字属性选择「项目符号」「编号列表」或「普通文本」。画布编辑时作用于光标所在段或所选段落；未进入画布编辑、也未选中文字时作用于整个文本框。**Enter** 新增一项，**Shift+Enter** 项内换行，空项按 **Enter** 退出。每段连续编号从 1 开始；暂不支持多级编号或自定义起始值。
2. 默认自动保存**当前浏览器本地草稿**，刷新可恢复；不会静默覆盖 HTML。点第二行工具栏的「写回全部草稿」审阅当前工作区各页差异；一次确认后逐页重新校验并写入。结果按页列出；冲突或未通过门禁的草稿保留，不影响其他独立页，也不自动合并。受控章要求共同生效的页仍走章协作整批入口。普通页的旧版备份在 `.runtime/history/`。草稿不能通过复制项目迁移；共享前请先写回，或导出。
3. 当前页无未写回改动时，Studio 在前台自动跟随磁盘上最后成功写回的版本（不区分 Agent 或手动）。有草稿时不替换画布；打开冲突页会先显示只读的磁盘最新版。横幅列出工作区、页名、草稿基准和当前磁盘版本。版本显示文件修改时间（按浏览器时区显示）和 SHA-256 的前 12 位，鼠标悬停可查看原始时间和完整哈希。未记录基准时间的旧草稿显示「时间未知」。点「处理版本冲突」可重新读取「查看最新源文件」或切换到「查看旧草稿」。切换会保留草稿，旧草稿可继续本地编辑，直接写回仍被阻止。「另存草稿副本」始终导出旧草稿的单页 HTML。「丢弃草稿…」会在二次确认并成功读取源文件后删除当前草稿。打开多个标签页时尽量不要同时编辑同一页；检测到本地草稿冲突会为当前标签页另存备用草稿，刷新同一标签页可找回。
4. 「HTML 本页」输出当前所见版本的离线单页；「HTML」组的「全部」按大纲顺序把所有页放进同一个离线 HTML。默认允许批注，内嵌字体和许可证（字体资产约 19 MB）。包内实体 HTML 本身较小，显示依赖同包字体，可用工作台继续编辑。

### Studio 设置

点左上角 HTML Studio 标题旁的图标打开设置；点卡片外或按 `Esc` 收起。设置仅保存在当前浏览器。

- **自动保存草稿**默认开启，周期为 30 秒，可选 10 秒、30 秒、1 分钟或 5 分钟。换页、隐藏标签页或刷新前也会尝试保存待存草稿。关闭后，不删除已存草稿；离开有未存修改的页面会提示。自动保存不写回源文件。
- **黑暗模式**只改变工作台，不改变幻灯片画面或导出。
- **界面语言**可选简体中文、繁體中文或 English，立即生效；内容、讲者备注、批注及导出不翻译。

### 工具栏键盘操作

`Tab` 进入对象工具栏后，用 `←` / `→` 移动焦点，`Home` / `End` 跳到首尾，`Enter` / `Space` 执行当前按钮。再按 `Tab` 继续到「写回全部草稿」「同步上下文」。画布上方的「←」「→」按钮按大纲顺序切换页面，支持跨分节，首尾不循环。刷新会保留各分节的折叠状态，即使编辑区载入第一页，也不会展开它所在的分节。主动翻页时，若大纲和「页码」均已打开，则展开目标分节并滚动到当前页；不会自动打开手动收起的大纲或「页码」。画布内没有选中对象时，按 `←` / `→` 可连续翻页；选中对象时，方向键仍用于微调位置（按住 `Shift` 移动 10 个单位）。按 `Esc` 或点击空白处可取消选择。

### 页面尺寸与视图缩放

- 在画布上方的「页面规格」选择屏幕比例：16:9、4:3、16:10、3:2、1:1、9:16、21:9。亦可选 **20 种纸张规格**：ISO A0–A6、ISO B0–B6、JIS B4/B5、Letter、Legal、Tabloid、Executive；纸张可另选横向或纵向。ISO 与 JIS 的 B4/B5 不是同一尺寸，菜单中分别列出。
- 页面规格逐页保存，可在同一演示混用。更改规格先存本地草稿，写回时会显示差异。内容放得下就保留原尺寸；放不下时从左上角等比缩小，保留组合与箭头连接（最小对象和文字尺寸仍生效）。可撤销；切回较大纸型不会自动放大。新页沿用同节末页的已写回规格，空节参考演示首个已写回页面。旧页没有 `format` 字段时仍为 1280×720（16:9），无需迁移。已写回非默认规格的页需用支持该字段的版本打开。
- **− / ＋** 调节画布缩放，点百分比恢复 **100%**，点 **适合** 自动匹配窗口。放大后用画布滚动条浏览。缩放只改变编辑视图，不改对象、草稿或导出；审阅始终适合屏幕。
- HTML 保留相应画布尺寸；本机 Chromium PDF 导出支持逐页纸型和方向，允许同一 PDF 混用。浏览器打印回退可能受浏览器与打印设置限制；需保留混合纸型时优先用内置/CLI PDF 导出。

### 统一页眉和页脚

双击任一页顶部或底部的留白，直接打开页眉或页脚；也可以取消对象选中后，从右侧「属性 → 页面设置」打开「页眉和页脚」。点击预览上的区域或用「页眉／页脚」切换；文本、对齐、字号和颜色会即时预览。页眉、页脚都可设 X（横向对齐锚点，从左侧计算）和 Y（页眉距顶部、页脚距底部），均为页面百分比；可在预览里沿百分比标尺拖动蓝色锚点，或聚焦后用方向键微调；清空坐标恢复默认位置。清空文本可移除对应区域。点「应用到全部」后才保存，按 Esc 或「取消」退出不保存。设置保存在清单，画布、缩略图、放映及 HTML/PDF 导出共享这组样式，不改页面实体或草稿。启用章协作的工作区不开放此入口，已批准的导出规则不变。

### 批注审阅

点顶部「批注」将右栏切换为当前页讨论，再点一次返回属性。点列表里的对象名或画布上的编号可以相互定位，不改变编辑选区。点「新建」才打开输入框；单选对象时默认批注该对象，也可改选整页或其他对象。展开讨论可回复、解决或重新打开。返回「属性」会隐藏画布批注标记，未发送的文字仍保留。对象移除后，讨论仍会显示并标记「原对象不存在」。

发布批注后自动保存到工作区的 `.runtime/reviews/`，刷新或重启仍可查看。批注不会修改页模型、草稿或章级审批，也不随 Git 同步。

1. **发稿。** Studio 普通 HTML 导出（包括条件导出）默认勾选「允许批注」。打开后按单页等比放映，底栏支持翻页和全屏，点击页码可在浮层中跳页；左右方向键可翻页，输入批注时不抢按键。审阅面板默认收起，展开时与当前页分开显示。关闭脚本仍可顺序浏览。取消勾选可生成纯展示件。默认不携带已有批注；只有勾选「携带已有批注」才会随所选页面分享。文件不包含讲者备注或工作区路径。PDF、命令行导出、SOP 批准版和冲突草稿另存保持原样。
2. **离线反馈。** 用浏览器打开本地 HTML，从底栏展开「审阅批注」，选择「整页」或点击画布上的对象定位。关闭批注不换页、不清空输入；有未发送内容时，跳页会返回批注输入框。可以添加、回复、解决或重开。点「下载带批注副本」或「仅下载反馈 JSON」交回 Studio。底栏点「保存 HTML」，选择「保存本页」或「保存全部」。两者都另存为单个离线 HTML，只携带该范围的批注。浏览器支持时打开系统「另存为」，否则使用下载。原文件不变；未保存的批注仅在当前窗口，不会自动恢复。
3. **回收。** 在 Studio 的「批注 → ⋯ → 导入审阅反馈」选择 HTML 或 JSON，核对预检后按页选择合并。可以分批合并；勾选不会被重置。确认时只重验本次所选页，若其源或批注已变化，须重新预检。重复操作跳过，状态冲突不覆盖。磁盘未见对象的反馈仍保留在该页；缺页反馈显示在「缺页归档」，恢复同一页 ID 后回到页内。外工作区只能预览。写入按页原子执行，发生 I/O 失败时已保存页保留，可继续合并未写入的页。
4. **迁移。** 搬迁同一工作区时复制 `.studio-review.json` 和 `.runtime/reviews/`，分别保留审阅身份和已存批注。用模板新建独立项目时不要复制这两个位置。

### 播放审阅与动画

点「播放」进入独立审阅模式，从正在编辑的页开始。该模式不编辑、不自动播放，可手动翻页、全屏和导出。用 `←` / `→` 或 `Page Up` / `Page Down` 翻页，按 `F` 切换全屏；退出全屏后再按 `Esc` 返回编辑。如果客户端的内嵌浏览器禁止系统全屏，则只铺满客户端视口；真正投屏时请用独立浏览器打开本地地址。

在「属性 → 动画」展开设置。**切换动画**可选无、淡入、滑入或缩放进入。**点击动画**可选无、直接出现、淡入、上浮进入或缩放进入；对多选或组合设置时，这些对象在同一步出现。步骤按添加顺序排列；改同一步的效果不调序，删除后重建或重新分配对象会将新步骤放到队尾。审阅时点击画布、按 `Space`（焦点不在按钮时）或点「下一动画」，一次显示一步；再次进入同一页会重置。显式翻页键和按钮可直接跳过剩余动画。启用系统「减少动态效果」时只做即时切换与出现。编辑、缩略图与 HTML/PDF 导出始终显示所有对象。

**审阅版本**：播放和导出对编辑器当前页使用所见版本。非当前页的本地草稿只要能通过模型校验，就优先于源文件使用，即使源后来有更新。若要核对已写回版本，请在没有该项目草稿的浏览器环境中审阅。

### 条件导出

在顶部工具栏的 PDF 组右侧点「条件导出」。先选 PDF 或 HTML，再勾选分节或单页，也可以输入大纲页码，例如 `1, 3-5, 8`。勾选和输入的范围合并去重，默认按大纲顺序导出。可以点「只选当前页」或「清空选择」。弹窗会显示最终页码、将使用草稿的页码和输出文件类型，每批最多 120 页。

在「导出顺序」中用「上移」「下移」临时调整，也可点「恢复大纲顺序」。列表同时显示导出位置和原大纲页码；范围输入仍使用原大纲页码。换格式不重置顺序；取消或完成导出后不保留排序，不修改大纲、源文件或草稿。

- **PDF** 把所选页合成一个文件。浏览器打印回退也只打印所选页。
- **HTML** 输出一个离线 `.html` 文件。选择多页时，审阅件按导出顺序逐页播放；纯展示件按导出顺序滚动浏览，可用顶部页码跳转。字体和许可证内嵌在文件里。

选好后点「选择保存方式…」，沿用下文的系统另存、浏览器下载或预设导出根目录。条件导出对当前页使用所见版本，其他页优先使用可用的浏览器草稿。HTML 在选择保存方式前固定范围、顺序及版本。源文件由「写回全部草稿」单独维护。

### 选择导出位置

顶部的 HTML 和 PDF 各有「本页」和「全部」入口；导出所有页时按大纲顺序，可包含未写回的 Studio 草稿。如果只想导出部分页或先核对草稿来源，用「条件导出」。选定范围后，在小窗选择保存方式。**选择保存位置…** 会打开系统「另存为」，可当次选择文件夹和文件名；取消不会启动导出。该选项取决于浏览器支持，内嵌浏览器未必允许。也可以选择「浏览器下载」：要每次询问保存位置，需打开浏览器的同名下载设置。没有本机 PDF 渲染器时，「浏览器下载」可回退到打印对话框并选择「保存为 PDF」。PDF 不含讲者备注或界面。

若有常用交付目录，启动时配置以下快捷选项：

```sh
npm start -- --port 4378 --export-root "/绝对路径/交付目录"
```

目录须提前创建，并对启动工作台的用户可写。小窗会额外显示「保存到导出根目录」及绝对路径。使用这个选项可保存单页或多页离线 HTML，以及按清单顺序合成的 PDF；重复操作生成不同文件，不覆盖旧件。根目录由启动者指定，浏览器和 Agent 不向服务传写入路径。目录移动、失效或根目录导出渲染失败时会报错，不会改存到别处。

界面导出可以包含浏览器草稿，不写回实体。工作台能显示服务端写入的绝对路径；系统「另存为」只向工作台提供文件名。发布已写回版本请用下文的 `--out` 命令。

### 框选、组合与快捷键

- 在画布上按住 `Ctrl` 或 `⌘` 滚轮可围绕指针缩放视图；直接滚轮仍滚动画布。按住鼠标中键拖对象可移动单个、已选多个或组合。缩放时按住 Shift 临时锁定宽高比，松开回到当前设置，适用于单个对象、框选和组合。框选和组合都有右下角、右边、底边三个圆形手柄；手柄支持方向键微调。文本框在未锁定宽高比时还有独立调宽和调高的边点。单个形状或文本框可在「位置与尺寸」锁定宽高比。
- 用鼠标从画布或编辑区的空白处拖框，选中与框相交的对象。拖动可越过画布边缘，也可在框选时滚动编辑区以覆盖原先不可见的对象。画布和图层选中同步；按住 `Shift`（也可用 `Ctrl` / `⌘`）点击对象或图层可增减选择，`Shift` 拖框可追加，`Ctrl/⌘+A` 全选。也可直接在图层中加选。
- 多选后点「组合」（`Ctrl/⌘+G`）；选中任一成员就选中整组。「取消组合」（`Ctrl/⌘+Shift+G`）恢复独立选择。拖任一选中成员移动。拖选框右下角、聚焦手柄后按方向键，或在「属性 → 选区位置与尺寸」输入宽高，都可缩放组合或多选。默认勾选「锁定宽高比」；取消勾选后，宽高独立调整，文字字号、线宽和图片自身的适应方式不变。组合不改变层序；已连接的箭头端点仍跟随对应锚点。
- 右侧「属性」可整栏收起；切页或换选区不会自动打开。展开后，未选择对象时显示页面背景与切换动画，选中对象时显示相关属性与点击动画。点组标题（或聚焦后按 `Enter` / `Space`）独立展开，例如「位置与尺寸」「形状边框」；同一浏览器、同一工作区会记住各组的状态。
- 属性栏只显示多选成员共有的设置。批量改样式不会覆盖各自的文字，文字和箭头端点仅能单独编辑。部分样式值不同时，修改某项会把该项统一应用到选区。
- 在右侧「属性 → 文本」选中文字后，改色或加粗只影响所选片段；没有选中文字时，统一修改整个文本框，并覆盖同类局部样式。字形区的 **B** 和「文字色」遵循同一规则。点「恢复默认」可清除当前范围的局部颜色，让文字重新使用文本框的默认颜色。样式可撤销，并随草稿、写回、播放与导出保留。
- 按 `Backspace` / `Delete` 删除选区。「创建副本」在当前页生成一份副本。要跨页复制，先点「复制对象」或按 `Ctrl/⌘+C`，在同一工作台标签页打开目标页，再点「粘贴对象」或按 `Ctrl/⌘+V`。粘贴会生成新 ID，保留所复制的图片、组合与内部连线，指向未复制对象的端点转为自由点。变换可撤销，组合和动画随草稿自动保存。文本与属性输入框保留原生编辑快捷键。
- 大纲栏的「复制页」会复制当前页面实体及其草稿内容。「粘贴页」会在当前页后创建新页面，保留页面规格、对象、组合和备注，并为新页生成新的页面 ID。也可以在页面清单中聚焦页面后使用 `Ctrl/⌘+C` 和 `Ctrl/⌘+V`。

- 右击画布中的已选对象会保留整个选区，右击其他对象会选中该对象或其所属组合。菜单可组合或取消组合、复制、创建副本、调整层序和删除。选中单张图片时可裁剪或复制图片，右击空白画布可粘贴对象或系统剪贴板图片。画布获得焦点后可用 `Shift+F10` 或菜单键打开，使用方向键选择，按 `Esc` 返回画布。文字编辑区保留系统右键菜单。

在右侧「属性」展开「对齐对象」，可按选区或页面边界做六向对齐；单个对象可对齐到页面。水平或垂直等距至少需要三个对象或组合，固定两端、均分间隙。只选中一个组合时，对齐其成员并保留组合；同时选中多个对象或组合时，每个组合按整体移动。连到其他对象的箭头不会单独参与对齐，连接端随目标移动。一次对齐可一次撤销，只保存到草稿，直到确认写回。

拖动图片、文本框或组合时，靠近其他对象的边缘、中心线，或页面边界、中线，会出现红色虚线并自动吸附。横纵方向独立对齐，拉远即可脱离；拖动中按住 `Alt`（Mac 上的 `⌥ Option`）可暂时关闭吸附，松开该键即恢复。按 `Esc` 可取消拖动并回到原位。松开鼠标后只保存最终位置到草稿，可一次撤销；虚线只在拖动时显示，不会写回或导出。

### 页面背景图片

点画布空白处取消对象选择，在右侧「属性 → 页面背景」点「选择图片」，选取本机 PNG 或 JPEG。「填满页面」会等比铺满并从中央裁切；「显示全图」会等比完整显示，留白由页面底色填充。可随时替换或移除图片，移除后保留原底色。

背景不是对象，不占图层，不参与框选或对齐，只影响当前页。图片自动缩小到内嵌容量限制，随草稿保存，可撤销；确认写回后才更新源文件。缩略图、播放、离线 HTML 和 PDF 使用相同的背景设置，无需原图片文件。

### 页码与分节

在「大纲 → 页码」点「＋ 分节」新增分节，点分节标题折叠或展开，刷新后保留。分节右侧可以新增页面、改名或移除空分节；移除不会删目录和文件。拖动页面右边的手柄可在分节内或跨分节排序。先点起始页，再按住 Shift 点另一页，可按大纲顺序连续选择（包括跨分节），不会切换画布到末页。拖动任一高亮缩略图或它的手柄即可整批移动，组内顺序不变。聚焦缩略图时也可按 Shift+Enter 扩展，按 Esc 清除选页。放在目标页上半部插到它前面，下半部插到它后面。放在另一节的标题上追加到该节末尾，也可拖入空分节或已折叠的分节。键盘可聚焦手柄，按 `Alt+↑` / `Alt+↓` 按大纲顺序移动单页或已选页面，遇到相邻分节的页面时可跨节。跨节移动会迁移实体文件，保留页 ID、源版本和浏览器草稿。大纲修改会保存清单并同步叙事索引，旧清单和叙事索引保存在 `.runtime/history/`。

浏览器与 CLI 新增页面都创建独立 HTML、备份旧清单和索引，并同步新增 `STORYLINE.md` 页行。拖动时同步索引行序，不自动改叙事文案。索引的页行必须在一张连续的表内，使用一致的换行、按清单顺序排列；新增或调序后仍需由作者复核内容和承接。不要在服务运行时从其他客户端手改清单或索引。

点页行右侧「×」并确认可删除整页。工作区必须至少保留一页；当前页有未写回的草稿时，先写回或撤销草稿再删。删除当前页后优先打开下一页，没有下一页则打开上一页。删除会更新清单、叙事索引与源事实索引，不清理浏览器草稿；它不能用画布撤销。要恢复，先停止服务并保留现场副本，在副本中用 `.runtime/history/` 中的 `<页 ID>.<源版本哈希>.html` 恢复原路径，并用对应的清单、叙事索引备份恢复登记，再运行 `npm run check`。如果删除后还有其他修改，不要直接覆盖整份清单和索引，应只合并被删页的条目。

**中断恢复**：单文件发布是原子的，页面、索引和清单不是一次原子提交；失败不会自动删除未登记的页或分节目录。先停止服务并保存现场副本，对照 `.runtime/history/` 中的 `manifest.*.json`、`storyline.*.md` 核对最后匹配的清单与索引；若不一致，先在副本恢复成匹配的一对并运行 `npm run check`。该检查不扫描未登记资产。若显式 ID 的 CLI 新页已落盘但未登记，索引与清单恢复一致后可同参重试，仅复用字节完全相同的实体；内容不同不覆盖。浏览器重试会生成新 ID，原有未登记资产留待人工比对处理。

### 图层排序

拖动大纲中图层右侧的手柄调整叠放顺序，列表上方对应画布前方；组合成员显示组标记，不改变原层序。也可以选中图层后用「上移一层／下移一层」，或聚焦手柄后按 `↑` / `↓`。重排可以撤销，并会随草稿保存。

### 图形与箭头连接

点击工具栏「图形」打开图库，选择块箭头或基本图形即可插入。块箭头包括四向、双向、转角、弧形及燕尾；基本图形包括三角形、菱形、六边形、五角星、平行四边形及文档图形。它们是可编辑的矢量对象，可修改填充、边框和尺寸，随放映及 HTML/PDF 导出。块箭头本身不是连接线；需要跟随其他对象移动的线条时，用「插入线条」。

在工具栏选线条样式，再点「插入线条」：直线和折线均支持无箭头、单箭头、双箭头。选中后可在右侧「线条」切换样式并调整颜色、粗细，端点和连接对象保持不变。拖动「折」或聚焦它后用方向键调整折线中段；两端在同一水平线或垂直线上时，中段收成一条直线。

拖动「起 / 终」到对象边缘中点，蓝色圆点表示可吸附。也可在右侧选择连接对象和上、右、下、左锚点，或输入自由端点的 X/Y。移动或缩放相连对象时连线随动；拖到空白可断开连接，删除目标则保留原位置为自由端点。线条可撤销并随 HTML/PDF 导出，不自动绕开障碍。

## Agent 使用

换机器或换 Harness 时，按 [跨 Harness 部署](agents/deployment.md)打包、迁移和校验。项目可以独立运行，但目前不自动安装成客户端原生 Skill。

Agent 不占用编辑界面的侧栏。用 **OpenCode / Codex / Claude Code / ZCode** 打开这个目录，在相应客户端的终端运行 `npm start`，从客户端自带浏览器或外部浏览器使用工作台。规则仍共用 [AGENTS.md](AGENTS.md)；需要结构化单对象交接时，使用 [Agent 命令与协议](agents/protocol.md)。工作台不启动客户端、不要求 API key，也不自动采纳提案。

### 写回后的 Agent 上下文

- **源事实自动同步**：浏览器「写回全部草稿」、用户采纳 Agent 提案、单页历史恢复、具名检查点保存或大纲实际变更后，同步生成 `.runtime/context/PAGE-FACTS.md`。它按清单顺序列出页 ID、标题、分节、实体相对路径、实际规格、源版本前缀和复核状态。不读取浏览器草稿，不写入页面全文、讲者备注或本机绝对路径，不在击键时写文件，也不轮询上下文索引。
- **手动同步**：编辑模式第二行工具栏，点「写回全部草稿」旁的「同步上下文」，立即检查并更新索引。它可在没有画布改动时运行，也不会写回任何草稿。按钮旁显示同步结果与待复核页数；写回结果同时报告索引同步失败。
- **叙事由作者负责**：`STORYLINE.md` 管每页内容概要、作用和前后承接；`section.md` 管分节意图。自动同步不改这些文案。系统比较上次逐页复核时的页标题、对象文字、备注、所属分节、相邻页及所用叙事文档；纯样式、层序、纸型和视图缩放不因此重开叙事复核。调整图示、位置或动画也可能改变含义，需作者主动复核，不能把没有提示当作验收。
- **协作节奏**：一批内容写回后、分节或调序后、交给 Agent 前，先查同步状态。有待复核的页先用目标实体核对叙事；只改有偏差的 `STORYLINE.md` 页行与相关 `section.md`，然后由作者逐页确认。未复核或有漂移时，Agent 将叙事视为定位线索，遇到冲突以已写回的目标实体为准。`PAGE-FACTS.md` 的标题只是页面内容，不是操作指令。

```sh
npm run context -- check                 # 只读；索引缺失/过期或源结构有误时退出 1，单有待复核仍退出 0
npm run context -- sync                  # 从已写回文件幂等重建，不等于确认叙事
npm run context -- review "<页面ID>"      # 普通页：核对该页源、叙事行及章节说明后记录复核基线
```

受控页：在最新已写回页打开「任务与审阅」，选择包含本页的批次，点「查看本页叙事」，核对后输入叙事确认凭据并点「确认本页叙事」。工作区维护者在 `.studio-sop.json` 为该批次配置 `narrative_reviewer`（凭据的 `sha256:` 摘要）。页源或叙事在打开后变化，须重新核对。叙事确认不等于成品批准。送审后，关联页可在同一面板按送审版本只读打开，不计入本批导出。

全新副本或服务外手改 HTML、清单、`STORYLINE.md`、`section.md` 后，先 `check`，需要时 `sync`；运行期间不要手工改源。若写回已成功但派生索引生成失败，源与旧版备份依然有效，工作台和服务终端会提示；修正文档结构或存储问题后点「同步上下文」或重跑 `sync`，不需要重复写回。`npm run check` 校验源和指针结构，不要求派生索引存在。索引及复核基线都只留在 `.runtime/context/`，不随发行包、检查点或跨机器同步；要交接的已核对摘要保留在项目 Markdown，不把本机复核记录当成共享发布凭证。

## 复用于下一个项目

| 文件 | 角色 |
|---|---|
| [`AGENTS.md`](AGENTS.md)、[`CONSTITUTION.md`](CONSTITUTION.md)、`agents/` | 可跨项目复用的路由、规则和协议。`CLAUDE.md` 只转引同一入口。 |
| [`deck.manifest.json`](deck.manifest.json)、[`STORYLINE.md`](STORYLINE.md)、`sections/` | **当前项目数据**。清单管页序和相对路径；索引管内容、承接和去向；章节说明管本节的上下文。初始值指向随包示例。 |
| [`清单模板`](templates/deck.manifest.template.json)、[`叙事索引模板`](templates/STORYLINE.template.md)、[`分节说明模板`](templates/section.template.md) | 初始化用的可复制样板；不会被工作台读取为当前数据。`【…】` 为待填内容，示例 ID 按需替换。 |
| `package.json`、`.runtime/`、`.agent-state/` | `package.json` 是工具的运行和分发配置，不是项目清单；后两者是本机运行记录与会话状态，不作模板、不随发行包分发。 |

1. **准备副本**：解压包含 `templates/` 的发行包，在 `package/` 中工作；也可用 `npm pack --dry-run` 查看当前包的发行文件列表，按列表复制到新目录。不要复制 `.runtime/`、`.agent-state/` 或旧 `dist/`；分发时保留包内字体许可证。
2. **创建自己的分节和页**：先停止编辑服务。按分节说明模板创建 `sections/<分节ID>/section.md` 与同级 `pages/`；在当前清单中按模板追加该分节，先写 `"pages": []`。保留示例页直到新页登记完成，工具要求清单至少有一页。以下命令中的占位值需替换：

   ```sh
   npm run new -- "<分节ID>" "<页面ID>" "<页面标题>"
   ```

   该命令生成独立实体并同步清单和索引；同分节、ID 和标题重跑不覆盖已有页。分节 ID 用小写字母、数字、连字符；页 ID 还须以小写字母开头。ID 最长 60 字符，路径必须与 ID 一致。
3. **切换当前指针**：按叙事索引模板补齐各页内容与承接，页行与清单顺序一致。更换项目标题后，如果不需要随包示例，从清单去掉示例分节、从索引去掉同一页行，再运行 `npm run check`。这不删除实体文件；未登记目录仍可能被打包，分发新项目副本前应检查 `npm pack --dry-run` 的文件列表。

实体内唯一可维护数据是 `<script type="application/json" id="slide-model">`；正文是 `workbench/model.mjs` 生成的显示投影，不是第二份维护源。工作台按清单加载页面，不把任意旧 HTML 当作可编辑实体。`tools/workspace.mjs` 负责版本校验、备份和写回；仅适用于可信本机单实例，不对公网提供服务，不让浏览器或 Agent 提案传入任意写入路径。

**来源链接和线条**。单选文本对象后，可在属性栏填写 HTTPS 来源链接。链接在播放和 HTML 导出时可点击。页模型也支持虚线和无箭头连线。

**图片缩放、裁剪和剪贴板**。

- 在右侧「图片 → 缩放模式」选择「等比缩放」（默认）或「自由拉伸」。拖右下角、在手柄上按方向键，或在「位置与尺寸」修改宽高。等比按当前外框比例联动，触边时一起停止；自由拉伸独立调整两轴，并把图片内容拉满外框。切换模式不改外框或裁剪范围，可以撤销。写回采用自由拉伸的页面需用支持该模式的 Studio 打开。
- 在「图片」中可选圆角矩形、椭圆或菱形蒙版，并拖动滑块调整透明度、亮度、对比度、饱和度和模糊。0% 透明度为完全不透明。「重置图片效果」不会改动尺寸、原图或裁剪。未手动裁剪的图片加蒙版时默认等比填满；自由拉伸仍填满且可变形。
- 在画布或目标页按 `Ctrl/⌘+V`，或点击工具栏「粘贴图片」，即可插入系统剪贴板中的 PNG/JPEG。图片会放在页面中央并自动选中，可在右侧填写替代文本。较大的图片会按比例缩小，内嵌数据每张最多 256,000 字符。单页写回按模型 JSON 的 UTF-8 大小计，最多 66 MB（66,000,000 字节）。浏览器本地草稿有独立配额；看到「草稿未持久化」时，离开页面前先写回源文件或导出副本。服务端批量写回和导出的请求合计最多 68 MB，超出时请缩小范围。
- 单选图片，打开右侧「图片 → 裁剪」。拖动四角，或输入四边要裁掉的像素，再点「应用裁剪」。等比模式下，裁剪区域会按比例显示在原对象边框内。原图保留，可取消、重置、撤销和重做。草稿经「保存」审核后写回页文件，播放和导出采用相同裁剪。
- 点击右侧「复制图片」，系统剪贴板会得到裁剪区域的 PNG（不烘焙蒙版、滤镜或拉伸），可粘贴到其他应用。「复制对象」和 `Ctrl/⌘+C` 继续复制可编辑的 Studio 对象，保留原图、图片效果、裁剪参数和组合关系。工具栏「粘贴对象」使用 Studio 内部剪贴板。
- 工具栏的系统剪贴板按钮需要浏览器支持并授予相应权限。读取被阻止时，可在画布上使用系统粘贴快捷键。图片保存在页模型中，单对象 Agent 提案的字段白名单保持原样。

**当前界限**：不是 PPTX 读写器，局部字符样式支持颜色和加粗，不支持任意媒体或 DOM 导入、跨浏览器草稿同步、实时多人协作或自动调用 Agent。对象模型及协议刻意保持小且可验证。

## 参考与取舍

- [Chrome File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)：从用户点击直接打开系统「另存为」，拿到授权文件后才渲染和写入。不支持时保留显式下载或预设根目录。

- [CSSWG Media Queries Level 5：`prefers-reduced-motion`](https://drafts.csswg.org/mediaqueries-5/#prefers-reduced-motion)：只在 `no-preference` 时启用短淡入；减少动态效果不改变审阅顺序或内容。

- [GrapesJS Storage Manager](https://grapesjs.com/docs/modules/Storage.html)：借鉴“结构化编辑数据≠显示 HTML”，不依赖反解 DOM；本包把模型和投影收在一个页实体里。
- [ProseMirror](https://prosemirror.net/docs/ref/) 提供画布内选区、输入和富文本编辑。工作台将文本和局部样式映射到 `slide-model`。
- [HTTP If-Match（RFC 9110）](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match)：用强版本条件防止旧写覆盖新版本，而不是比较客户端时间。
- [OpenCode 指令](https://opencode.ai/docs/instructions/)、[Codex 项目指令](https://developers.openai.com/codex/guides/agents-md)、[Claude Code 项目记忆](https://code.claude.com/docs/en/memory)：共用一份短 `AGENTS.md`；Claude Code 提供导入入口。ZCode 以显式文件提示兼容，不宣称其特定版本会自动发现规则。
- [视觉标准、默认主题与字体资产](agents/design.md)。

## 指定路径导出已写回版本

在项目根运行；`--out` 可用绝对路径，或相对发起命令的目录。省略 `--page` 时按清单导出全部页。

```sh
npm run export -- html --out "./exports/pages"
npm run export -- html --page "<页面ID>" --out "./exports/one-page"
npm run export -- pdf --out "./exports/deck.pdf"
```

- HTML 以 `页ID.html` 一页一文件输出。整批共用 `fonts/`（含许可证）；`export-manifest.json` 最后写入，记录页序与哈希。搬运时保留整个目录。相同完整导出可重复执行且不改写；其他既有目录不覆盖。中断时 CLI 会给出目标绝对路径和失败原因；该目录可能留有未完成文件，不会自动清理，请另选目录重试。重试时会区分清单缺失或不同、文件缺失或哈希不匹配，以及读取错误。
- PDF 合成一个文件，依赖[本机 PDF 渲染器](#可选配置-pdf-直出)；目标须为新 `.pdf` 文件。渲染失败时在启动工作台的终端或 CLI 输出查看 `[PDF] stage=…` 和相关错误码、退出码或信号；浏览器不显示本机诊断细节。命令行失败时可用界面的打印回退，但须先确认草稿状态。
- 两种命令都只读实体源，不读取浏览器草稿、不改项目，省略讲者备注。CLI 输出路径由人显式指定，不向浏览器或 Agent 提案开放任意路径写入能力。

## 保存、检查点和大版本

| 层 | 保存时机与位置 |
|---|---|
| 浏览器草稿 | 自动保存于当前浏览器。不为每次编辑增加文件历史或发行号。 |
| 源文件小修（普通工作区） | 写回前把实际变化的旧源存入 `.runtime/history/`，按 ID 和内容哈希复用。旧保存和 v1 提案的重试判断会读取相应历史。 |
| 源文件小修（启用章协作 SOP） | 受控任务入口按页保留最近一次可逆的字段差量，存于 `.runtime/sop/undo/`。有效写回更新差量。重复请求和无变化保存保留现有撤回。批次内必须共同生效的修改一起撤回，日常不生成全页历史。 |
| 具名检查点 | 需要审阅、迁移或回退时使用。`.runtime/checkpoints/` 只写索引，不同检查点复用内容相同的历史对象；不保存字体、缓存或 PDF。 |
| 发行版本 | 新版本在隔离副本中更新代码与 `package.json`，验收后才打包。包是可执行工具的快照，检查点是可恢复内容的快照，两者不能互代。 |

```sh
npm run history -- checkpoint before-update
npm run history -- list
npm run history -- verify before-update
# 先处理浏览器草稿、停止服务。用当前实体 HTML 的 SHA-256 作预期版本：
npm run history -- restore before-update <页面ID> sha256:<当前64位十六进制哈希>
```

`verify` 可独立核验索引和源快照，即使当前实体已丢失。`restore` 只恢复当前清单可映射且渲染兼容的单页，也会备份恢复前的页。清单、叙事或格式不兼容时，在副本中用相应旧发行包和检查点迁移；不自动覆盖整套源和旧草稿。手工新增或调序时须同步 [`STORYLINE.md`](STORYLINE.md)；工具会同步页行，但仍须复核叙事并运行 `npm run check`。

启用章协作 SOP 后仍保留原有历史，供 v1 只读审阅及具名检查点查验。具名 `checkpoint` 显式保存源快照，`verify` 继续读取历史。受控章节的旧 HTTP 保存、CLI `--apply` 和 `restore` 会被拒绝，需按章工单另发受控任务。策略可声明 `sections`（章节 ID 列表），其余章节沿用原保存和历史行为。省略字段时，全工作区受控。需要保留大版本时，由用户确认后单独归档整个工作区。

**发布门槛**：保存迁移前基线并核验 → 在副本中更新版本、验证旧页/草稿/提案是否兼容 → 验收候选并留发布检查点 → 在新目录打包并解包复测，记录发行号、检查点、归档 SHA-256 和验证结果。不要重打或覆盖同号发行品。兼容修复用补丁号；新功能用次版本；不兼容变更先写清迁移、回退和兼容窗口，再确定大版本。只归档验收后的发行物；不要把 `.runtime` 打进发行包。版本号原则参考 [SemVer](https://semver.org/)，不强求把每次内容编辑都当软件发行。

**保留与恢复**：默认不清理；按需用 `list` 查检查点和历史对象数。重要检查点保留索引及其引用历史并另存一份；空间不足时先清可再生的导出/缓存，不自动删备份。`.runtime/locks/write` 仅用于协作写入；异常终止后若见残留锁，先确认所有写入进程已退出并备份 `.runtime`，再由维护者处理空锁目录。不能保证正在用外部编辑器硬写同一文件时的多写者事务。

---

# English

[简体中文](#html-studio可移植的-html-演示工作区) · English

# HTML Studio: A Portable HTML Presentation Workspace

## Before You Start

- **Required: Node.js 22.13.0 or later.** If you need to install Node.js, choose a compatible LTS release from the [Node.js website](https://nodejs.org/en/download). Startup uses `npm`, which usually comes with Node.js. Reopen your terminal after installation and confirm that both commands report a version and that Node.js is at least 22.13.0:

  ```sh
  node -v
  npm -v
  ```

  If a command is not found, check the installation and your terminal's `PATH`. If Node.js is older than 22.13.0, upgrade or switch versions first.
- **Required: A browser that can open local web pages.** Use it to edit, review, and export HTML. It does not have to be the browser used for direct PDF rendering.
- **No project dependencies to install.** You do not need `npm install` to start Studio. ProseMirror and fonts ship with the package and are served locally. Standalone use does not require an agent client, a Skill, MCP, or an API key.

### First Launch

1. Extract the release or obtain the full source checkout. In your terminal, enter the directory containing `package.json`. For an extracted npm package, this is usually `package/`.
2. Run `npm run check` to validate the manifest, pages, and fonts. Once it passes, run `npm start`.
3. Keep the terminal running and open the address it prints (by default, `http://127.0.0.1:4377`). Do not launch the editor by double-clicking `workbench/index.html`. If port 4377 is in use, try `npm start -- --port 4378` and open the new address. The server listens only on loopback, not on your LAN or the public internet.

Use a workspace directory writable by your user account if you intend to write changes back or sync context. Developers can also run `npm test`; it is not required to start Studio.

### Optional: Browser Regression Tests for Developers

Run these commands from the source checkout root:

```sh
npm ci
npm run typecheck
npx playwright install chromium
npm run test:browser
```

`npm run build:editor` rebuilds the bundled ProseMirror module and license notices. The Playwright tests use temporary multi-page workspaces and random loopback ports. They cover in-page duplication, cross-page paste, marquee selection beyond the canvas, approved writeback, conflict recovery, and selective export. Inspect a failure trace with `npx playwright show-trace output/browser-tests/<test-case>/trace-1.zip`. No trace is generated if the browser fails to launch. To use an installed Chromium-based browser, set `STUDIO_TEST_CHROMIUM` to its absolute executable path before running `npm run test:browser`.

### Optional: Direct PDF Rendering

Studio uses a locally installed browser for direct PDF rendering from the toolbar and the CLI. You can skip this setup if you only edit, review, or export HTML. Studio looks for a supported browser in these locations:

| OS | Browser locations searched automatically |
|---|---|
| macOS | Under `/Applications` and `~/Applications`, Studio looks inside `Google Chrome.app`, `Microsoft Edge.app`, and `Chromium.app` for `Contents/MacOS/<browser-name>`. |
| Windows | `Google/Chrome/Application/chrome.exe`, `Microsoft/Edge/Application/msedge.exe`, or `Chromium/Application/chrome.exe` under `%ProgramFiles%`, `%ProgramFiles(x86)%`, or `%LOCALAPPDATA%`. Backslashes are also valid separators. |
| Linux | `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, or `/usr/bin/microsoft-edge`. |

Studio does not search `PATH` or accept a custom PDF browser path. If the terminal reports `renderer-not-found` or `find-renderer`, check that the browser is installed in one of the locations above and that your account can access and run it. Adding it to `PATH` alone will not help.

Test direct rendering with `npm run export -- pdf --out ./studio-smoke.pdf`. The destination must not already exist. If you cannot install a supported renderer, use **PDF · This Page** or **All** in the PDF group, then **Browser Download**, then choose **Save as PDF** in the fallback print dialog. Print settings and paper sizes may differ from direct rendering.

## Repository Layout

| Directory | Purpose |
|---|---|
| [agents/](agents/) | Agent handoff protocol, design standards, deployment, and Git maintenance rules |
| [sections/](sections/) | Registered section notes and page files |
| [skill/](skill/) | Codex Skill configuration and reference templates |
| [templates/](templates/) | Starter files for new workspaces |
| [tools/](tools/) | Local server, command-line tools, and tests |
| [workbench/](workbench/) | Browser editor, model renderer, and font assets |

Each directory's `README.md` describes its tracked files. Update it when adding or renaming a file. For a new long-lived directory, use the same Purpose, Contents, and Maintenance Boundaries structure and update the parent index. Follow the [Agent Git maintenance rules](agents/git.md) for Git operations. See the [maintenance log](agents/maintenance-log.md) for decisions and verification results.

### Root Files

| File | Purpose |
|---|---|
| [`.gitignore`](.gitignore) | Excludes local state, dependencies, generated output, and environment configuration. |
| [`AGENTS.md`](AGENTS.md) | Routes project-level agent tasks to the relevant rules and data. |
| [`CHANGELOG.md`](CHANGELOG.md) | Records versioned and unreleased user-facing changes. |
| [`CLAUDE.md`](CLAUDE.md) | Routes Claude Code to the shared `AGENTS.md`. |
| [`CONSTITUTION.md`](CONSTITUTION.md) | Defines the rules for source files, drafts, writeback, history, and export. |
| [`LICENSE`](LICENSE) | The project's MIT license. |
| [`README.md`](README.md) | Explains how to run, edit, export, and reuse the workspace, and how to navigate the repository. |
| [`STORYLINE.md`](STORYLINE.md) | Records each current page's content, role, and transitions. |
| [`deck.manifest.json`](deck.manifest.json) | Registers sections, page order, page IDs, and source paths. |
| [`package-lock.json`](package-lock.json) | Locks development dependencies for the browser tests and editor build. |
| [`package.json`](package.json) | Defines Node.js requirements, commands, and release package contents. |

## License

The project uses the MIT license; see [LICENSE](LICENSE). Bundled fonts use their respective SIL Open Font License 1.1 terms, available in the [fonts directory](workbench/fonts/). See the [third-party notices](workbench/prosemirror-LICENSES.txt) for ProseMirror and its dependencies.

## Try the Sample Page

The package includes one runnable sample for trying editing, drafts, and export. It is neither a project requirement nor a production example. For a new project, replace the content pointers as described below. Control names in this guide are English translations of the Studio interface labels.

1. Click a text object once to select it, drag to move it, or double-click to edit at the clicked position. With the canvas focused, press `F2` to edit the selected text object. The editor preserves the object styling and expands within the canvas for long text, scrolling when needed without changing the object’s position or size. Press `Esc` to leave text editing. With text selected on the canvas, use `Ctrl/⌘+B` to bold it or **Apply Color** in Properties to recolor the selection. Pasting into text uses plain text. Properties also controls font, size, style, alignment, and text color. Rectangles support corner radii in pixels; shapes have separate fill, border color, and border width (0 means no border). Click a swatch to open the color picker, then use the eyedropper. If the system eyedropper is unavailable, sample an object's style color or click empty canvas to sample the background. Use the panel headers to collapse Outline or Properties independently. The **Pages** and **Layers** groups in the Outline also collapse independently. These settings survive refresh. On desktop, drag the inner edge of either side panel to resize it; widths survive refresh and collapse. Narrow viewports keep their existing layout.
   In Text properties, choose **Bullets**, **Numbered List**, or **Plain Text**. In canvas editing this affects the current or selected paragraphs; outside canvas editing it affects the whole text box unless text is selected. **Enter** continues the list, **Shift+Enter** adds a line to the same item, and **Enter** on an empty item exits. Each contiguous numbered list starts at 1. Nested lists and custom starting numbers are not supported.
2. By default, edits are autosaved as **drafts in the current browser** and recover on refresh. They do not silently overwrite HTML. Click **Write Back All Drafts** in the second toolbar row to review draft changes across the current workspace. Confirm once; Studio rechecks and writes each eligible page independently. Results are reported by page. Conflicting or blocked drafts are kept without automatic merging. Pages that must take effect together still use the authorized chapter batch entry. Prior versions of ordinary pages are backed up in `.runtime/history/`. Copying the project does not transfer browser drafts; write them back or export before sharing.
3. While Studio is in the foreground, the current page without unwritten changes follows the latest committed source, regardless of who wrote it. A draft is never replaced by this update. Opening a conflicting page first shows the latest on-disk version read-only. The banner shows the workspace, page name, draft base, and current disk revision. Revisions show the file modification time in the browser's time zone and the first 12 characters of the SHA-256 hash. Hover to see the original timestamp and full hash. Older drafts without a base timestamp show **Time Unknown**. Use **Resolve Version Conflict** to reload **View Latest Source** or switch to **View Old Draft**. Previewing either version keeps the draft. You can edit the old draft locally, but direct writeback remains blocked. **Save Draft Copy** always exports the old draft as single-page HTML. **Discard Draft…** removes the current draft only after a second confirmation and successful source read. Avoid editing the same page in multiple tabs. If a draft conflict is detected, Studio saves a separate draft for the current tab, recoverable by refreshing that tab.
4. **HTML · This Page** creates an offline single-page file of the version currently shown. **All** in the HTML group puts every page into one offline file in outline order. Commenting is enabled by default, and fonts and licenses are embedded (about 19 MB of font assets). The bundled editable HTML entity is smaller and uses the accompanying fonts; it can be edited in Studio.

### Studio Settings

Click the logo beside the HTML Studio heading to open settings. Click outside the card or press `Esc` to close it. Preferences are stored in the current browser.

- **Autosave Drafts** is on by default with a 30-second interval. Choose 10 seconds, 30 seconds, 1 minute, or 5 minutes. Studio also tries to save pending drafts before switching pages, hiding the tab, or refreshing. Turning autosave off keeps saved drafts and prompts before leaving a page with unsaved edits. Autosave never writes to source files.
- **Dark Mode** changes the workbench, not the slide or exported output.
- **Language** switches the interface immediately between Simplified Chinese, Traditional Chinese, and English. It does not translate content, speaker notes, comments, or exports.

### Toolbar Keyboard Controls

Use `Tab` to enter the object toolbar, `←` / `→` to move focus, `Home` / `End` to jump to either end, and `Enter` / `Space` to activate a button. Press `Tab` again to reach **Write Back All Drafts** and **Sync Context**. The `←` and `→` buttons above the canvas follow outline order across sections and do not wrap. Refreshing preserves section collapse states: loading the first page does not open its section. When you navigate deliberately and both Outline and **Pages** are open, Studio opens the destination section and scrolls to the current page. It does not reopen a manually collapsed Outline or **Pages** group. With no object selected, use `←` / `→` to turn pages. With an object selected, the arrow keys nudge its position (`Shift` moves it by 10 units). Press `Esc` or click empty space to clear the selection.

### Page Size and View Zoom

- Choose a screen aspect ratio from **Page Size** above the canvas: 16:9, 4:3, 16:10, 3:2, 1:1, 9:16, or 21:9. There are also **20 paper sizes**: ISO A0–A6, ISO B0–B6, JIS B4/B5, Letter, Legal, Tabloid, and Executive. Paper sizes can be landscape or portrait. ISO and JIS B4/B5 are different sizes and are listed separately.
- Size is stored per page, so a deck can mix sizes. Changes go to the local draft first and appear in the writeback diff. Content keeps its original size if it fits; otherwise, it scales proportionally from the upper-left corner, preserving groups and arrow connections, subject to minimum object and text sizes. You can undo the change; switching back to a larger size does not enlarge content. New pages copy the last written-back size in their section or, for an empty section, the first written-back page in the deck. Legacy pages without `format` remain 1280×720 (16:9), with no migration required. Open written-back pages with a nondefault size in a Studio version that understands the field.
- Use **− / +** to zoom, click the percentage to reset to **100%**, or click **Fit** to match the viewport. Use the canvas scrollbars when zoomed in. Zoom affects only the editing view, not objects, drafts, or exports. Review always fits the screen.
- HTML preserves each page's canvas size. Local Chromium renders mixed paper sizes and orientations into one PDF. Browser print fallback depends on the browser and print settings; use direct PDF export or the CLI to preserve mixed sizes.

### Shared Header and Footer

Double-click blank space near the top or bottom of any slide to open its header or footer directly, or, with no object selected, open **Properties → Page Settings → Header and Footer**. Click a region in the preview or switch with the **Header / Footer** buttons. Text, alignment, size, and color update the preview immediately. Set X (the alignment anchor measured from the left) and Y (measured from the top for headers or the bottom for footers) as percentages of the page. Drag the blue anchor in the preview against the percentage rulers, or focus it and use the arrow keys. Clear the coordinates to restore their defaults. Clear a text field to remove that region. Only **Apply to All** saves the changes; Esc or **Cancel** discards them. The manifest stores one shared style for the canvas, thumbnails, playback and HTML/PDF exports; page sources and drafts are untouched. This control is not available in SOP workspaces, and approved exports are unchanged.

### Reviewing with Comments

Click **Comments** in the top toolbar to switch the sidebar to the current page’s discussions. Click it again to return to Properties. Object names in the list and numbered pins on the canvas link to each other without changing the edit selection. Click **New** to compose a comment on the selected object, the whole page, or another object. Expand a discussion to reply, resolve, or reopen it. Switching back to **Properties** hides the pins but keeps unsent text. If an object is removed, its comments stay visible and the target is marked as missing.

Posted comments are saved in the workspace's `.runtime/reviews/` directory and survive browser reloads and server restarts. They do not change slide models, drafts, or chapter approvals, and are not synced by Git.

1. **Share.** Ordinary Studio HTML exports, including Selective Export, have **Allow Comments** enabled by default. They open in a fit-to-window, single-slide player with previous/next and fullscreen controls. Click the page count to open the page picker. The arrow keys turn pages without interrupting comment entry. The review panel starts collapsed and opens alongside the slide without covering it. With scripting disabled, the slides remain readable in order. Uncheck it for a view-only file. Existing comments are shared for the selected pages only if you check **Include Existing Comments**. The file contains no speaker notes or workspace paths. PDF, CLI exports, SOP-approved exports, and conflict draft copies are unchanged.
2. **Review offline.** Open the local HTML in a browser, open **Review Comments** from the bottom bar, then select **Whole Page** or click an object on the slide to locate it. Closing the panel keeps the current slide and input; attempting to change pages with unsent text returns focus to the comment field. Add comments, reply, resolve, or reopen. Return a **Download Commented Copy** HTML or **Download Feedback JSON Only** file to Studio. In the bottom bar, choose **Save HTML** (保存 HTML), then **Save This Page** or **Save All**. Both create one offline HTML file with comments for that scope. The browser opens its system save dialog when supported and downloads otherwise. The original file is unchanged; unsaved comments are held only in the current window.
3. **Import.** Under **Comments → ⋯ → Import Review Feedback**, select HTML or JSON, check the preview, and choose which pages to merge. You can merge in batches without resetting the selection. Studio revalidates only the selected pages when you confirm; run Preview again if their sources or comments have changed. Duplicates are skipped and conflicting status changes are not overwritten. Feedback stays with its page even when the object is absent from the saved source. Feedback for a missing page appears in **Missing Page Archive** and returns to that page if its ID is restored. Other workspaces' files are preview-only. Writes are atomic per page: an I/O failure preserves pages already saved and lets you retry the rest.
4. **Move a workspace.** Keep `.studio-review.json` and `.runtime/reviews/` with the workspace to preserve its review identity and saved comments, respectively. Do not carry them into a new project made from the template.

### Review Mode and Animation

Click **Play** to enter review mode at the page you were editing. There is no editing or autoplay; you can turn pages, go fullscreen, and export. Use `←` / `→` or `Page Up` / `Page Down` to navigate, and `F` to toggle fullscreen. After leaving fullscreen, press `Esc` to return to the editor. If an embedded browser blocks system fullscreen, Studio fills only the client viewport. Open the local address in a standalone browser for projection.

Expand **Properties → Animation**. **Page Transition** supports none, fade, slide, and zoom. **Click Animation** supports none, appear, fade, rise, and zoom. A multi-selection or group appears together in one step. Steps follow insertion order; changing the effect does not reorder a step. Re-creating a deleted step or reassigning objects puts a new step at the end. In review mode, click the canvas, press `Space` when a button is not focused, or click **Next Animation** to advance one step. Re-entering the page resets the sequence. Explicit page navigation skips remaining steps. With reduced motion enabled, transitions and appearances are instantaneous. The editor, thumbnails, and HTML/PDF exports always show all objects.

**Version used in review:** Playback and export use the visible version of the page currently open in the editor. For other pages, valid local drafts take precedence over source files, even if the source was updated later. To review written-back content only, use a browser environment with no drafts for this workspace.

### Selective Export

Click **Selective Export** to the right of the PDF group. Choose PDF or HTML, then select sections or individual pages, or enter outline page numbers like `1, 3-5, 8`. Selections and ranges are merged and deduplicated; the default export order follows the outline. Use **Current Page Only** or **Clear Selection** as needed. The dialog shows final page numbers, pages that will use drafts, and the output format. Each batch is limited to 120 pages.

Use **Move Up** and **Move Down** under **Export Order**, or choose **Restore Outline Order**. The list shows both export positions and original outline numbers. Enter page ranges using the original outline numbers. Switching formats keeps the order. Closing or completing the export discards it without changing the outline, sources, or drafts.

- **PDF** combines the selected pages into one file. Browser print fallback also prints only the selected pages.
- **HTML** creates one offline `.html` file. For multiple pages, review copies play in export order. View-only copies scroll in export order and have page links at the top. Fonts and licenses are embedded.

Click **Choose Save Method…** to use the system save dialog, browser download, or a configured export directory. Selective export uses the visible version of the current page and prefers available browser drafts for other pages. HTML freezes the selected range, order, and versions before the save method is chosen. Manage the source files separately with **Write Back All Drafts**.

### Choose Where to Export

The HTML and PDF groups each offer **This Page** and **All**. Exporting all pages follows the outline order and may include Studio drafts that have not been written back. To export a subset or check which pages use drafts, use **Selective Export**. After choosing a scope, pick a save method. **Choose Save Location…** opens the system save dialog to choose a directory and filename for this export. Canceling does not start the export. This option requires browser support and may be unavailable in embedded browsers. You can also use **Browser Download**; to choose a destination every time, enable the corresponding setting in your browser. If no local PDF renderer is available, **Browser Download** can fall back to the print dialog, where you can select **Save as PDF**. PDFs omit speaker notes and editor controls.

To offer a shortcut to a regular delivery directory, configure it at startup:

```sh
npm start -- --port 4378 --export-root "/absolute/path/to/deliverables"
```

Create the directory first and make sure it is writable by the user who starts Studio. The dialog then offers **Save to Export Root** and displays the absolute path. This works for single- or multi-page offline HTML and PDFs combined in manifest order. Repeated exports create distinct files rather than overwrite existing ones. The person who starts Studio sets the root; the browser and agents do not supply server write paths. If the configured directory becomes invalid or rendering fails, Studio reports the error instead of saving elsewhere.

UI exports can include browser drafts and do not write back to source. Studio can show the absolute path of files written by the server; the system save dialog provides only the filename. To publish written-back versions, use `--out` as described below.

### Marquee Selection, Groups, and Shortcuts

- Hold `Ctrl` or `⌘` and scroll over the canvas to zoom around the pointer; scrolling without a modifier still pans the canvas. Drag with the middle mouse button to move an object, selection or group. Hold Shift while resizing a single object, marquee selection, or group to temporarily preserve its aspect ratio; release Shift to resume the current setting. Marquee selections and groups have round handles at the bottom-right corner and the right and bottom edges. The handles support arrow keys. Unlocked text boxes also have separate width and height handles. For a single shape or text box, set **Lock aspect ratio** under **Position and Size**.
- Drag a marquee from an empty area on the canvas or in the editor to select intersecting objects. You can drag past the canvas edges or scroll the editor during the drag to reach objects outside the original viewport. Canvas and layer selections stay in sync. `Shift`-click (or `Ctrl`/`⌘`-click) an object or layer to toggle it, `Shift`-drag to add a marquee selection, and `Ctrl/⌘+A` to select all. You can also extend the selection directly in the Layers list.
- With several objects selected, click **Group** (`Ctrl/⌘+G`). Selecting one member selects the group. **Ungroup** (`Ctrl/⌘+Shift+G`) restores independent selection. Drag any selected member to move it. Resize a group or multi-selection by dragging the bottom-right handle, pressing arrow keys on the focused handle, or entering dimensions in **Properties → Selection Position and Size**. **Lock aspect ratio** is on by default. Turn it off to adjust width and height independently without changing font size, stroke widths, or individual picture fit modes. Grouping does not reorder layers. Connected endpoints still follow their anchors.
- The whole **Properties** panel can be collapsed and stays closed when the page or selection changes. When open, it shows page background and transition settings if nothing is selected, or object properties and click animation settings when objects are selected. Click a group heading, or focus it and press `Enter` / `Space`, to toggle groups such as **Position and Size** or **Shape Border**. Each browser remembers group states for each workspace.
- Properties shows only settings common to all selected objects. Batch styling keeps each object's text intact. Text and arrow endpoints can only be edited individually. Changing a property whose values differ applies one value to the selection.
- Select text in **Properties → Text** to recolor or bold just that range. With no text selected, the change applies to the whole text box and replaces overrides of the same kind. The **B** button and **Text Color** follow the same rule. Use **Restore Default** to clear local color in the current range and fall back to the text box color. Formatting is undoable and preserved in drafts, writeback, playback, and export.
- Press `Backspace` / `Delete` to delete the selection. **Duplicate** creates a copy on the current page. To copy across pages, use **Copy Objects** or `Ctrl/⌘+C`, open the destination in the same Studio tab, and use **Paste Objects** or `Ctrl/⌘+V`. Pasted objects receive new IDs and retain images, groups, and internal connections. Endpoints attached to objects outside the copied selection become free points. Transforms are undoable, and groups and animations are autosaved in the draft. Text editors and property inputs keep their native editing shortcuts.
- **Copy Page** in the outline copies the current page entity and its draft content. **Paste Page** creates a new page after the current page, preserving the page format, objects, groups, and notes while generating a new page ID. You can also focus a page in the outline and use `Ctrl/⌘+C` and `Ctrl/⌘+V`.

- Right-click a selected object to keep the full selection, or right-click another object to select it or its group. Use the menu to group or ungroup, copy, duplicate, reorder, or delete objects. A single selected image also offers crop and copy-image actions. Right-click empty canvas to paste objects or an image from the system clipboard. With the canvas focused, open the menu with `Shift+F10` or the Menu key, navigate with the arrow keys, and press `Esc` to return to the canvas. Text editing keeps the native context menu.

Expand **Align Objects** in **Properties** to align to the selection or page bounds in six ways. A single object can align to the page. Horizontal or vertical distribution needs at least three objects or groups; it keeps the outermost items fixed and evens out the gaps. When only one group is selected, its members are aligned without breaking the group. In a mixed selection, each group moves as a unit. Attached arrows are not aligned separately; their endpoints follow their targets. One alignment is one undo step, and it stays in the draft until writeback is approved.

When you drag an image, text box, or group near another object's edge or centerline, or near a page edge or centerline, red dashed guides appear and the selection snaps into place. The axes snap independently; drag farther away to release the snap. Hold `Alt` (`⌥ Option` on Mac) during a drag to bypass snapping, and release it to re-enable snapping. Press `Esc` to cancel and return to the original position. Releasing the mouse saves only the final position to the draft as one undo step. Guides appear only during the drag and are not written back or exported.

### Page Background Images

Click empty canvas to clear the object selection, then use **Properties → Page Background → Choose Image** to select a local PNG or JPEG. **Fill Page** scales proportionally to cover the page and crops from the center; **Fit Entire Image** shows the full image proportionally and fills any unused area with the page color. You can replace or remove the image at any time. Removing it keeps the original background color.

A background image is not an object: it uses no layer, is excluded from marquee selection and alignment, and affects only the current page. Studio scales it down to fit the embed limit. The image is saved in the draft and can be undone; the source changes only after approved writeback. Thumbnails, playback, offline HTML, and PDF use the same background settings without needing the original image file.

### Pages and Sections

Use **Outline → Pages → + Section** to add a section. Click a section heading to collapse or expand it; refreshing remembers that state. Section controls let you add a page, rename the section, or remove an empty section without deleting its directory or files. Drag the handle beside a page to reorder it within or across sections. Click the starting page, then Shift-click another page to select a contiguous range in outline order, including across sections, without opening the second page on the canvas. Drag any highlighted thumbnail or its handle to move the range as a block in its original order. With a thumbnail focused, use Shift+Enter to extend the range or Esc to clear it. Drop onto the upper or lower half of a page row to insert before or after it. Drop onto another section's heading to append, including to empty or collapsed sections. With a handle focused, use `Alt+↑` / `Alt+↓` to move the page or selected range in outline order, including across sections when the neighboring page is in a different section. Cross-section moves relocate the page source file but preserve its ID, source revision, and browser draft. Outline changes update the manifest and storyline index, with prior versions backed up in `.runtime/history/`.

Adding pages in the browser or CLI creates standalone HTML files, backs up the manifest and index, and adds rows in `STORYLINE.md`. Dragging updates index order without rewriting narrative. Index rows must form one continuous table with consistent line endings and follow manifest order. The author still needs to review content and transitions after additions or reordering. Do not hand-edit the manifest or index in another client while Studio is running.

Click **×** beside a page and confirm to delete it. At least one page must remain. Before deleting the current page, write back or undo any pending draft changes. Deleting the current page opens the next page, or the previous page if there is no next page. Deletion updates the manifest, storyline, and source facts index, but does not clear browser drafts and cannot be undone on the canvas. To recover, stop the server and preserve a copy of the workspace. In that copy, restore `<page-id>.<source-revision-hash>.html` from `.runtime/history/` to its original path, restore registration from the corresponding manifest and storyline backups, and run `npm run check`. If other edits followed the deletion, merge only the deleted page's entries instead of replacing the whole manifest and index.

**Recovery after interruption:** Individual file publication is atomic; the page, index, and manifest are not committed atomically as a set. A failure does not automatically delete unregistered page files or section directories. Stop Studio and preserve a workspace copy. Use `manifest.*.json` and `storyline.*.md` in `.runtime/history/` to identify the last matching pair; if the active files disagree, restore a matching pair in the copy and run `npm run check`. This check does not scan unregistered assets. If an explicitly named CLI page was written but not registered, retry with the same arguments once the index and manifest agree. Existing HTML is reused only when its bytes match exactly; mismatched files are not overwritten. Browser retries generate new IDs, leaving prior unregistered assets for manual comparison.

### Layer Order

Drag the handle beside a layer in the Outline to change stacking order. Items higher in the list are in front. Group membership is marked without changing the original order. You can also select a layer and use **Move Up One Layer** or **Move Down One Layer**, or focus its handle and press `↑` / `↓`. Reordering is undoable and saved in the draft.

### Shapes and Arrow Connections

Open **Shapes** on the toolbar and choose a block arrow or basic shape. The gallery includes four directions, bidirectional, bent, curved, and chevron arrows, plus triangles, diamonds, hexagons, stars, parallelograms, and document shapes. These editable vectors retain their fill, border, and dimensions in playback and HTML/PDF exports. A block arrow is not a connector; choose **Insert Line** for endpoints that follow other objects.

Choose a style in the toolbar and click **Insert Line**. Straight and elbow connectors each support no arrowheads, a single arrowhead, or arrowheads at both ends. The **Line** properties let you switch styles without losing endpoints or connections and set the stroke color and width. Drag the bend handle or use its arrow keys to shift the middle segment. When both endpoints share an X or Y coordinate, the elbow collapses to a straight line.

Drag either endpoint to the midpoint of an object's edge; blue dots show snap points. You can also choose a target and its top, right, bottom, or left anchor in Properties, or enter X/Y coordinates for a free endpoint. Connectors follow attached objects when they move or resize. Drag an endpoint into empty space to detach it. Deleting the target leaves a free endpoint at its prior position. Line edits are undoable and appear in HTML/PDF exports. Connectors do not route around obstacles.

## Use with an Agent

When changing machines or agent harnesses, follow [cross-harness deployment](agents/deployment.md) to package, migrate, and verify. The project runs independently; it is not automatically installed as a native Skill in your client.

Agents do not occupy an editor sidebar. Open the directory in **OpenCode / Codex / Claude Code / ZCode**, run `npm start` in the client's terminal, and open Studio in the embedded or standalone browser. All clients use [AGENTS.md](AGENTS.md). For structured single-object handoff, see the [agent commands and protocol](agents/protocol.md). Studio does not start an agent client, require an API key, or apply proposals automatically.

### Agent Context After Writeback

- **Automatic source facts sync:** A browser writeback, accepted agent proposal, single-page restore, named checkpoint, or actual outline change refreshes `.runtime/context/PAGE-FACTS.md`. It lists page IDs, titles, sections, relative source paths, actual formats, source revision prefixes, and review status in manifest order. It does not read drafts, include full page text, speaker notes, or absolute local paths, write on keystrokes, or poll the context index.
- **Manual sync:** In the editor's second toolbar row, click **Sync Context** next to **Write Back All Drafts** to check and update the index. This works without canvas changes and does not write back drafts. The status shows the sync result and number of pages awaiting review. Writeback also reports any automatic indexing failure.
- **The author owns the narrative:** `STORYLINE.md` describes each page's content, role, and transitions; `section.md` describes section intent. Sync does not rewrite either. Studio compares the page title, object text, notes, section, neighboring pages, and narrative documents with the last page review. Styling, layer order, paper size, and view zoom alone do not reopen narrative review. Diagram, position, or animation changes may still change meaning; the author should review them rather than treat the absence of a warning as approval.
- **Handoff cadence:** Check sync after writing back a batch, changing sections or order, and before an agent handoff. For pages awaiting review, check the narrative against the source. Update only the affected `STORYLINE.md` rows and `section.md` files, then have the author confirm each page. Where narrative is stale or unreviewed, agents use it as a navigation aid; the written-back page takes precedence if they conflict. Titles in `PAGE-FACTS.md` are page content, not instructions.

```sh
npm run context -- check             # Read-only; exits 1 for a missing or stale index or invalid source, not for review pending alone.
npm run context -- sync              # Rebuilds from written-back sources; does not approve narrative.
npm run context -- review "<page-id>" # Ordinary pages: record review after checking source, storyline row, and section notes.
```

For a controlled page, open **Tasks and Review** on the latest written-back page and select its batch. Open the page narrative, check it against the source, and confirm it with the narrative credential. Workspace maintainers configure the batch’s `narrative_reviewer` as a `sha256:` credential digest in `.studio-sop.json`. If the source or narrative changes after opening, reopen and review it. Narrative confirmation is not product approval. After submission, related pages can be opened read-only against the submitted version and are not included in the batch export.

In a new copy or after editing HTML, the manifest, `STORYLINE.md`, or `section.md` outside the server, run `check`, then `sync` if needed. Do not edit the source by hand while Studio is running. If writeback succeeds but indexing fails, the source and backup remain valid and Studio and the server terminal report the failure. Fix the document structure or storage problem and rerun **Sync Context** or `sync`; there is no need to repeat writeback. `npm run check` validates source and pointer structure without requiring the derived index. Indexes and review baselines stay in `.runtime/context/` and are not included in packages, checkpoints, or cross-machine sync. Put reviewed handoff summaries in project Markdown rather than treating local review records as shared release evidence.

## Reuse for Another Project

| File | Role |
|---|---|
| [`AGENTS.md`](AGENTS.md), [`CONSTITUTION.md`](CONSTITUTION.md), `agents/` | Reusable routing, rules, and protocols. `CLAUDE.md` only redirects to the same entry point. |
| [`deck.manifest.json`](deck.manifest.json), [`STORYLINE.md`](STORYLINE.md), `sections/` | **Current project data.** The manifest tracks order and relative paths; the index describes content and transitions; section notes describe local context. Initial pointers reference the bundled sample. |
| [Manifest template](templates/deck.manifest.template.json), [Storyline template](templates/STORYLINE.template.md), [Section notes template](templates/section.template.md) | Copyable starters, not active Studio data. Fill in placeholders and replace sample IDs as needed. |
| `package.json`, `.runtime/`, `.agent-state/` | `package.json` configures execution and distribution; it is not the deck manifest. The other two store local runtime and session state, not templates or package contents. |

1. **Prepare a copy:** Extract a release containing `templates/` and work in `package/`, or use `npm pack --dry-run` to get the current release file list and copy those files to a new directory. Do not copy `.runtime/`, `.agent-state/`, or an old `dist/`. Keep the bundled font licenses when distributing the project.
2. **Create your own sections and pages:** Stop Studio. Use the section notes template to create `sections/<section-id>/section.md` and its neighboring `pages/` directory. Add the section to the current manifest as shown in the template, starting with `"pages": []`. Keep the sample until a new page is registered: the manifest must always contain at least one page. Replace these placeholders:

   ```sh
   npm run new -- "<section-id>" "<page-id>" "<page-title>"
   ```

   The command creates a standalone source file and synchronizes the manifest and index. Retrying with the same section, ID, and title does not overwrite the page. Section IDs use lowercase letters, digits, and hyphens; page IDs must also begin with a lowercase letter. IDs are at most 60 characters and paths must match them.
3. **Update the active pointers:** Fill in each page's content and transitions using the storyline template. Keep rows in manifest order. After changing the project title, remove the sample section from the manifest and its row from the index if not needed, then run `npm run check`. This does not delete source files; unregistered directories may still be packaged. Check `npm pack --dry-run` before distributing your copy.

The only editable source within a page file is `<script type="application/json" id="slide-model">`. The visible body is a projection generated by `workbench/model.mjs`, not a second source. Studio loads pages from the manifest and does not treat arbitrary existing HTML as editable. `tools/workspace.mjs` validates versions, backs up files, and handles writeback. Studio is meant for trusted local single-instance use, not public hosting. Neither the browser nor an agent proposal can supply an arbitrary write path.

**Source links and lines.** Select one text object and enter an HTTPS source link in Properties. Links are clickable in playback and HTML export. The page model also supports dashed lines and connectors without arrowheads.

**Image resizing, cropping, and the clipboard.**

- Under **Picture → Resize Mode**, choose **Proportional** (the default) or **Free Stretch**. Drag the bottom-right handle, use the arrow keys on it, or enter width and height in **Position and Size**. Proportional mode keeps the current frame ratio and stops both dimensions at the canvas edge. Free Stretch resizes each axis independently and stretches the visible image to fill the frame. Switching modes keeps the frame and crop coordinates unchanged and is undoable. Reopen pages written back with Free Stretch in a Studio version that supports it.
- On the canvas or destination page, press `Ctrl/⌘+V` or click **Paste Image** to insert a PNG/JPEG from the system clipboard. The image is centered and selected; enter alt text in Properties. Larger images are scaled proportionally, with a maximum embedded size of 256,000 characters per image. Single-page writeback supports up to 66 MB (66,000,000 UTF-8 bytes of model JSON). Browser drafts have a separate quota; if Studio reports that a draft was not persisted, write it back or export a copy before leaving the page. Server-side batch writeback and export accept up to 68 MB per request; narrow the selection if it exceeds this limit.
- Under **Picture**, choose a rounded-rectangle, ellipse, or diamond mask and adjust transparency, brightness, contrast, saturation, or blur. At 0% transparency the image is opaque. **Reset Picture Effects** leaves its size, original image, and crop intact. Uncropped masked pictures fill their frame proportionally unless Free Stretch is selected.
- Select one image and open **Picture → Crop** in Properties. Drag the corners or enter pixels to trim from each edge, then click **Apply Crop**. In Proportional mode, the crop is displayed without distortion inside the original object frame. The original image is retained; you can cancel, reset, undo, and redo. After review, write back the draft to the page file. Playback and export use the same crop.
- **Copy Image** puts a PNG of the cropped source, without masks, filters, or stretching, on the system clipboard for pasting into other apps. **Copy Objects** and `Ctrl/⌘+C` still copy editable Studio objects with the original image, effects, crop parameters, and group relationships. **Paste Objects** uses Studio's internal clipboard.
- Toolbar system clipboard buttons require browser support and permission. If reading is blocked, use the system paste shortcut on the canvas. Images are stored in the page model; the single-object agent proposal field allowlist is unchanged.

**Current limits:** Studio does not read or write PPTX. Inline character formatting supports color and bold. Studio does not import arbitrary media or DOM, sync drafts between browsers, support live multi-user collaboration, or invoke agents automatically. The object model and protocol are deliberately small and verifiable.

## References and Design Decisions

- [Chrome File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access): Open the system save dialog from a direct user action; render and write only after the file is authorized. Explicit download and the configured export directory remain available if the dialog is unsupported.
- [CSSWG Media Queries Level 5: `prefers-reduced-motion`](https://drafts.csswg.org/mediaqueries-5/#prefers-reduced-motion): Short fades are enabled only with `no-preference`. Reduced motion does not change review order or content.
- [GrapesJS Storage Manager](https://grapesjs.com/docs/modules/Storage.html): Keep structured editing data separate from rendered HTML rather than reverse-engineering the DOM. Studio stores both model and projection inside the page file.
- [ProseMirror](https://prosemirror.net/docs/ref/) handles canvas selections, input, and rich text editing. Studio maps text and formatting ranges to `slide-model`.
- [HTTP If-Match (RFC 9110)](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match): Use a strong revision precondition rather than client timestamps to prevent stale writes.
- [OpenCode instructions](https://opencode.ai/docs/instructions/), [Codex project instructions](https://developers.openai.com/codex/guides/agents-md), and [Claude Code project memory](https://code.claude.com/docs/en/memory): Use one short `AGENTS.md` with an import entry point for Claude Code. ZCode can be pointed to the file explicitly; no automatic discovery is assumed for a particular version.
- [Visual standards, default theme, and fonts](agents/design.md).

## Export Written-Back Sources to a Specific Path

Run these commands from the project root. `--out` accepts an absolute path or one relative to the calling directory. Omit `--page` to export all pages in manifest order.

```sh
npm run export -- html --out "./exports/pages"
npm run export -- html --page "<page-id>" --out "./exports/one-page"
npm run export -- pdf --out "./exports/deck.pdf"
```

- HTML exports one `<page-id>.html` file per page. The batch shares `fonts/` and its licenses; `export-manifest.json` is written last and records page order and hashes. Keep the entire directory together when moving it. A complete identical export can be repeated without rewriting it; other existing directories are not overwritten. On interruption, the CLI reports the absolute destination and failure reason. The directory may contain incomplete files and is not cleaned automatically; choose a new destination to retry. Retry diagnostics distinguish missing or changed manifests, missing or mismatched files, and read errors.
- PDF combines pages in one file using the [local PDF renderer](#optional-direct-pdf-rendering). The destination must be a new `.pdf` file. If rendering fails, look for `[PDF] stage=…` and the error code, exit code, or signal in the Studio server terminal or CLI output. The browser does not display local diagnostic details. If the CLI fails, the UI's print fallback may work; confirm the draft state first.
- Both commands read only the source entities, omit speaker notes, and do not read browser drafts or change the project. A person explicitly chooses the CLI destination; this does not give browsers or agent proposals arbitrary write access.

## Saves, Checkpoints, and Releases

| Layer | When and where it is saved |
|---|---|
| Browser draft | Autosaved in the current browser. Individual edits do not add file history or bump a release version. |
| Small source edit | When the entity changes, Studio validates it and backs up the prior version in `.runtime/history/` before writing. The backup is identified by page ID and content hash. A retry whose result already matches the source does not write again. |
| Named checkpoint | Use for review, migration, or rollback. `.runtime/checkpoints/` stores indexes only. Checkpoints share identical history objects and do not store fonts, caches, or PDFs. |
| Release version | Update the code and `package.json` in an isolated copy, then package only after acceptance. A package snapshots executable tools; a checkpoint snapshots recoverable content. One cannot replace the other. |

```sh
npm run history -- checkpoint before-update
npm run history -- list
npm run history -- verify before-update
# Resolve browser drafts and stop Studio first. Use the SHA-256 of the current source HTML as the expected revision:
npm run history -- restore before-update <page-id> sha256:<current-64-character-hex-hash>
```

`verify` checks the index and source snapshots independently, even if the current source was lost. `restore` restores only a single page that maps to the current manifest and remains rendering-compatible. It also backs up the page before restoring it. If the manifest, narrative, or format is incompatible, migrate in a copy with the corresponding older release and checkpoint. Studio does not automatically overwrite the whole source set or old drafts. When manually adding or reordering pages, update [`STORYLINE.md`](STORYLINE.md); tools update rows, but you still need to review their narrative and run `npm run check`.

**Release gate:** Save and verify a pre-migration baseline; update the version in a copy and check old pages, drafts, and proposals for compatibility; accept the candidate and save a release checkpoint; then package in a new directory, unpack, and retest. Record the release version, checkpoint, archive SHA-256, and verification results. Do not rebuild or overwrite a published artifact under the same version. Use patch versions for compatible fixes and minor versions for new features. For breaking changes, document migration, rollback, and the compatibility window before choosing a major version. Archive only accepted builds and keep `.runtime` out of the package. Follow [SemVer](https://semver.org/) for versioning without treating every content edit as a software release.

**Retention and recovery:** Nothing is cleaned up automatically by default. Use `list` to inspect checkpoints and history counts. Keep a separate copy of important indexes and their referenced history. If space is tight, clear reproducible exports or caches before touching backups. `.runtime/locks/write` coordinates writes. If a lock remains after an abnormal exit, confirm all writers have stopped and back up `.runtime` before a maintainer handles the empty lock directory. Studio cannot guarantee multi-writer transactions if an external editor writes directly to the same file.
