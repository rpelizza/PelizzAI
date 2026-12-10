#!/usr/bin/env node
// PelizzAI command line. One entry, one command per file under scripts/pelizzai/.
// Exit codes: 0 no problem; 1 a problem was found; 2 wrong usage or an unusable environment.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentProblems, gitRoot, toolVersions } from './pelizzai/lib.mjs';

const COMMANDS = {
  doctor: 'check the harness files and the hook registration of this project',
  risk: 'classify a change as N0, N1 or N2 from its files, its size and its signals',
  task: 'keep the local record of a task (level, approvals, review rounds, seal) in the Git directory',
  usage: 'aggregate local transcripts into counts, with no message text',
};

// Options that belong to one command: `list` takes every following value up to the next option,
// `value` takes one, `repeat` takes one each time it appears.
const COMMAND_OPTIONS = {
  risk: {
    '--files': { kind: 'list', key: 'files' },
    '--diff': { kind: 'value', key: 'diff' },
    '--signal': { kind: 'repeat', key: 'signals' },
  },
  task: {
    '--slug': { kind: 'value', key: 'slug' },
    '--branch': { kind: 'value', key: 'branch' },
    '--level': { kind: 'value', key: 'level' },
    '--signals': { kind: 'value', key: 'signals' },
    '--downgrade-from': { kind: 'value', key: 'downgradeFrom' },
    '--justification': { kind: 'value', key: 'justification' },
    '--what': { kind: 'value', key: 'what' },
    '--hash': { kind: 'value', key: 'hash' },
    '--source': { kind: 'value', key: 'source' },
    '--task': { kind: 'value', key: 'task' },
    '--head': { kind: 'value', key: 'head' },
    '--tree': { kind: 'value', key: 'tree' },
  },
  usage: {
    '--transcripts': { kind: 'value', key: 'transcripts' },
    '--since': { kind: 'value', key: 'since' },
    '--until': { kind: 'value', key: 'until' },
    '--group': { kind: 'repeat', key: 'groups' },
  },
};

// Commands that take one word after their name (`task init`): it arrives as args.subcommand.
const SUBCOMMAND_COMMANDS = new Set(['task']);

// Commands whose options also take the `--option=value` form, so that a value may start with a dash
// (`--justification=-ok`). The other commands keep their two-word form only.
const INLINE_VALUE_COMMANDS = new Set(['task']);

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
  'risk options (the command comes first):',
  '  --files <a> <b>   classify these files (relative to the project root) against HEAD',
  '  --diff <range>    classify a committed range, as git diff takes it (default: the working tree',
  '                    against HEAD, untracked files included)',
  '  --signal <id>     a signal the caller declares (repeatable), e.g. nontrivial-rollback',
  '',
  'task options (the command and the subcommand come first; the record lives in the Git directory):',
  '  task init --slug <s> [--branch <b>]       create the record (the branch defaults to the current one)',
  '  task show [--slug <s>]                    print it (default: the task of the current branch)',
  '  task list                                 list the records of this repository',
  '  task set-level --level N0|N1|N2 [--signals a,b] [--downgrade-from <level> --justification "<line>"]',
  '  task add-approval --what <spec|plan|...> --hash <sha256> --source <text>',
  '  task bump-round --task <id>               count one more review round of a task',
  '  task set-seal --head <sha> --tree <hash>',
  '  Every subcommand but init and list takes --slug <s>; without it, the task of the current branch.',
  '  --signals none clears the signals. A value that starts with a dash is given as --option=value',
  '  (--justification=-ok); the other commands take the two-word form only.',
  '',
  'usage options (the command comes first):',
  '  --transcripts <dir>   the one project folder of transcripts to read (required)',
  '  --since <YYYY-MM-DD>  keep events on or after this UTC date',
  '  --until <YYYY-MM-DD>  keep events on or before this UTC date',
  '  --group <name>=<glob> a product-edit group (repeatable); the glob is relative to the project',
  '',
  'Exit codes: 0 no problem; 1 a problem was found; 2 wrong usage or an unusable environment.',
].join('\n');

function parseArgs(argv) {
  const options = { command: null, project: null, json: false, help: false, extra: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--project') {
      index += 1;
      if (!argv[index] || argv[index].startsWith('--')) throw new Error('--project requires a path.');
      options.project = argv[index];
    } else if (arg.startsWith('-')) {
      let flag = arg;
      let inline = null;
      if (INLINE_VALUE_COMMANDS.has(options.command) && arg.startsWith('--') && arg.includes('=')) {
        flag = arg.slice(0, arg.indexOf('='));
        inline = arg.slice(arg.indexOf('=') + 1);
      }
      const spec = COMMAND_OPTIONS[options.command]?.[flag];
      if (!spec) throw new Error(`Unknown option: ${flag}`);
      const values = [];
      if (spec.kind === 'list') {
        while (index + 1 < argv.length && argv[index + 1] !== '' && !argv[index + 1].startsWith('-')) values.push(argv[++index]);
        if (values.length === 0) throw new Error(`${flag} requires at least one value.`);
        options.extra[spec.key] = [...(options.extra[spec.key] ?? []), ...values];
      } else {
        let value = inline;
        if (value === null) {
          index += 1;
          value = argv[index];
          if (!value || value.startsWith('-')) throw new Error(`${flag} requires a value.`);
        } else if (value === '') throw new Error(`${flag} requires a value.`);
        if (spec.kind === 'repeat') options.extra[spec.key] = [...(options.extra[spec.key] ?? []), value];
        else if (options.extra[spec.key] !== undefined) throw new Error(`${flag} was given twice.`);
        else options.extra[spec.key] = value;
      }
    } else if (options.command === null) options.command = arg;
    else if (SUBCOMMAND_COMMANDS.has(options.command) && options.extra.subcommand === undefined) options.extra.subcommand = arg;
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
  return command.run({ root, json: options.json, versions, args: options.extra });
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
