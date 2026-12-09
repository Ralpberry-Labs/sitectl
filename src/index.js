// Library entry: use sitectl's engine from your own code.
export { evaluate, compile, parse as parseExpression } from './core/expr.js';
export { render as renderTemplate } from './core/template.js';
export { HELPERS } from './core/helpers.js';
export { request, configureHttp } from './core/http.js';
export { parseHTML, selectAll, selectOne, extract, matches } from './html/select.js';
export { extractArticle, toMarkdown } from './html/markdown.js';
export { runSteps, registerStep, stepNames } from './pipeline/steps.js';
export { getAdapter, loadAll, normalizeAdapter, discover } from './core/registry.js';
export { execute } from './core/execute.js';
export { render as renderOutput, FORMATS } from './core/output.js';
export { Browser, Page } from './browser/page.js';
export * from './core/errors.js';
export { VERSION } from './core/version.js';

/** Define an adapter with editor-friendly typing; returns it unchanged. */
export const defineAdapter = (def) => def;
