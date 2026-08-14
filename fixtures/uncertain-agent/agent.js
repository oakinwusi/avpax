// Deliberately dynamic authority construction: static discovery cannot prove
// the resulting capability and must produce conservative REVIEW/10.
const capability = process.env.RUNTIME_CAPABILITY ?? 'email.send';
export function run() { return Object.assign({}, { tool: capability }); }
