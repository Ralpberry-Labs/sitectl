#!/usr/bin/env node
import { main } from '../src/cli.js';

process.on('SIGINT', () => process.exit(130));
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); });

const code = await main();
process.exitCode = code;
