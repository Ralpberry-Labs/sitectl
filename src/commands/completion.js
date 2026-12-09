// Shell completion. The scripts call `sitectl __complete <words...>` so completions
// always reflect installed adapters, then cache nothing.

import { discover, getAdapter } from '../core/registry.js';
import { UsageError } from '../core/errors.js';
import { GLOBAL_BOOLEANS, GLOBAL_VALUES } from '../cli.js';

const BUILTIN = ['list', 'sites', 'info', 'get', 'read', 'run', 'browser', 'adapter', 'mcp', 'serve', 'completion', 'doctor', 'cache', 'steps', 'helpers', 'help', 'version'];
const SUB = {
  browser: ['start', 'stop', 'status', 'login', 'open', 'snapshot', 'click', 'type', 'press', 'select', 'scroll', 'wait', 'eval', 'text', 'markdown', 'html', 'screenshot', 'network', 'cookies', 'tabs', 'close'],
  adapter: ['new', 'check', 'test', 'install', 'remove', 'list', 'path'],
  cache: ['stats', 'clear'],
  completion: ['bash', 'zsh', 'fish'],
};
const GLOBAL_FLAGS = [...GLOBAL_BOOLEANS, ...GLOBAL_VALUES].map((f) => `--${f}`);

export async function complete(words) {
  const cur = words.at(-1) ?? '';
  const prev = words.slice(0, -1).filter((w) => !w.startsWith('-'));
  if (cur.startsWith('-')) {
    const flags = [...GLOBAL_FLAGS];
    if (prev.length >= 2) {
      const a = await getAdapter(prev[0]).catch(() => null);
      const c = a?.commands[prev[1]];
      if (c) flags.push(...c.args.filter((x) => !x.positional).map((x) => `--${x.name}`));
    }
    return flags.filter((f) => f.startsWith(cur));
  }
  if (prev.length === 0) return [...BUILTIN, ...discover().keys()].filter((w) => w.startsWith(cur));
  if (prev.length === 1) {
    if (SUB[prev[0]]) return SUB[prev[0]].filter((w) => w.startsWith(cur));
    if (prev[0] === 'info') return [...discover().keys()].filter((w) => w.startsWith(cur));
    const a = await getAdapter(prev[0]).catch(() => null);
    return a ? Object.keys(a.commands).filter((w) => w.startsWith(cur)) : [];
  }
  if (prev.length === 2 && prev[0] === 'info') {
    const a = await getAdapter(prev[1]).catch(() => null);
    return a ? Object.keys(a.commands).filter((w) => w.startsWith(cur)) : [];
  }
  const fmt = words.at(-2);
  if (fmt === '-f' || fmt === '--format') return ['table', 'json', 'jsonl', 'csv', 'tsv', 'md', 'yaml', 'plain'].filter((w) => w.startsWith(cur));
  return [];
}

export const SCRIPTS = {
  bash: `# sitectl bash completion: eval "$(sitectl completion bash)"
_sitectl() {
  local IFS=$'\\n'
  COMPREPLY=( $(sitectl __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null) )
}
complete -o default -F _sitectl sitectl
`,
  zsh: `#compdef sitectl
# sitectl zsh completion: eval "$(sitectl completion zsh)"
_sitectl() {
  local -a items
  items=("\${(@f)$(sitectl __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
  compadd -a items
}
compdef _sitectl sitectl
`,
  fish: `# sitectl fish completion: sitectl completion fish | source
complete -c sitectl -f -a '(sitectl __complete (commandline -opc)[2..-1] (commandline -ct) 2>/dev/null)'
`,
};

export default async function completion({ argv, io }) {
  const shell = argv.find((a) => !a.startsWith('-'));
  if (!SCRIPTS[shell]) throw new UsageError('Usage: sitectl completion bash|zsh|fish');
  io.out(SCRIPTS[shell]);
  return 0;
}
