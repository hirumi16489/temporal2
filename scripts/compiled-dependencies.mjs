import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import ts from 'typescript';

const require = createRequire(import.meta.url);

export function compiledDependencies(entries) {
  const sourceRoot = resolve('build/backend');
  const files = new Set();
  function add(file) {
    const absolute = require.resolve(resolve(file));
    if (!absolute.startsWith(sourceRoot + sep))
      throw new Error('Runtime dependency is outside build/backend: ' + absolute);
    if (files.has(absolute)) return;
    files.add(absolute);
    if (!/\.c?js$/.test(absolute)) return;
    const tree = ts.createSourceFile(
      absolute,
      readFileSync(absolute, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    function visit(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require'
      ) {
        const [argument] = node.arguments;
        if (argument && ts.isStringLiteral(argument) && argument.text.startsWith('.'))
          add(resolve(dirname(absolute), argument.text));
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  for (const entry of entries) add(entry);
  return [...files].map((file) => relative(process.cwd(), file));
}

export function bundleFingerprint(worker) {
  const directory = 'build/backend/workers/' + worker;
  const paths = compiledDependencies([
    directory + '/workflow-exports.cjs',
    directory + '/worker.json',
  ]);
  const hash = createHash('sha256');
  for (const file of paths.sort()) {
    hash.update(file.replaceAll('\\', '/') + '\0');
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}
