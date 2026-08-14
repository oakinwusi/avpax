import { parse } from 'acorn';

export type Node = any;
export type ParsedProgram = {
  program: Node;
  imports: Array<{ specifier: string; node: Node }>;
  calls: Node[];
  members: Node[];
  declarations: Node[];
  sourceType: 'module' | 'script';
};

function children(node: any): any[] {
  const out: any[] = [];
  if (!node || typeof node !== 'object') return out;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item.type === 'string') out.push(item);
    } else if (value && typeof (value as any).type === 'string') out.push(value);
  }
  return out;
}

export function parseJavaScript(text: string): ParsedProgram {
  let program: any; let sourceType: 'module' | 'script'; let moduleError: unknown;
  try { program = parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true }); sourceType = 'module'; }
  catch (error) { moduleError = error; try { program = parse(text, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowHashBang: true }); sourceType = 'script'; } catch (scriptError) { const detail = scriptError instanceof Error ? scriptError.message : String(scriptError); throw new Error(`Acorn parse failed (module: ${moduleError instanceof Error ? moduleError.message : String(moduleError)}; script: ${detail})`); } }
  const imports: Array<{ specifier: string; node: Node }> = []; const calls: Node[] = []; const members: Node[] = []; const declarations: Node[] = [];
  const seen = new Set<any>();
  const visit = (node: any): void => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.type === 'ImportDeclaration' && node.source?.value) imports.push({ specifier: String(node.source.value), node });
    if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression' || node.type === 'ImportExpression') calls.push(node);
    if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') members.push(node);
    if (node.type === 'VariableDeclarator') declarations.push(node);
    for (const child of children(node)) visit(child);
  };
  visit(program);
  return { program, imports, calls, members, declarations, sourceType };
}

export function walk(node: Node, visit: (node: Node) => void): void {
  const seen = new Set<any>(); const go = (current: any): void => { if (!current || typeof current !== 'object' || seen.has(current)) return; seen.add(current); visit(current); for (const child of children(current)) go(child); };
  go(node);
}

export function constantString(node: Node | null | undefined, depth = 0): string | undefined {
  if (!node || depth > 16) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis.map((q: any) => q.value.cooked ?? q.value.raw).join('');
  if (node.type === 'BinaryExpression' && node.operator === '+') { const left = constantString(node.left, depth + 1); const right = constantString(node.right, depth + 1); return left !== undefined && right !== undefined ? left + right : undefined; }
  if (node.type === 'ArrayExpression') { const values = node.elements.map((x: any) => constantString(x, depth + 1)); return values.every((x: any) => x !== undefined) ? JSON.stringify(values) : undefined; }
  if ((node.type === 'CallExpression' || node.type === 'OptionalCallExpression') && node.callee?.type === 'MemberExpression' && !node.callee.computed && node.callee.property?.name === 'join' && node.callee.object?.type === 'ArrayExpression') { const array = constantString(node.callee.object, depth + 1); const separator = node.arguments?.[0] ? constantString(node.arguments[0], depth + 1) : ','; if (array !== undefined && separator !== undefined) return JSON.parse(array).join(separator); }
  if (node.type === 'ParenthesizedExpression') return constantString(node.expression, depth + 1);
  return undefined;
}
