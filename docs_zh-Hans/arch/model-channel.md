# 模型通道规范

[回到总纲](../architecture.md)

- [TUI 通道规范](tui-channel.md)
- [工具设计](tools.md)
- [技能加载机制](skill-tree.md)

[检索方式]: tools.md#通过-frontmatter-检索技能
[取用规则]: tools.md#取用规则
[失败证据章节]: ../architecture.md#失败携带结构化证据
[预览工具样式]: tui-channel.md#预览工具样式
[`skillTool.skillTree.enabled`]: ../configuration.md#配置项

## 参数定义

### 清点工具参数

| 工具 | 参数 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- | --- |
| `list_skills` | `location` | `global` \| `general` \| `project` \| `package` \| `temp` \| 自定义发现路径 | 否 | 只清点该位置；省略为全部发现路径 |
| | `detail` | `boolean` | 否 | 每条附上该技能的 description |
| `list_skill_tags` | `location` | 同上 | 否 | 同上 |
| `list_skill_files` | `id` | `string` | 是 | 技能 ID，忽略后缀 `/{type}/{filename.ext}` |

### 预览工具参数

| 参数 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 技能 ID；带 `/{type}/{filename.ext}` 时预览相关文件 |
| `section` | `string \| number \| (string \| number)[]` | 否 | 在扩展名为 `.md`（不区分大小写）的文件中选择章节；可以传入章节名、层级序号或列表，省略则列出章节树。其他文本文件忽略此参数并展示完整原文 |
| `subsectionVisibility` | `"hide" \| "tree" \| "expand"` | 否 | 控制选定 Markdown 章节的子章节展示方式，默认为 `"tree"`；与 `section: "0"` 组合时 `expand` 展示整篇文件。其他文本文件忽略此参数 |

`section` 只需要输入 Markdown 文件中的章节名，不需要前缀 `#`。
点明常见的适用范围章节，如 `When to Use`。

在 Markdown 文件中，`section` 省略或为空列表时展示完整章节树，`subsectionVisibility` 不改变该输出。
读取整篇 Markdown 文件时，传 `section` 为 `"0"`（一级标题）并令 `subsectionVisibility` 为 `"expand"`，无需逐条列出标题。
其他文本文件忽略 `section` 和 `subsectionVisibility`，始终展示完整原文。

### 检索工具参数

| 参数 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `filter` | `Record<string, string \| string[]>` | 是 | Frontmatter 过滤器，键为点路径 |
| `location` | 同清点工具的 `location` | 否 | 同清点工具的 `location` |

`filter` 每个键的值取三种写法，详见[检索方式]。

### 加载、卸载工具参数

| 工具 | 参数 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- | --- |
| `import_skill` | `id` | `string` \| `string[]` | 是 | 要加载的技能 ID，或 ID 列表 |
| `cancel_skill` | `id` | `string` \| `string[]` | 是 | 要卸载的技能 ID，或 ID 列表 |

### 管理工具参数

| 工具 | 参数 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- | --- |
| `create_skill` | `id` | `string` | 是 | 技能 ID |
| | `content` | `string` | 是 | 完整 SKILL.md 正文，逐字写入 |
| `rename_skill` | `id` | `string` | 是 | 现有技能 ID |
| | `name` | `string` | 是 | 新名 |
| `remove_skill` | `id` | `string` | 是 | 要移除的技能 ID |

## 工具输出结果

模型通道由工具消息的 `content` 承载：`content` 进入模型上下文，`details` 仅供卡片与结构化消费。
`content` 同时会作为 TUI 通道中的 `{output}` 要素。

预期失败返回 `isError: true` 不抛出，`details` 同样供失败使用。
失败处理方式详见总纲中的[失败证据章节]。

空态同 TUI 侧 `{answer}`。

### 清点工具输出

展示查找到的文件列表：

| 对象 | 条目格式 |
| --- | --- |
| 技能 | `[{skill-id}] {/path/to/SKILL.md}` |
| 文件 | `[{skill-id}] {/path/to/filename.ext}` |
| 标签 | `{tag}` |

> [!IMPORTANT]
> 标签不会以列表展示，而是合并到同一行，通过 `,` 连接。

当清点对象是单文件技能时，不可能存在相关文件。
这种情况会输出 `Single file skill has no related files`。

### 预览工具输出

展示读取文件的信息和内容：

```text
[{skill-id}] {/path/to/filename.ext}
Total Lines: {n}
Total Bytes: {m}
Created At: {datetime}
Updated At: {datetime}
======
{fullTextOrSections}
======
```

首行为来源行：`{skill-id}` 是实际解析出的技能 ID，按[取用规则]折叠；`{/path/to/filename.ext}` 是本次读取的绝对文件路径。
来源行位于统计之前；阅读量计数见[预览工具样式]。
空文件在来源行之后仍为空态 `Nothing to view`。

