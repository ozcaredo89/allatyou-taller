import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import ts from 'typescript';

const sourceDir = new URL('../src/', import.meta.url);
const sourcePath = fileURLToPath(sourceDir);
const files = readdirSync(sourceDir, { recursive: true })
  .filter(file => /\.tsx?$/.test(file))
  .map(file => fileURLToPath(new URL(file.replaceAll('\\', '/'), sourceDir)));
const program = ts.createProgram(files, {
  noLib: true,
  types: [],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
});
const symbols = program.getTypeChecker();
const languages = ['es', 'en'];
const errors = [];

function readCatalog(language) {
  const file = new URL(`locales/${language}/translation.json`, sourceDir);
  const catalog = JSON.parse(readFileSync(file, 'utf8'));
  const entries = new Map();

  function collect(value, key) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [name, child] of Object.entries(value)) {
        collect(child, key ? `${key}.${name}` : name);
      }
      return;
    }
    if (typeof value !== 'string' || !value.trim()) {
      errors.push(`${language}: empty or invalid translation for ${key}`);
      return;
    }
    entries.set(key, value);
  }
  collect(catalog, '');
  return entries;
}

function variables(text) {
  return [...new Set([...text.matchAll(/\{\{\s*-?\s*([^},\s]+)[^}]*\}\}/g)]
    .map(match => match[1]))].sort().join(', ');
}

const [es, en] = languages.map(readCatalog);
for (const key of new Set([...es.keys(), ...en.keys()])) {
  if (!es.has(key)) errors.push(`es: missing ${key}`);
  if (!en.has(key)) errors.push(`en: missing ${key}`);
  if (es.has(key) && en.has(key) && variables(es.get(key)) !== variables(en.get(key))) {
    errors.push(`es/en: interpolation variables differ for ${key}`);
  }
}

const textAttributes = new Set(['alt', 'aria-description', 'aria-label', 'label', 'placeholder', 'title', 'confirmText', 'cancelText', 'description']);
// Units, input examples, and product names shared across languages.
const neutralText = new Set([
  'h', 'km', 'L', 'L)', '5W-30', 'API SP', 'gal ·', 'USD', 'CSV', 'JSON', 'x', 'WA', '💬 WA', 'WhatsApp', 'ABC123',
  'TallerPro', 'T', 'N/A', '( s)', '( d)', '( / d)', 'taller@ejemplo.com', 'admin@taller.com', 'usuario@taller.com', 'COP',
]);

function requiresTranslation(text) {
  const value = text.trim().replace(/&(?:\w+|#\d+);/g, '');
  return /\p{L}/u.test(value) && !neutralText.has(value) && !/^https:\/\//.test(value);
}

function chatbotPart(node) {
  const object = node.parent;
  const array = object.parent;
  return ts.isObjectLiteralExpression(object) && ts.isArrayLiteralExpression(array)
    && ts.isPropertyAssignment(array.parent) && array.parent.name.getText() === 'parts';
}

function nativeDialog(expression) {
  if (ts.isIdentifier(expression)) return /^(alert|confirm|prompt)$/.test(expression.text);
  if (!ts.isPropertyAccessExpression(expression) && !ts.isElementAccessExpression(expression)) return false;
  if (!ts.isIdentifier(expression.expression) || !/^(window|globalThis|self)$/.test(expression.expression.text)) return false;
  const method = ts.isPropertyAccessExpression(expression) ? expression.name : expression.argumentExpression;
  return (ts.isIdentifier(method) || ts.isStringLiteralLike(method)) && /^(alert|confirm|prompt)$/.test(method.text);
}

function checkSource(source) {
  const checkedExpressions = new Set();

  function report(node, message) {
    const location = node.getSourceFile();
    const { line } = location.getLineAndCharacterOfPosition(node.getStart(location));
    errors.push(`${relative(sourcePath, location.fileName)}:${line + 1}: ${message}`);
  }

  function checkText(node, value) {
    if (requiresTranslation(value) && !/^(?:https?:|data:|\/)[^\s]+$/.test(value.trim())) {
      report(node, `use a translation key for ${JSON.stringify(value.trim())}`);
    }
  }

  function checkExpression(node) {
    if (!node || checkedExpressions.has(node)) return;
    checkedExpressions.add(node);
    if (ts.isIdentifier(node)) {
      const symbol = symbols.getSymbolAtLocation(node);
      const declaration = (symbol?.flags & ts.SymbolFlags.Alias
        ? symbols.getAliasedSymbol(symbol)
        : symbol)?.valueDeclaration;
      if (declaration && ts.isVariableDeclaration(declaration) && (declaration.parent.flags & ts.NodeFlags.Const)) {
        checkExpression(declaration.initializer);
      }
    }
    if (ts.isStringLiteralLike(node)) checkText(node, node.text);
    if (ts.isParenthesizedExpression(node)) checkExpression(node.expression);
    if (ts.isConditionalExpression(node)) {
      checkExpression(node.whenTrue);
      checkExpression(node.whenFalse);
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken].includes(operator)) {
        checkExpression(node.left);
      }
      if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken].includes(operator)) {
        checkExpression(node.right);
      }
    }
    if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(' ').trim();
      if (!/[<>{}]/.test(text)) checkText(node, text);
    }
  }

  function visit(node) {
    if (ts.isJsxText(node)) checkText(node, node.text);
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)
      && !(ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText(source) === 'style')) {
      checkExpression(node.expression);
    }
    if (ts.isJsxAttribute(node) && textAttributes.has(node.name.getText(source))) {
      if (node.initializer && ts.isStringLiteral(node.initializer)) {
        checkText(node.initializer, node.initializer.text);
      } else {
        checkExpression(node.initializer?.expression);
      }
    }
    if (ts.isCallExpression(node) && /^(?:t|(?:appI18n|i18n)\.t)$/.test(node.expression.getText(source))) {
      const key = node.arguments[0];
      if (key && ts.isStringLiteralLike(key) && !es.has(key.text) && !es.has(`${key.text}_other`)) {
        report(key, `missing translation key ${key.text}`);
      }
    }
    if (ts.isCallExpression(node) && nativeDialog(node.expression)) {
      report(node, 'use an application modal instead of a native browser dialog');
    }
    if (ts.isCallExpression(node) && /^(?:ask|set(?:\w*(?:Error|Success|Aviso)\w*|Mensaje\w*|Exito\w*))$/.test(node.expression.getText(source))) {
      checkExpression(node.arguments[0]);
    }
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(source);
      if (name === 'label' || (name === 'text' && chatbotPart(node))) checkExpression(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

for (const file of files) checkSource(program.getSourceFile(file));

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`i18n: verified ${es.size} translation keys in Spanish and English.`);
}
