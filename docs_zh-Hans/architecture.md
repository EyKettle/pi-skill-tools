# skill-tools 架构总纲

[English](../docs/architecture.md) | 中文

本文档整理基本功能的架构设计、项目模块拓扑与工程纪律。
如要查看具体功能的架构设计，访问如下文档：

- [工具设计](arch/tools.md)
- [技能加载机制](arch/skill-tree.md)
- [TUI 通道规范](arch/tui-channel.md)
- [模型通道规范](arch/model-channel.md)

[`skillTool.registry.disable`]: configuration.md

## 发现路径

> [!IMPORTANT]
> 暂时不兼容完整的 Pi 原生发现路径

内置五种发现路径：

| 标识符 | 路径 |
| --- | --- |
| `global` | `{agent_dir}/skills`、`~/.agents/skills`（按顺序扫描） |
| `general` | `~/agents/skills` |
| `project` | `{cwd}/.pi/skills` |
| `package` | `{agent_dir}/npm/node_modules/{pkg}` / `{cwd}/.pi/npm/node_modules/{pkg}` 中符合发现模式的路径 |
| `temp` | `{agent_dir}/extensions/{ext}` 中符合发现模式的路径 |

内置发现位置中，`global` 的 `{agent_dir}/skills` 优先于 `~/.agents/skills`；同名技能由先扫描到的位置胜出。`general` 用于用户 home 下的 `~/agents/skills`，可用 `general:<name>` 明确寻址。

### 发现模式

对于指明发现路径是子路径的标识符，其发现路径不无条件等同上述路径本身，发现路径的选择取决发现模式。

对于 `package` 与 `temp`，它的发现模式如下：

1. `*/SKILL.md`：一级子路径下有技能文档，父路径为发现路径，一级子路径为技能名称。
2. `skills/*/SKILL.md`：标准包装技能，`skills/` 为发现路径，`skills/` 的子路径为技能名称。
3. `skills/*.md`：单文件技能，`skills` 为发现路径，文件名为技能名称。

