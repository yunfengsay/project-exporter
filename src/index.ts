import { Command } from 'commander';
import { promises as fs } from 'fs';
import path from 'path';
import ignore, { Ignore } from 'ignore';

interface ExportOptions {
  root: string;
  output: string;
  extraIgnores: string[];
}

interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  files: string[];
}

const DEFAULT_OUTPUT = 'project_files.txt';
const IGNORED_ALWAYS = [
  '.git/',
  '.svn/',
  '.hg/',
  'node_modules/',
  '.idea/',
  '.vscode/',
  '.mcp_index/',
  '.mcp_index_ts/',
  DEFAULT_OUTPUT
];

const program = new Command();

program
  .name('project-files-export')
  .description('导出项目源文件并生成 project_files.txt，遵循 gitignore 规则。');

program
  .command('export')
  .option('-r, --root <path>', '项目根目录', '.')
  .option('-o, --output <file>', `输出文件路径 (默认 ${DEFAULT_OUTPUT})`, DEFAULT_OUTPUT)
  .option('-i, --ignore <pattern...>', '额外忽略规则（支持 glob，支持多次传入）', collectIgnore, [])
  .action(async (cmdOptions) => {
    const options: ExportOptions = {
      root: path.resolve(cmdOptions.root),
      output: path.resolve(cmdOptions.output),
      extraIgnores: cmdOptions.ignore ?? []
    };
    try {
      await runExport(options);
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  });

async function runExport(options: ExportOptions) {
  const { root, output } = options;
  const ignoreMatcher = await buildIgnoreMatcher(root, output, options.extraIgnores);
  const tree = await buildTree(root, ignoreMatcher);
  const fileList = await listFiles(root, ignoreMatcher);
  const treeString = renderTree(tree);
  const fileContents = await collectFileContents(root, fileList);
  const payload = composeOutput(treeString, fileContents);
  await fs.writeFile(output, payload, 'utf-8');
  console.log(`导出完成: ${output}`);
}

async function buildIgnoreMatcher(root: string, outputPath: string, extraPatterns: string[]): Promise<Ignore> {
  const ig = ignore();
  ig.add(IGNORED_ALWAYS);
  const gitignorePath = path.join(root, '.gitignore');
  try {
    const data = await fs.readFile(gitignorePath, 'utf-8');
    const patterns = data
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map(toPosix);
    if (patterns.length) {
      ig.add(patterns);
    }
  } catch (error: unknown) {
    if (!(error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT')) {
      throw error;
    }
  }
  const relativeOutput = path.relative(root, outputPath);
  if (relativeOutput && relativeOutput !== '' && relativeOutput !== DEFAULT_OUTPUT) {
    ig.add(toPosix(relativeOutput));
  }
  if (extraPatterns.length) {
    ig.add(extraPatterns.map(toPosix));
  }
  return ig;
}

async function buildTree(root: string, ig: Ignore) : Promise<TreeNode> {
  const node: TreeNode = {
    name: path.basename(root) || '.',
    path: '.',
    children: [],
    files: []
  };
  await walkDirectory(root, '.', node, ig);
  return node;
}

async function walkDirectory(root: string, relative: string, parent: TreeNode, ig: Ignore) {
  const absolute = path.join(root, relative === '.' ? '' : relative);
  const entries = (await fs.readdir(absolute, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const directories: TreeNode[] = [];
  const files: string[] = [];
  for (const entry of entries) {
    const relPath = relative === '.' ? entry.name : path.posix.join(relative, entry.name);
    if (shouldSkip(relPath, entry.isDirectory(), ig)) {
      continue;
    }
    if (entry.isDirectory()) {
      const child: TreeNode = {
        name: entry.name,
        path: relPath,
        children: [],
        files: []
      };
      await walkDirectory(root, relPath, child, ig);
      directories.push(child);
    } else if (entry.isFile()) {
      files.push(relPath);
    }
  }
  parent.children.push(...directories);
  parent.files.push(...files);
}

function shouldSkip(relativePath: string, isDirectory: boolean, ig: Ignore): boolean {
  const normalized = toPosix(relativePath);
  if (isDirectory) {
    return ig.ignores(`${normalized}/`);
  }
  return ig.ignores(normalized);
}

async function listFiles(root: string, ig: Ignore): Promise<string[]> {
  const files: string[] = [];
  await traverse(root, '.', ig, files);
  return files.sort();
}

async function traverse(root: string, relative: string, ig: Ignore, files: string[]) {
  const absolute = path.join(root, relative === '.' ? '' : relative);
  const entries = (await fs.readdir(absolute, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const relPath = relative === '.' ? entry.name : path.posix.join(relative, entry.name);
    if (shouldSkip(relPath, entry.isDirectory(), ig)) {
      continue;
    }
    if (entry.isDirectory()) {
      await traverse(root, relPath, ig, files);
    } else if (entry.isFile()) {
      files.push(relPath);
    }
  }
}

function renderTree(node: TreeNode, prefix = ''): string {
  const lines: string[] = [];
  if (prefix === '') {
    lines.push('.');
  }
  const entries = [...node.children.map((child) => ({ type: 'dir' as const, node: child })), ...node.files.map((file) => ({ type: 'file' as const, file }))];
  entries.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'dir' ? -1 : 1;
    }
    const nameA = a.type === 'dir' ? a.node.name : path.basename(a.file);
    const nameB = b.type === 'dir' ? b.node.name : path.basename(b.file);
    return nameA.localeCompare(nameB);
  });
  entries.forEach((entry, index) => {
    const isLast = index === entries.length - 1;
    const connector = prefix + (isLast ? '└── ' : '├── ');
    if (entry.type === 'dir') {
      lines.push(`${connector}${entry.node.name}`);
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      lines.push(renderTree(entry.node, nextPrefix));
    } else {
      const filename = entry.file.split('/').pop() ?? entry.file;
      lines.push(`${connector}${filename}`);
    }
  });
  return lines.join('\n');
}

async function collectFileContents(root: string, fileList: string[]): Promise<Array<{ path: string; content: string }>> {
  const results: Array<{ path: string; content: string }> = [];
  for (const relative of fileList) {
    const absolute = path.join(root, relative);
    const content = await fs.readFile(absolute, 'utf-8');
    results.push({ path: relative, content });
  }
  return results;
}

function composeOutput(tree: string, files: Array<{ path: string; content: string }>): string {
  const parts: string[] = [];
  parts.push('path: .');
  parts.push(tree);
  parts.push('');
  files.forEach((file) => {
    parts.push(`path: ${file.path}`);
    parts.push(file.content);
    parts.push('');
  });
  return parts.join('\n');
}

program.parseAsync(process.argv);

function collectIgnore(value: string | string[], previous: string[]): string[] {
  const incoming = Array.isArray(value) ? value : value.split(',');
  const cleaned = incoming
    .map((item) => item.trim())
    .filter(Boolean);
  return previous.concat(cleaned);
}

function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}
