# HTML Studio Skill 配置

## 用途

本目录维护把 HTML Studio 发行包包装成可复用 Codex Skill 的规则。它不是运行时代码，也不是当前演示内容；只有构建、分享或配置 Skill 时才读取。

如果只是把工作区交给另一个 Harness 运行，不需要构建或安装 Skill；使用 [跨 Harness 部署](../agents/deployment.md)。

## 主要内容

按任务组织的补充说明见[参考模板目录](references/)。

| 文件 | 说明 |
|---|---|
| [`README.md`](README.md) | 索引 Skill 配置与参考模板，说明构建和验收方法。 |
| [`SHARING.template.md`](SHARING.template.md) | 规定 Skill 配置、调用、渐进披露、打包与验收，维护或分享 Skill 时使用。 |
| [`SKILL.template.md`](SKILL.template.md) | 定义触发边界、核心约定和任务路由，构建时复制为 `SKILL.md`。 |
| [`openai.template.yaml`](openai.template.yaml) | 配置 Codex UI 元数据与调用策略，构建时复制为 `agents/openai.yaml`。 |

## 维护边界

1. **模板化**：配置和参考只收可迁移的方法、通用占位符和契约。不带入某项目的人名、客户、路径、页 ID、原句、可辨认的案例组合、审阅决定或运行记录。需要完整场景验证方法时独立编写虚构输入，不以换名、换编号替代重新设计。
2. **渐进披露**：`SKILL.md` 保持短小；细节放到 `references/`，并按任务类型逐个读取。
3. **发行物为资产**：HTML Studio 发行文件放在 Skill 的 `assets/` 下，作为可复制模板，不作为自动加载上下文。
4. **目标工作区自治**：Skill 只负责路由和初始化；编辑、导出和写回遵循目标工作区自己的 `AGENTS.md` 与协议。
5. **单写者**：不要在维护源内运行或编辑用户的演示内容；先复制到任务自有目录。
6. **单一维护源**：入口和参考文档在本目录维护，安装版 `SKILL.md` 与 `references/*.md` 由模板生成。本机安装版有改良时，只回收审查过的模板差异，不复制整个已安装目录或其中的生成资产。
7. **培训流程只接契约**：备课与课程主文档由上游维护；Studio 只实现已确认的目标页面组。[制作指引](references/training-slide-production.template.md)独立可用，不打包也不强制安装 `$training-slide-copy`。

## 协作 SOP 与角色

[协作 SOP](references/sop/README.md)定义目标工作区、工单与 Skill 的优先级。章工单定授权上限，批次任务包按阶段给执行范围；逐页稿和 Studio 实际页面分别实做、分别确认，只维护各自当前产物。复审只抽取当前门禁卡；八条走查只供另行发起的校准，输入和答案均不进生产读集，也不证明 Harness 的权限约束或 Studio 的正式批次写入能力。同一发行的工作区与安装版包含同一套参考，既有工作区仍以其入口所指版本为准。播放、导出、纯排版和单对象交接保持原最小读集。

## 中文文案指引与依赖

Studio Skill 入口内置简短的 Elite 写作基线；涉及高管、决策者或客户的中文演示文案时，动笔或审校前再读随包的 [Elite 完整演示指引](references/elite-business-style.template.md)。纯排版、播放、导出及维护不读完整指引。未安装 Studio Skill 的 Agent 可从工作区 `AGENTS.md` 路由到同一指引。

独立 `$elite-business-style` 与 Studio 随包版共享[通用写作原则](references/elite/core.md)、演示指引和按需读取的商务与 CEO 采访参考。两边各自通过入口按场景加载，安装包内带齐引用。`$training-slide-copy` 管课程内容与契约，Elite 管表达，Studio 管页面实现、审批写回与交付。共享内容维护在本目录，独立版可保留本机专用素材。

制作或复审商业计划、产品方案或合作汇报时，按需读[商业演示制作与复审](references/business-deck-production.template.md)，不把布局、动画和复审细则加载到纯文案任务中。

润色或审校已有中文演示文案、讲者备注时，按需读[随包 Humanizer-zh 指引](references/humanizer-zh/README.md)。工作区与安装版均附原文和 MIT 许可证，可独立使用。审校只给意见，改稿仍按工作区的授权与写回流程。

## 构建流程

```text
html-presentation-studio/
├── SKILL.md
├── SHARING.md
├── agents/openai.yaml
├── references/*.md
├── references/elite/*.md
├── references/humanizer-zh/
├── references/sop/*.md
└── assets/html-presentation-studio-template/
```

1. 创建上述目录。
2. 将本目录中的模板文件复制到对应位置并去掉 `.template` 后缀。原样复制 `references/elite/`、`references/humanizer-zh/` 和 `references/sop/`，使相对链接在源码与安装版中都能解析。
3. 从干净的 HTML Studio 发行文件生成 `assets/html-presentation-studio-template/`。排除 `.runtime/`、`.agent-state/`、`dist/`、`.DS_Store`、导出件和本机状态。
4. 保留字体与许可证、`templates/` 初始化样板、工具与工作台源码。保留已预构建的 ProseMirror 模块、适配器和许可文件，以及供维护者重建的构建脚本。Skill 资产另从同版源码补齐 `package-lock.json`；不要假定 `npm pack` 会带上锁文件。
5. 校验 Skill frontmatter、`openai.yaml` 和相对路径。
6. 复制 `assets/` 模板到临时目录，运行 `npm run check` 和 `npm test`。
7. 涉及 UI 改动或视觉交付时，启动本地服务并按目标任务的验收要求检查浏览器渲染。

## 推荐验收

- Skill 配置校验：frontmatter 有唯一 `name`、有效 `description`，无未替换占位符。
- 调用策略：`allow_implicit_invocation: true`，且支持 `$html-presentation-studio` 显式调用。
- 模板自测：临时副本通过 `npm run check` 与 `npm test`。
- 角色路由：同一发行的 `references/sop/` 在工作区包与 Skill 参考目录逐字节一致；变动称谓要核对[权威术语表](references/sop/roles-and-handoff.md)、阶段卡和判例。实测目标客户端按任务包接续，至少检查无逐页稿确认、无正式批量入口及单对象提案三条不得写回的路径。静态检查不算客户端实测。
- 可移植性：配置和分享文档不含用户主目录、机器名、本机端口承诺、私有项目名或本地会话 ID。
- 规则去项目化：对照改动所依据的项目材料，查专名、页 ID、原句和可辨认的场景与依赖组合，不只扫关键词；验证生产任务包未引用走查输入或答案，走查逐例发，盲测不附答案。
- 分层报告：配置校验、结构/功能测试、浏览器视觉检查、人工视觉验收分别记录。