所有模式均在表中路径及以下匹配，父路径始终不逃逸。
模式 2 与模式 3 同[技能路径兼容性](#技能路径兼容性)的定义。

> [!NOTE]
> `global`、`project` 与 `general` 没有指定发现路径为子路径，三者的发现路径即表中路径本身。

### 禁用特定发现路径

通过 [`skillTool.registry.disable`] 可手动禁用的特定发现路径。
该配置项的值为已注册发现路径的标识符（包含上述五种）。

被该配置项禁用的位置视为未注册：

- 清点不列出该位置的技能
- 预览、加载与管理把该位置的 ID 报为位置未知，证据同时列出已注册的位置与被禁用的位置

## 技能路径兼容性

在发现路径下，以下两种形式均可被识别为技能：

1. `{skill-name}/SKILL.md`：标准包装技能。
2. `{skill-name}.md`：单文件技能。

采用形式 2 的技能，在清点相关文件时会提醒其为单文件技能。

## 职责边界

> [!IMPORTANT]
> 模块职责与模块间允许的依赖构成设计约束。
> 文件布局、内部类型与辅助符号用于定位实现，随实现更新，不构成向下兼容承诺。

### 拓扑关系

<!--Outdated-->

```text
skill-tools/
├── index.ts                      接线：导出 createPlugin(pi)
├── src/
│   ├── plugin/                   构建 Pi 插件
│   │   ├── plugin.ts             宿主动态导入、装配、注册
│   │   ├── hooks.ts              会话钩子
│   │   ├── commands.ts           /skill:* 命令
│   │   └── settings.ts           settings.json → 解析后的配置
│   ├── tools/                    工具组合
│   │   ├── types.ts              ToolDeps、SkillTreeToolDeps、ToolOutcome
│   │   ├── common.ts             跨工具的复合：ID 解析、批量归一
│   │   ├── list-skills.ts
│   │   ├── list-skill-tags.ts
│   │   ├── list-skill-files.ts
│   │   ├── preview-skill.ts
│   │   ├── search-skill.ts
│   │   ├── import-skill.ts
│   │   ├── cancel-skill.ts
│   │   ├── create-skill.ts
│   │   ├── rename-skill.ts
│   │   └── remove-skill.ts
│   ├── skill-tree/               已加载技能状态
│   │   ├── types.ts              StateEntry、LoadedSet、SkillTree
│   │   ├── state.ts              状态值与列表代数
│   │   ├── delta.ts              行级差分与中止闸
│   │   ├── log.ts                提交条目与折叠
│   │   ├── block.ts              <SKILL/> 块
│   │   └── assembly.ts           写入序、导航、偏离修复、上报
│   ├── discovery/                技能目录与寻址
│   │   ├── types.ts              Index、RegistryEntry、SkillStorage
│   │   ├── registry.ts           索引构建
│   │   ├── skill-id.ts           ID 语法与解析
│   │   └── frontmatter.ts        YAML 元数据
│   ├── files/                    文件读取
│   │   ├── read.ts               防逃逸、整份读取、二进制嗅探
│   │   ├── list.ts               目录遍历
│   │   └── section.ts            章节抽取
│   ├── management/               技能写操作
│   │   ├── types.ts              ManagementPorts
│   │   ├── support.ts            可写判定、文件枚举、行数
│   │   ├── create.ts
│   │   ├── rename.ts
│   │   └── remove.ts
│   ├── tui-channel/              TUI 通道
│   │   ├── types.ts              传输载荷家族
│   │   ├── payload.ts            构造与守卫
│   │   ├── presentation.ts       行投影
│   │   ├── cards.ts              逐工具卡片
│   │   └── status.ts             状态栏
│   ├── model-channel/            模型通道
│   │   ├── output.ts             逐工具输出文本
│   │   ├── failure-text.ts       ErrorCode / Reason / Suggestion
│   │   └── guidance.ts           系统提示追加
│   ├── failure/                  失败词汇
│   │   ├── types.ts              Failure、FailureCode
│   │   ├── codes.ts              闭集与恢复文本
│   │   └── create.ts             Failure 构造
│   ├── shared/                   跨模块共用的形状判定
│   │   └── predicates.ts         类型谓词，无依赖
│   └── deps/                     宿主边界
│       ├── pi-tui.ts
│       ├── pi-theme.ts
│       └── tail-prompt.ts
└── tests/                        与 src 同构
```

```mermaid
graph LR
  index["index.ts"] --> plugin["plugin/"]

  plugin --> tools["tools/"]
  plugin --> skilltree["skill-tree/"]
  plugin --> discovery["discovery/"]
  plugin --> model["model-channel/"]
  plugin --> tui["tui-channel/"]
  plugin --> files["files/"]
  plugin --> management["management/"]
  plugin --> shared
  plugin --> deps["deps/"]

  tools --> discovery
  tools --> files["files/"]
  tools --> management["management/"]
  tools --> skilltree
  tools --> tui["tui-channel/"]
  tools --> model
  tools --> failure["failure/"]

  discovery --> failure
  discovery --> shared["shared/"]
  files --> failure
  management --> discovery
  management --> failure
  skilltree --> discovery
  skilltree --> failure
  skilltree --> model["model-channel/"]
  tui --> deps
  tui --> failure
  tui --> shared
  model --> failure
```

> [!NOTE]
> 模块之间的依赖单向，无环。
> 箭头自主向被依赖方。

`tools/` 是全系统唯一的组合层：它同接两条通道与四个领域模块，两条通道不反向依赖它。
`plugin/` 是唯一同时接触宿主与全部模块的地方，`index.ts` 只调用它。
插件的初始化时机见[配置读取与生效](configuration.md#配置读取与生效)。
会话钩子将处理器的返回值交回宿主，异步处理返回的 Promise 由宿主等待。

### 模块职责

| 模块 | 职责 | 对外关键符号 | 依赖 |
| --- | --- | --- | --- |
| `plugin/` | 构建 Pi 插件：宿主动态导入、装配、注册工具、钩子与命令 | `createPlugin`, `ResolvedConfig` | `tools/`, `skill-tree/`, `discovery/`, `files/`, `management/`, `model-channel/`, `tui-channel/`, `shared/`, `deps/` |
| `tools/` | 定义所有工具：参数约束、编排逻辑、两通道接线 | `ToolDeps`, `SkillTreeToolDeps`, `ToolOutcome`, `define*Tool` | `discovery/`, `files/`, `management/`, `skill-tree/`, `tui-channel/`, `model-channel/`, `failure/` |
| `skill-tree/` | 已加载技能状态：两层存储、差分、折叠、写入序、导航、挂载 | `createSkillTree`, `SkillTree`, `SkillTreePorts`, `StateEntry`, `ChangeRow` | `discovery/`, `failure/`, `model-channel/` |
| `discovery/` | 定义 ID 语法、技能身份解析、索引构建、Frontmatter 解析 | `buildIndex`, `Index`, `RegistryEntry`, `parseSkillId`, `formatSkillId`, `resolveSkillId`, `matchesFrontmatter`, `parseFrontmatterBlock`, `collectTags` | `failure/`, `shared/` |
| `files/` | 安全读取、目录遍历、建立章节索引、解析章节选择、按可见范围产生章节投影与来源行计数 | `resolveSkillFile`, `readSkillFile`, `listSkillFiles`, `parseSections`, `selectSections`, `projectSections`, `SUBSECTION_VISIBILITIES`, `SubsectionVisibility` | `failure/` |
| `management/` | 技能写操作：创建、重命名、移除，含原子写与覆盖保护 | `createSkill`, `renameSkill`, `removeSkill`, `ManagementPorts` | `discovery/`, `failure/` |
| `tui-channel/` | TUI 通道：传输载荷家族、行投影、逐工具卡片、状态栏 | `TransportPayload`, `build*Payload`, `presentRow`, `renderStatus` | `deps/`, `failure/`, `shared/` |
| `model-channel/` | 模型通道：逐工具输出文本、失败文本框架、系统提示追加 | `*Text`, `failureText`, `GUIDANCE_TEXT`, `PREVIEW_GUIDANCE_TEXT` | `failure/` |
| `failure/` | 定义异常类别、结构化证据与恢复动作 | `FAILURE_CODES`, `FailureCode`, `Failure`, `createFailure`, `recoveryFor` | 无 |
| `deps/` | 宿主取值边界：宿主值的唯一具名取得处 | `Text`, `Box`, `Container`, `visibleWidth`, `sliceByColumn`, `ThemeFg`, `TAIL_PROMPT_*` | 无 |
| `shared/` | 跨模块共用的类型谓词：两个互不依赖的模块对同一种形状的判定 | `isRecord` | 无 |

一个目录一个职责，模块的契约就是它导出的符号。

安全与性能算法——路径防逃逸、二进制嗅探、整份读取、原子写、差分中止闸——留在 `files/`、`management/`、`skill-tree/` 内。
它们不随功能变动而改变，也不造成功能变动，仅遵循编码原则与相关官方规范，本文因此不解释其实现。

## 错误处理

### 失败携带结构化证据

失败不抛出，而返回 `isError: true`。

Pi 在抛出时用 createErrorToolResult 顶替结果，其 details 为 {}。
返回式则保留 details 与 structuredContent，而模型看到的 content 与抛出完全相同。

因此失败的 details 与成功同构，终端渲染层直接从结果取用，不需要额外通道。

抛出仍留给非预期错误，由框架兜底。

### 闭集错误码体系

以功能为类别，逐类穷举异常。
一个码对应一种异常，不描述具体发生了什么：具体信息进证据，恢复是可执行的下一步。

同一恢复覆盖的情形合成一个码，差异进证据。
不可达的异常，以及代理无法处置、只能上报的异常，不设码。

| 功能 | 码 | 异常 | 证据 | 恢复 |
| --- | --- | --- | --- | --- |
| 寻址 | `ID_NAME_INVALID` | 名称部分为空，或含 `^[a-z0-9-]+$` 以外的字符 | 原输入 | 名称只含小写字母、数字与连字符 |
| 寻址 | `ID_LOCATION_UNKNOWN` | 位置前缀不是已注册的发现路径，或该位置已被禁用 | 已注册的位置与被禁用的位置 | 唯一时省略前缀；被禁用时在配置中移除该位置的 `disable` 项 |
| 寻址 | `ID_NOT_FOUND` | 索引里没有该技能 | 名称最接近的若干技能 | 用 `list_skills` 或 `search_skill` 找到名称 |
| 寻址 | `ID_AMBIGUOUS` | 同名技能出现在多个位置 | 每个候选的完整 ID | 用带位置前缀的完整 ID 重试 |
| 寻址 | `REF_PATH_INVALID` | 相关文件路径是绝对路径，或越出技能目录 | 原输入 | 用技能目录内的相对路径 |
| 读取 | `PATH_NOT_FOUND` | 目标不存在 | 绝对路径 | 用 `list_skill_files` 确认可用文件 |
| 读取 | `READ_FAILED` | 目标存在但读不出 | 绝对路径与底层错误 | 检查该路径的权限；读不出时该技能不可用 |
| 读取 | `FILE_NOT_TEXT` | 目标是二进制 | 绝对路径 | 不要用本工具读取二进制文件 |
| 章节选择 | `SECTION_NOT_FOUND` | 合法选择器在当前文档中没有匹配到标题 | 文件绝对路径、原始选择器，保留名称 / 数字的类型区别 | 省略 `section` 查看目录，再使用有效名称或层级序号 |
| 章节选择 | `SECTION_AMBIGUOUS` | 名称匹配多个章节，无法确定唯一对象 | 文件绝对路径、原始名称、按源码顺序排列的候选标题及层级序号 | 从已提供候选中选择层级序号重试 |
| 检索 | `FILTER_INVALID` | 过滤值不是合法正则 | 过滤键与模式 | 修正模式，或改用字符串包含 |
| 加载 | `BATCH_EMPTY` | 批量操作没有给出任何 ID | 无 | 至少给出一个 ID |
| 加载 | `NOT_LOADED` | 取消的身份不在加载树里 | 该 ID 与当前已加载的 ID | 用 `/skill:loaded` 确认后再取消 |
| 管理 | `LOCATION_READ_ONLY` | 目标位置不可写 | 位置 | 改用可写位置，或把该位置改为可写 |
| 管理 | `TARGET_EXISTS` | 索引里已有同名技能，或磁盘上已有同名目标 | 冲突对象的 ID 或绝对路径 | 换一个名称，或先移除既有对象 |
| 管理 | `WRITE_FAILED` | 写入、移动或删除失败 | 绝对路径与底层错误 | 检查权限与可用空间后重试 |
