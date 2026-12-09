// Type definitions for sitectl — adapters and the library API.

export type ArgType = 'string' | 'int' | 'number' | 'bool' | 'list' | 'enum';

export interface ArgSpec {
  name: string;
  type?: ArgType;
  positional?: boolean;
  required?: boolean;
  default?: unknown;
  choices?: string[];
  alias?: string;
  help?: string;
  min?: number;
  max?: number;
  /** For `list` args: split values on commas (default true). */
  split?: boolean;
}

/** A template string: may contain `{{ expression }}`. */
export type Template = string;
export type TemplateValue = Template | number | boolean | null | TemplateValue[] | { [k: string]: TemplateValue };

export interface FetchSpec {
  url: Template;
  method?: string;
  query?: Record<string, TemplateValue>;
  headers?: Record<string, Template>;
  json?: TemplateValue;
  form?: Record<string, TemplateValue>;
  body?: Template;
  as?: 'auto' | 'json' | 'text' | 'html' | 'xml';
  ua?: 'default' | 'browser';
  each?: boolean;
  concurrency?: number;
  /** Cache TTL in seconds for this step. */
  cache?: number;
  /** Timeout in seconds. */
  timeout?: number;
  retries?: number;
  /** Max requests per second to this host. */
  rate?: number;
  okStatus?: number[];
  skipErrors?: boolean;
  /** Run inside the browser with its cookies. */
  browser?: boolean;
}

/** `"selector"`, `"selector@attr"`, `"@attr"`, `"selector[]"`, optionally followed by ` | helper(...)`. */
export type FieldSpec = string | { select?: string; fields?: Record<string, FieldSpec> };

export interface ScrapeSpec {
  select?: string;
  fields?: Record<string, FieldSpec>;
  attr?: string;
  from?: Template;
  base?: Template;
  first?: boolean;
}

export type Step =
  | { fetch: Template | FetchSpec }
  | { select: string }
  | { path: string }
  | { value: TemplateValue }
  | { map: Template | Record<string, TemplateValue> }
  | { extend: Record<string, TemplateValue> }
  | { filter: string }
  | { sort: string | Array<string | { by: string; order?: 'asc' | 'desc' }> }
  | { limit: Template | number }
  | { skip: Template | number }
  | { unique: string | true | null }
  | { flatten: number | null }
  | { reverse: null }
  | { set: Record<string, TemplateValue> }
  | { assert: string | { expr: string; message?: Template } }
  | { json: null | { from?: Template; between?: [string, string] } }
  | { html: string | ScrapeSpec }
  | { xml: string | ScrapeSpec }
  | { article: null }
  | { markdown: null }
  | { regex: string | { pattern: string; flags?: string; from?: Template; fields?: Record<string, number | string> } }
  | { parallel: Step[][] | Record<string, Step[]> }
  | { paginate: { pages?: Template | number; start?: number; limit?: Template | number; cursor?: Template; steps: Step[] } }
  | { tap: TemplateValue }
  | { open: Template | { url: Template; waitUntil?: 'load' | 'domcontentloaded' } }
  | { wait: number | string | { selector?: string; text?: string; timeout?: number } }
  | { click: Template }
  | { type: { selector: Template; text: Template; submit?: boolean } }
  | { scroll: number | { times: number } }
  | { eval: Template }
  | { content: null }
  | { snapshot: null }
  | Record<string, unknown>;

export interface RunContext {
  args: Record<string, any>;
  vars: Record<string, any>;
  request(opts: RequestOptions): Promise<Response>;
  steps(steps: Step[], data?: unknown): Promise<any>;
  page(): Promise<Page>;
  log?: (msg: string) => void;
}

export interface Command {
  description: string;
  args?: ArgSpec[];
  columns?: string[];
  examples?: string[];
  access?: 'read' | 'write';
  auth?: 'none' | 'cookie' | 'browser';
  ua?: 'default' | 'browser';
  /** Max requests per second per host. */
  rateLimit?: number;
  browser?: boolean;
  pipeline?: Step[];
  run?: (args: Record<string, any>, ctx: RunContext) => Promise<unknown> | unknown;
}

export interface Adapter {
  site: string;
  title?: string;
  domain?: string;
  description?: string;
  ua?: 'default' | 'browser';
  rateLimit?: number;
  commands: Record<string, Command>;
}

