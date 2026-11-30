import ts from 'typescript';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { isBuiltin } from 'node:module';

const production = ['src', 'workers', 'viewer'];
const sandbox = ['src/mailbox/workflows', 'src/routing', 'workers/catalog.ts'];
const pure = [
  'src/mailbox/domain',
  'src/mailbox/application',
  'src/mailbox/presentation',
  'src/platform/visualization',
  ...sandbox,
];
const inside = (name, area) => name === area || name.startsWith(area + '/');
const within = (name, areas) => areas.some((area) => inside(name, area));
const sourcePath = (path) => relative(process.cwd(), path).replaceAll('\\', '/');
const errors = [];

function* files(path) {
  if (!existsSync(path)) return;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (['node_modules', 'build', 'dist'].includes(entry.name)) continue;
    const child = path + '/' + entry.name;
    if (entry.isDirectory()) yield* files(child);
    else if (/\.(?:tsx?|mjs)$/.test(child) && !child.endsWith('.d.ts')) yield child;
  }
}

function checkImport(file, specifier) {
  const fail = (message) => errors.push(file + ': ' + message + ' (' + specifier + ')');
  if (isBuiltin(specifier) && within(file, pure)) fail('Node IO is forbidden');
  if (
    specifier.startsWith('@temporalio/') &&
    within(file, pure) &&
    !(inside(file, 'src/mailbox/workflows') && specifier === '@temporalio/workflow')
  )
    fail('Temporal SDK dependency in a pure definition');
  if (!specifier.startsWith('.')) return;
  const target = sourcePath(resolve(dirname(file), specifier));
  if (inside(target, 'demo') || inside(target, 'test'))
    fail('Production code cannot import test or demo code');
  if (inside(file, 'src/mailbox/domain') && !inside(target, 'src/mailbox/domain'))
    fail('Domain may only depend on domain');
  if (
    inside(file, 'src/mailbox/application') &&
    !within(target, ['src/mailbox/application', 'src/mailbox/domain'])
  )
    fail('Application may only depend on application and domain');
  if (
    within(file, sandbox) &&
    !within(target, [
      'src/mailbox/workflows',
      'src/routing',
      'src/mailbox/application/contracts',
      'workers/catalog',
      'workers/catalog.ts',
    ]) &&
    !(file === 'workers/catalog.ts' && /^workers\/[a-z][a-z0-9-]*\/worker\.json$/.test(target))
  )
    fail('Workflow sandbox cannot depend on runtime code');
  if (
    inside(file, 'viewer/src') &&
    !within(target, [
      'viewer',
      'src/mailbox/presentation',
      'src/mailbox/application/contracts',
      'src/platform/visualization',
    ])
  )
    fail('Viewer may only import browser-safe definitions');
}

for (const file of production.flatMap((root) => [...files(root)])) {
  const tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      checkImport(file, node.moduleSpecifier.text);
    if (within(file, pure)) {
      if (ts.isCallExpression(node)) {
        const target = node.expression;
        if (ts.isIdentifier(target) && target.text === 'fetch')
          errors.push(file + ': External IO must go through an application port');
        if (
          target.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(target) && target.text === 'require')
        )
          errors.push(file + ': Dynamic module loading is forbidden');
      }
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ['process', 'global', 'Buffer'].includes(node.expression.text)
      )
        errors.push(file + ': Node global in framework-free or sandbox code');
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Source boundaries verified');
}