对扩展名不是 `.md`（不区分大小写）的文本文件，工具忽略 `section` 和 `subsectionVisibility`，在分隔符之间逐字显示完整原文；原文中的换行与行尾空格均保留，不会进行章节识别或输出章节选择警告。

对扩展名为 `.md`（不区分大小写）的文件，`{fullTextOrSections}` 展示选定章节列表，每个单元的格式为：

```text
{sectionTitle}

{sectionContent}

{subSectionLines}
```

子章节展示由 `subsectionVisibility` 决定：

| 值 | `{subSectionLines}` |
| --- | --- |
| `hide` | 不显示 |
| `tree` | 列出全部后代章节的标题，形式仍然为章节树 |
| `expand` | 展示全部后代章节的标题与正文，标题不附序号 |

`expand` 将选定章节及其全部后代按正文顺序展示，重叠选择覆盖的同一章节只展示一次。
`hide` 与 `tree` 不扩展选定章节的正文范围，另行选定的子章节仍作为独立单元展示。

章节树的每条信息遵循格式 `{ordinal}:{sectionTitle}`。
`{ordinal}` 是标题的**层级序号**（outline numbering，大纲编号）：一级标题（`#`）固定为 `0`；二级标题（`##`）为普通序号，从 `1` 起按源码顺序计数；三级标题（`###`）在父序号后追加 `.n`；四级标题（`####`）再追加一段 `.n`；依此类推。
该编号与标题的物理行号无关，也不要求标题连续。

在 Markdown 文件中存在多项选择时，匹配失败的项不会出现在选定章节中，而是在第二个分隔符后展示列表：

```text
[WARN] Some section selections failed:
"{sectionSelector}": {ERROR_CODE}; {description}
"{sectionSelector}": {ERROR_CODE}; {description}
……
```

`{description}` 用来统一表述其他信息，在没有更多细节的情况下不展示。

> [!IMPORTANT]
> 展示正文或章节树时，`{sectionTitle}` 保留 `#` 符号；警告中的 `{sectionSelector}` 为请求的章节名或层级序号。

### 检索工具输出

展示检索到的技能列表，条目格式为：

```text
[{skill-id}]
{frontmatter}
```

> [!IMPORTANT]
> `{frontmatter}` 为 Frontmatter 完整原文

### 加载、卸载工具输出

加载卸载的结果遵循格式：`{action} [{skill-id}]`。
批量处理则显示为 `{action} [{skill-id}][{skill-id}]...`。

所有动作如下：`Loaded`、`Refreshed`、`Unchanged`、`Unloaded`。

### 增删改工具输出

`create_skill` 的结果为实际写入路径：`Actual Wrote Path: {/path/to/filename.ext}`。

对象为**相关文件**时，另两工具的输出格式为：`Removed/Moved: {/path/to/filename.ext}`。
对象为**技能**时，这两工具的输出如下。

`remove_skill` 的结果展示技能路径与删除的文件：

```text
Removed folder: {/path/to/skill}
Removed files:
- {/path/to/SKILL.md}
- {/path/to/file}
- ...
```

`rename_skill` 的结果展示技能路径与移动的文件：

```text
Moved path: {/path/to/skill} → {/path/to/new/skill}
Moved files:
- {/path/to/skill/SKILL.md} → {/path/to/new/skill/SKILL.md}
- {/path/to/file} → {/path/to/new/file}
- ...
```

### 失败时的工具输出

失败时，工具输出遵循如下结构：

```text
ErrorCode: {}
Reason: {}
Suggestion: {}
```

> [!IMPORTANT]
> 若需用户手动操作（重启、授权、外部控制），则在 `Suggestion` 中告知代理上报理由、提醒其上报。

## 追加引导

Pi 的原生指引教模型用 `read` 载入技能，而 `read` 截断长文件。
工具描述无法压过系统提示里的原生指引，系统提示追加是能压过它的通道。

追加提示指明换向理由，原文如下：

```text
Load skills with skill tools. Read tool will truncate long files and repeat contents you already have.
A load's result names only the ids it applied to; the body is not in it.
The body is mounted in the system prompts as a `<SKILL id="…" path="…">` block, republished on every change to the loaded set.
Read the skill there before acting on it, and do not open its file again.

That's why skill tools ensure context uniqueness of skill documents. Feel free to use skill tools.

Skill IDs use `{position}:{skill-name}/{type}/{filename.ext}`.
`{position}:` is optional; add it when skills share one name.
`/{type}/{filename.ext}` is optional; add it when the ID points at a related file instead of the skill's main document.
```

当 [`skillTool.skillTree.enabled`] 为 `false` 时，技能加载工具不注册，追加引导会更换为：

```text
Read skills with `preview_skill`.
This put reading range in precise control, avoiding partially lost.

Read related skills before acting on it.
Preview heading tree to check what you need.

Skill IDs use `{position}:{skill-name}/{type}/{filename.ext}`.
`{position}:` is optional; add it when skills share one name.
`/{type}/{filename.ext}` is optional; add it when the ID points at a related file instead of the skill's main document.
```