export interface RequestOptions {
  url: string;
  method?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  body?: string;
  json?: unknown;
  form?: Record<string, string>;
  as?: 'auto' | 'json' | 'text' | 'html' | 'xml';
  ua?: 'default' | 'browser';
  timeoutMs?: number;
  retries?: number;
  rate?: number;
  cacheTtlMs?: number;
  okStatus?: number[];
  record?: string;
  replay?: string;
}

export interface Response {
  status: number;
  url: string;
  headers: Record<string, string>;
  text: string;
  body: any;
  cached: boolean;
}

export interface Element {
  tag: string;
  attrs: Record<string, string>;
  children: Array<Element | { type: 'text'; text: string }>;
  parent: Element | null;
  attr(name: string): string | null;
  text(): string;
  rawText(): string;
  html(): string;
  outerHtml(): string;
  querySelector(sel: string): Element | null;
  querySelectorAll(sel: string): Element[];
}

export interface Article {
  title: string;
  byline: string | null;
  published: string | null;
  description: string | null;
  image: string | null;
  site: string | null;
  lang: string | null;
  markdown: string;
  text: string;
  words: number;
}

export interface Page {
  goto(url: string, opts?: { waitUntil?: 'load' | 'domcontentloaded'; timeoutMs?: number }): Promise<string>;
  evaluate<T = any>(expression: string): Promise<T>;
  waitFor(selector: string | null, opts?: { timeout?: number; text?: string }): Promise<unknown>;
  click(target: string): Promise<void>;
  type(target: string, text: string, opts?: { clear?: boolean; submit?: boolean }): Promise<void>;
  press(key: string): Promise<void>;
  select(target: string, value: string): Promise<void>;
  scroll(times?: number): Promise<void>;
  url(): Promise<string>;
  title(): Promise<string>;
  content(): Promise<string>;
  text(): Promise<string>;
  screenshot(file?: string, opts?: { fullPage?: boolean }): Promise<{ file?: string; bytes: number; format: string }>;
  snapshot(): Promise<{ url: string; title: string; headings: string[]; elements: Array<{ ref: string; role: string; name: string; href?: string; value?: string }> }>;
  fetch(opts: RequestOptions): Promise<{ status: number; url: string; headers: Record<string, string>; text: string }>;
  cookies(): Promise<Array<Record<string, any>>>;
  close(): Promise<void>;
}

export declare class Browser {
  static connect(opts?: { launch?: boolean; headless?: boolean }): Promise<Browser>;
  page(session?: string | null): Promise<Page>;
  close(): Promise<void>;
}

export interface ExecuteResult<T = any> {
  data: T;
  meta: { site: string; command: string; count: number; ms: number; requests: number; cacheHits: number };
}

export declare function defineAdapter<T extends Adapter>(adapter: T): T;
export declare function getAdapter(site: string): Promise<(Adapter & { commands: Record<string, Command & { name: string; site: string }> }) | null>;
export declare function loadAll(): Promise<{ adapters: Adapter[]; errors: Array<{ site: string; file: string; error: string }> }>;
export declare function execute<T = any>(cmd: Command, args: Record<string, any>, opts?: Record<string, any>): Promise<ExecuteResult<T>>;
export declare function request(opts: RequestOptions): Promise<Response>;
export declare function configureHttp(opts: { timeoutMs?: number; retries?: number; cacheTtlMs?: number; concurrency?: number; rate?: number; record?: string | null; replay?: string | null }): void;
export declare function evaluate(expression: string, scope?: Record<string, unknown>): any;
export declare function compile(expression: string): (scope?: Record<string, unknown>) => any;
export declare function renderTemplate(value: TemplateValue, scope: Record<string, unknown>): any;
export declare function parseHTML(html: string, opts?: { xml?: boolean }): Element;
export declare function selectAll(root: Element, selector: string): Element[];
export declare function selectOne(root: Element, selector: string): Element | null;
export declare function matches(el: Element, selector: string): boolean;
export declare function extract(el: Element, spec: string, baseUrl?: string): any;
export declare function extractArticle(html: string, url?: string): Article;
export declare function toMarkdown(root: Element, baseUrl?: string): string;
export declare function runSteps(steps: Step[], data: unknown, ctx: { args: Record<string, any>; vars: Record<string, any> }): Promise<any>;
export declare function registerStep(name: string, fn: (params: any, data: any, ctx: any) => any, meta?: { doc?: string; browser?: boolean }): void;
export declare function stepNames(): string[];
export declare const HELPERS: Record<string, (...args: any[]) => any>;
export declare const VERSION: string;
