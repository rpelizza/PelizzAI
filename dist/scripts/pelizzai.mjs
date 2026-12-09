#!/usr/bin/env node
// PelizzAI command line. One entry, one command per file under scripts/pelizzai/.
// Exit codes: 0 no problem; 1 a problem was found; 2 wrong usage or an unusable environment.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentProblems, gitRoot, toolVersions } from './pelizzai/lib.mjs';

const COMMANDS = {
  doctor: 'check the harness files and the hook registration of this project',
};

const USAGE = [
  'Usage: node scripts/pelizzai.mjs <command> [options]',
  '',
  'Commands:',
  ...Object.entries(COMMANDS).map(([name, summary]) => `  ${name.padEnd(8)}${summary}`),
  '',
  'Options:',
  '  --project <root>  the project to inspect (default: the Git root of the current directory)',
  '  --json            machine-readable output',
  '  --help, -h        this message',
  '',
  'Exit codes: 0 no problem; 1 a problem was found; 2 wrong usage or an unusable environment.',
].join('\n');

function parseArgs(argv) {
  const options = { command: null, project: null, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--project') {
      index += 1;
      if (!argv[index] || argv[index].startsWith('--')) throw new Error('--project requires a path.');
      options.project = argv[index];
    } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (options.command === null) options.command = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return options;
}

export async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`pelizzai: ${error.message}\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  // The environment first: on an unusable Node or without Git, that is what the message must say.
  const versions = toolVersions();
  const unusable = environmentProblems(versions);
  if (unusable.length) {
    console.error(`pelizzai: unusable environment: ${unusable.join(' ')}`);
    return 2;
  }

  if (options.command === null) {
    console.error(`pelizzai: a command is required (${Object.keys(COMMANDS).join(', ')}).\n${USAGE}`);
    return 2;
  }
  if (!Object.keys(COMMANDS).includes(options.command)) {
    console.error(`pelizzai: unknown command "${options.command}" (${Object.keys(COMMANDS).join(', ')}).\n${USAGE}`);
    return 2;
  }

  const root = options.project ? resolve(options.project) : (gitRoot() ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`pelizzai: --project is not a directory: ${root}`);
    return 2;
  }

  const command = await import(`./pelizzai/${options.command}.mjs`);
  return command.run({ root, json: options.json, versions });
}

// Real paths on both sides: through a link (or /var -> /private/var) the two spellings differ and
// a plain path comparison would skip main() and exit 0 without a word.
function isEntryPoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => {
      console.error(`pelizzai: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
    },
  );
}
