import { homedir } from 'node:os';
import { join } from 'node:path';

export function homeDir() {
  return process.env.SITECTL_HOME || join(homedir(), '.sitectl');
}
export const paths = {
  get home() { return homeDir(); },
  get cache() { return join(homeDir(), 'cache'); },
  get adapters() { return join(homeDir(), 'adapters'); },
  get plugins() { return join(homeDir(), 'plugins'); },
  get chromeProfile() { return join(homeDir(), 'chrome-profile'); },
  get sessions() { return join(homeDir(), 'sessions.json'); },
  get config() { return join(homeDir(), 'config.json'); },
};
