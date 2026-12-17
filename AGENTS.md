# HTML Studio 项目入口

在本包根目录工作，遵循[本包宪法](CONSTITUTION.md)。只使用本包规则与路径，不依赖父项目、模型厂商或全局配置。

| 任务 | 最小读集 |
|---|---|
| 打开、编辑、播放审阅或导出 | [README](README.md) |
| 分章分工、门禁复审或按章回执返修 | [协作 SOP](skill/references/sop/README.md) → 章工单、当前批次任务包和对应复审卡；普通制作、播放、导出及单对象提案不加载整套流程 |
| 把已确认的课程 Markdown 落成 Studio 页面组 | [培训页面制作指引](skill/references/training-slide-production.template.md) → 指定组的逐页契约和目标工作区实体，不扩展到相邻组 |
| 单对象 Agent 交接 | [协议](agents/protocol.md) → 指定的 `.runtime/requests/<id>.json`；回执已含目标对象，不预读整页或源码 |
| 某页内容或叙事 | [叙事索引](STORYLINE.md) → [清单](deck.manifest.json) → 目标页；仅在需要分节意图时读对应 `section.md` |
| 撰写或审校面向高管、决策者或客户的中文演示文案，或工单明确采用 Elite | 动笔前读[随包 Elite 指引](skill/references/elite-business-style.template.md)；已读同版指引不重复加载，不依赖本机另装 Skill |
| 制作或复审商业计划、产品方案或合作汇报 | [商业演示制作与复审](skill/references/business-deck-production.template.md) → 仅看目标页、原意见及约定交付面；不加载培训或章协作全套 |
| 润色、审校已有中文演示文案或讲者备注 | [随包中文润色与审校指引](skill/references/humanizer-zh/README.md) → 只读指定范围；仅审校时给建议，不写回 |
| 跨页交接、规格或叙事新鲜度 | [上下文同步](README.md#写回后的-agent-上下文) → 工具栏「同步上下文」或 `npm run context -- check` / `sync` → `.runtime/context/PAGE-FACTS.md`；待复核时只核对相关实体与叙事 |
| 初始化或复用本包 | [复用步骤与模板](README.md#复用于下一个项目)；模板不是当前项目事实 |
| 打包或部署到其他 Harness | [跨 Harness 部署](agents/deployment.md) → 按需读[客户端入口](agents/protocol.md) |
| 构建、分享或配置 Codex Skill | [Skill 索引](skill/README.md) → 对应配置文件；只做发行与校验，不把本机路径写进规则 |
| Git 日常维护、提交或发布 | [Agent Git 维护原则](agents/git.md) |
| 主题或结构开发 | 主题先读[设计标准](agents/design.md)；结构先定位 [模型与渲染器](workbench/model.mjs)，再按需求读取调用处 |

- `deck.manifest.json`、`STORYLINE.md` 与 `sections/` 指向当前内容；发行包的初始内容是可运行示例，不是项目规则。`templates/` 仅供初始化，不作为当前索引或任务上下文。
- 页实体内的 `slide-model` 是唯一内容维护源；展示 DOM 由模型渲染，不单独手改。浏览器草稿与导出都不是写回；结构开发前确认没有未处理的草稿，不绕过源版本检查。
- 单对象交接优先走协议与指定回执，不叠加章协作或额外文案读集。只返回目标对象的 JSON 提案，不自行写回、不执行外部命令、不调用其他 Agent。提案与其他项目的编辑请求不可互换。
- 保持包内默认色板与字体；不引入 CDN、全局插件或云端写回。
- 修改模型、页面或工具后运行 `npm run check` 和 `npm test`；影响 UI/布局时另做浏览器检查。结构、功能与人工视觉验收分别报告。
