# 浏览器编辑与审阅工作台

## 用途

提供本地编辑、演示审阅及导出界面。

## 主要内容

离线字体和许可证见[字体资产](fonts/)。

| 文件 | 说明 |
|---|---|
| [`README.md`](README.md) | 索引浏览器工作台的入口、交互模块和字体资源。 |
| [`annotations.mjs`](annotations.mjs) | 管理当前页的批注面板、对象定位、回复与状态筛选，不修改页模型。 |
| [`app.mjs`](app.mjs) | 管理浏览器端编辑、草稿、审阅、写回和导出交互。 |
| [`index.html`](index.html) | 定义工作台界面结构、控件和对话框。 |
| [`locale.mjs`](locale.mjs) | 提供简中、繁中和英文界面词条，不读取或翻译课件内容。 |
| [`model.mjs`](model.mjs) | 定义演示模型、规格与主题，校验内容并生成 HTML 和 PDF 渲染源。 |
| [`review.mjs`](review.mjs) | 冻结导出模型并生成逐页模型快照指纹（不是投影 HTML 指纹）；校验和提取版本化审阅交换数据。 |
| [`review-html.mjs`](review-html.mjs) | 生成独立审阅 HTML 与离线批注运行时，不改写实体渲染。 |
| [`review-import.mjs`](review-import.mjs) | 将回收文件作为纯数据预检、按页确认合并并查看缺页归档。 |
| [`rich-text.mjs`](rich-text.mjs) | 在单个对象的页模型字段和 ProseMirror 编辑状态之间转换。 |
| [`prosemirror.bundle.mjs`](prosemirror.bundle.mjs) | 本地加载的 ProseMirror 模块，由 `npm run build:editor` 生成。 |
| [`prosemirror-LICENSES.txt`](prosemirror-LICENSES.txt) | 随生成模块分发的第三方许可与版权声明。 |
| [`selection.mjs`](selection.mjs) | 计算框选、选区边界、批量变换和页面适配。 |
| [`settings.mjs`](settings.mjs) | 管理 Logo 设置卡片及浏览器本地偏好。 |
| [`style.css`](style.css) | 定义工具栏、面板、画布、审阅和响应式布局样式。 |

## 维护边界

按[项目说明](../README.md)用 `npm start` 启动，视觉改动遵循[设计标准](../agents/design.md)并进行浏览器验收。

### 图片效果与列表的选型

- [PowerPoint 的形状裁剪](https://support.microsoft.com/en-us/office/graphics-visuals/crop-a-picture-to-fit-in-a-shape)把形状和裁剪内容分开；[Canva 的图片效果](https://www.canva.com/features/photo-effects/)把调整放在所选图片上。Studio 把少量有界参数写入页模型，复用 CSS `filter` 和 `clip-path`，编辑、缩略图、放映和导出走同一投影。[Konva 图片滤镜](https://konvajs.org/docs/filters/Multiple_Filters.html)适合已有 Canvas 场景，但需引入场景层和滤镜缓存，不用于本轮 DOM 工作台。
- [Google Docs / Slides 的列表](https://support.google.com/docs/answer/3300615?hl=en)以段落为单位，编号不等同于可编辑正文。继续复用随包的 ProseMirror 选区、输入和装饰，单级结构用 UTF-16 行首偏移与文字范围共存，静态内容渲染为原生 `ol`/`ul`。评估过 [prosemirror-schema-list](https://prosemirror.net/docs/ref/#schema-list)：以后若需要多层列表，可评估迁移到块级文档；当前不引入第二套节点树和序列化。
