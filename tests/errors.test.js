// The simulator answers wrong commands like the real tools. The texts here were copied from the real tools, not from the simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { World } from '../public/js/sim/world.js';
import { guard } from '../public/js/sim/guard.js';
import { splitArgs } from '../public/js/sim/shell.js';
import { DOCKER, KUBECTL, TERRAFORM, GIT, GNU } from '../public/js/sim/real.js';
import { ALL, createWorld } from '../public/js/labs/index.js';

const lab = (id) => createWorld(ALL.find((l) => l.id === id));
const REAL = [
  ['bash', () => new World(), {
    'dokcer ps': ['bash: dokcer: command not found', 127],
    'cd nope': ['bash: cd: nope: No such file or directory', 1],
    'cd a b': ['bash: cd: too many arguments', 1],
    'echo "a': ['bash: unexpected EOF while looking for matching `"\'', 2],
    'echo a |': ['bash: syntax error: unexpected end of file', 2],
    'echo a &&': ['bash: syntax error: unexpected end of file', 2],
    '| a': ['bash: syntax error near unexpected token `|\'', 2],
    'echo a >': ['bash: syntax error near unexpected token `newline\'', 2],
    'echo a > nope/x': ['bash: nope/x: No such file or directory', 1],
    'export 1a=2': ['bash: export: `1a=2\': not a valid identifier', 1],
    'kill abc': ['bash: kill: abc: arguments must be process or job IDs', 1],
  }],
  ['linux', () => { const w = new World(); w.exec('mkdir d; echo a > f'); return w; }, {
    'ls -j': ["ls: invalid option -- 'j'\nTry 'ls --help' for more information.", 2],
    'cat f nope': ['a\ncat: nope: No such file or directory', 1],
    mkdir: ["mkdir: missing operand\nTry 'mkdir --help' for more information.", 1],
    'mkdir d': ['mkdir: cannot create directory ‘d’: File exists', 1],
    'rm d': ["rm: cannot remove 'd': Is a directory", 1],
    'rmdir f': ["rmdir: failed to remove 'f': Not a directory", 1],
    'cp f': ["cp: missing destination file operand after 'f'\nTry 'cp --help' for more information.", 1],
    'cp d e': ["cp: -r not specified; omitting directory 'd'", 1],
    'chmod 999 f': ["chmod: invalid mode: ‘999’\nTry 'chmod --help' for more information.", 1],
    'head nope': ["head: cannot open 'nope' for reading: No such file or directory", 1],
    'sort nope': ['sort: cannot read: nope: No such file or directory', 2],
    'grep x nope': ['grep: nope: No such file or directory', 2],
    'find nope': ['find: ‘nope’: No such file or directory', 1],
    'find . -nope': ["find: unknown predicate `-nope'", 1],
    'sudo nope': ['sudo: nope: command not found', 1],
  }],
  ['git', () => { const w = new World(); w.exec('git init'); return w; }, {
    'git stauts': ["git: 'stauts' is not a git command. See 'git --help'.\n\nThe most similar command is\n\tstatus", 1],
    'git xyz': ["git: 'xyz' is not a git command. See 'git --help'.", 1],
    'git commit -m': ["error: switch `m' requires a value", 129],
    'git add nope': ["fatal: pathspec 'nope' did not match any files", 128],
    'git switch nope': ['fatal: invalid reference: nope', 128],
    'git merge nope': ['merge: nope - not something we can merge', 1],
    'git rebase nope': ["fatal: invalid upstream 'nope'", 128],
    'git push nope main': ["error: src refspec main does not match any\nerror: failed to push some refs to 'nope'", 1],
    'git blame nope': ['fatal: no such ref: HEAD', 128],
  }],
  ['docker', () => lab('docker-run'), {
    'docker rnu nginx': ["docker: unknown command: docker rnu\n\nRun 'docker --help' for more information", 1],
    'docker run --nope x': ["unknown flag: --nope\n\nUsage:  docker run [OPTIONS] IMAGE [COMMAND] [ARG...]\n\nRun 'docker run --help' for more information", 125],
    'docker run': ["docker: 'docker run' requires at least 1 argument\n\nUsage:  docker run [OPTIONS] IMAGE [COMMAND] [ARG...]\n\nSee 'docker run --help' for more information", 1],
    'docker ps x': ["docker: 'docker ps' accepts no arguments\n\nUsage:  docker ps [OPTIONS]\n\nRun 'docker ps --help' for more information", 1],
    'docker compose foo': ['unknown docker command: "compose foo"', 1],
  }],
  ['kubectl', () => lab('k8s-deploy'), {
    'kubectl gte pods': ['error: unknown command "gte" for "kubectl"\n\nDid you mean this?\n\tget', 1],
    'kubectl get pods --nope': ["error: unknown flag: --nope\nSee 'kubectl get --help' for usage.", 1],
    'kubectl apply': ['error: must specify one of -f and -k', 1],
    'kubectl scale deployment x': ['error: required flag(s) "replicas" not set', 1],
    'kubectl exec': ['error: pod, type/name or --filename must be specified', 1],
  }],
  ['terraform', () => lab('tf-first'), {
    'terraform paln': ['Terraform has no command named "paln". Did you mean "plan"?\n\nTo see all of Terraform\'s top-level commands, run:\n  terraform -help', 1],
    'terraform init -nope': ['╷\n│ Error: Failed to parse command-line flags\n│ \n│ flag provided but not defined: -nope\n╵', 1],
  }],
  ['aws', () => lab('aws-s3'), {
    'aws s4 ls': [/^aws: \[ERROR\]: argument command: Found invalid choice 's4'/, 252],
    'aws s3api get-object': [/^aws: \[ERROR\]: the following arguments are required: --bucket, --key, outfile/, 252],
    'aws s3 cp nope s3://x/': ['The user-provided path nope does not exist.', 255],
  }],
];
for (const [name, make, cases] of REAL) test(`${name}: wrong commands give the real error and exit code`, () => {
  for (const [cmd, [text, code]] of Object.entries(cases)) {
    const r = make().exec(cmd);
    const got = (r.out + r.err).trim();
    if (text instanceof RegExp) assert.match(got, text, cmd); else assert.equal(got, text, cmd);
    assert.equal(r.code, code, cmd);
  }
});
test('what is real but not simulated is called so, and never "not found"', () => {
  const w = lab('k8s-deploy');
  for (const cmd of ['tar xf a.tgz', 'sudo apt install jq', 'docker swarm init', 'git bisect start', 'kubectl replace -f x.yml', 'terraform console', 'aws dynamodb list-tables', 'aws iam get-user', 'for x in a b; do echo; done']) {
    const r = w.exec(cmd);
    assert.match(r.err, /^simulator: /, cmd);
    assert.notEqual(r.code, 0, cmd);
  }
});
test('invariant: an option that the real tool does not have is refused before anything happens', () => {
  const cmds = [
    ...Object.keys(DOCKER.cmd).filter((c) => c !== 'compose').map((c) => `docker ${c}`), ...Object.keys(KUBECTL.cmd).map((c) => `kubectl ${c}`),
    ...Object.keys(TERRAFORM.cmd).filter((c) => c !== 'version').map((c) => `terraform ${c}`), ...Object.keys(GIT.cmd).filter((c) => !['config', 'remote', 'rev-parse', 'reflog'].includes(c)).map((c) => `git ${c}`), ...Object.keys(GNU),
  ];
  return fc.assert(fc.property(fc.constantFrom(...cmds), fc.stringMatching(/^zq[a-z]{1,8}$/), (cmd, option) => {
    const [name, ...args] = cmd.split(' ');
    const no = guard(name, [...args, `--${option}`, 'x']);
    assert.ok(no, `${cmd} --${option}`);
    assert.notEqual(no.code, 0, cmd);
  }), { numRuns: 600 });
});
test('every option named in a hint exists in the real tool', () => {
  let n = 0;
  for (const l of ALL) for (const s of l.steps ?? []) for (const [, code] of (s.hint ?? '').matchAll(/`([^`]+)`/g)) {
    if (!/^(docker|kubectl|git|terraform|grep|sort|chmod|curl) /.test(code) || /[|<>&;$]/.test(code)) continue;
    let args;
    try { args = splitArgs(code); } catch { continue; }
    n++;
    assert.doesNotMatch(guard(args[0], args.slice(1))?.err ?? '', /unknown (flag|option|shorthand|command)|invalid option|unrecognized|not defined|not a git command|simulator:/, `${l.id}: ${code}`);
  }
  assert.ok(n > 60, `only ${n} hints were checked`);
});
