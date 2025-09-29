# project-files-exporter

基于 `.gitignore` 规则导出的项目源文件归档工具。能够生成目录树以及全部文件内容，方便在代码审查、问题排查或离线备份场景下一次性收集项目文件。

## 安装与构建

- 本地开发：
  1. `pnpm install`
  2. `pnpm run build`
- 通过脚本执行（无需全局安装）：`pnpm run export -- [选项]`
- 直接调用编译产物：`node dist/index.js export [选项]`
- 若需全局使用，可在本地链接：
  1. `pnpm link --global`
  2. 之后在任意目录执行 `project-files-export export`

## 基本用法

```bash
project-files-export export [选项]
```

默认在当前目录生成 `project_files.txt`，包含：

1. 根目录的层级结构图（基于 ASCII 树）。
2. 所有匹配文件的完整内容，逐个以 `path: 相对路径` 标记。

## 选项说明

| 选项 | 含义 | 默认值 |
| --- | --- | --- |
| `-r, --root <path>` | 指定要导出的项目根目录 | `.` |
| `-o, --output <file>` | 指定输出文件路径 | `project_files.txt` |
| `-i, --ignore <pattern...>` | 追加忽略规则，可多次传入或使用逗号分隔 | 无 |

### 忽略规则

- 内置忽略：`.git/`、`node_modules/`、`.vscode/` 等常见目录会自动跳过。
- `.gitignore`：自动合并项目根目录的配置，遵循与 Git 相同的匹配方式。
- 输出文件：`project_files.txt` 以及通过 `--output` 指定的路径会被自动忽略，避免在后续导出时被再次收集。
- 额外规则：通过 `-i` / `--ignore` 添加的模式会在上述规则之后生效。

示例：忽略 `coverage` 与临时目录，可执行：

```bash
project-files-export export -i "coverage/**" -i "tmp/**"
```

或一次传入多个：

```bash
project-files-export export -i "coverage/**,tmp/**"
```

## 运行示例

```bash
# 在当前项目根目录导出
project-files-export export

# 指定导出根目录和输出文件
project-files-export export \
  --root ../my-project \
  --output ~/Desktop/my-project.txt

# 结合脚本
pnpm run export -- --output docs/files.txt
```

执行成功后，终端会展示 `导出完成: <输出路径>`，并在对应位置生成文本文件。

## 输出解析

- 文件首行 `path: .` 表示当前导出根目录。
- 目录树采用 `├──` / `└──` 结构，可快速在文本查看整体结构。
- 每个文件内容块以前缀 `path: 相对路径` 区隔，便于全文检索。

## 故障排查

- **未生成文件**：确认 `--output` 指定目录存在写入权限。
- **文件缺失**：检查 `.gitignore` 或传入的忽略规则，确保没有被误排除。
- **性能问题**：大型仓库建议提前过滤不必要的目录（如构建产物、二进制文件）。

## 开发者提示

- 逻辑入口位于 `src/index.ts`，使用 `commander` 管理 CLI。
- 新增功能时建议复用现有的遍历与输出函数，保持目录结构与 `TreeNode` 定义一致，便于长期维护。
