// Records what the real terraform prints, for tests/terraform.test.js. It uses only the resource that is built into
// terraform, so it needs no account, no provider and no network. Usage: node scripts/record-terraform.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const one = (body) => `resource "terraform_data" "a" {\n${body}\n}\n`;
const TWO = 'variable "size" {\n  default = "small"\n}\nresource "terraform_data" "a" {\n  input = "x-${var.size}"\n}\nresource "terraform_data" "b" {\n  input = terraform_data.a.id\n}\noutput "a_id" {\n  value = terraform_data.a.id\n}\noutput "size" {\n  value = var.size\n}\n';
const CHANGE = 'variable "tag" { default = "one" }\nresource "terraform_data" "a" {\n  input = { Name = var.tag, Team = "x" }\n}\nresource "terraform_data" "b" {\n  input            = "k"\n  triggers_replace = var.tag\n}\n';
const TYPED = 'variable "n" {\n  type    = number\n  default = 2\n  validation {\n    condition     = var.n < 5\n    error_message = "At most 4."\n  }\n}\nvariable "m" {\n  type    = map(string)\n  default = { a = "x", b = "y" }\n}\nresource "terraform_data" "c" {\n  count = var.n\n  input = "c${count.index}"\n}\nresource "terraform_data" "m" {\n  for_each = var.m\n  input    = { name = each.key, v = each.value, list = ["a", "b"] }\n}\noutput "all" { value = [for k, v in terraform_data.m : k] }\noutput "splat" { value = terraform_data.c[*].input }\n';
const SECRET = 'variable "pw" {\n  default   = "s3cret"\n  sensitive = true\n}\nresource "terraform_data" "a" {\n  input = var.pw\n}\noutput "o" {\n  value     = var.pw\n  sensitive = true\n}\n';
const ASK = 'variable "size" {\n  type        = string\n  description = "How big"\n}\nresource "terraform_data" "a" {\n  input = var.size\n}\n';

// [name, main.tf, commands after init]
const CASES = [
  ['two', TWO, ['validate', 'plan', 'apply -auto-approve', 'plan', 'output', 'output size', 'output -raw size', 'state list', 'state show terraform_data.a', 'destroy -auto-approve', 'destroy -auto-approve', 'output']],
  ['change', CHANGE, ['apply -auto-approve', 'plan -var tag=two', 'apply -auto-approve -var tag=two', 'plan -var tag=two']],
  ['typed', TYPED, ['plan', 'apply -auto-approve', 'output', 'plan -var n=1', 'plan -var n=7', 'state list']],
  ['only outputs', 'output "a" { value = "hello" }\n', ['plan', 'apply -auto-approve']],
  ['secret', SECRET, ['plan', 'apply -auto-approve', 'output']],
  ['secret output', SECRET.replace('\n  sensitive = true\n}\n', '\n}\n').replace('value     = var.pw\n  sensitive = true', 'value = var.pw').replace('default   = "s3cret"', 'default   = "s3cret"\n  sensitive = true'), ['plan']],
  ['prevent', one('  input = "x"\n  lifecycle {\n    prevent_destroy = true\n  }'), ['apply -auto-approve', 'destroy -auto-approve']],
  ['nested', one('  input = { Name = "x", list = ["a", "b"], deep = { n = 1, ok = true } }') + 'output "o" {\n  value = terraform_data.a.output\n}\n', ['apply -auto-approve', 'state show terraform_data.a', 'output', 'destroy -auto-approve']],
  ['list change', 'variable "l" {\n  type    = list(string)\n  default = ["a", "b", "c", "d"]\n}\nresource "terraform_data" "a" {\n  input = var.l\n}\n', ['apply -auto-approve', 'plan -var l=["a","b","d","e"]']],
  ['no value', ASK, ['plan -input=false', 'plan -input=false -var size=big', 'plan -input=false -var sixe=big']],
  ['resource name', one('  input = terraform_data.zz.id'), ['validate', 'plan']],
  ['argument', one('  inputt = "x"'), ['validate']],
  ['var and local', `${one('  input = var.size')}output "o" {\n  value = local.nothing\n}\n`, ['validate']],
  ['var typo', 'variable "size" {\n  default = 1\n}\noutput "o" {\n  value = var.sise\n}\n', ['validate']],
  ['attribute', `${one('  input = 1')}output "o" {\n  value = terraform_data.a.ip\n}\n`, ['validate']],
  ['unclosed', 'resource "terraform_data" "a" {\n  input = "x"\n', ['validate', 'fmt']],
  ['bare word', one('  input = eu-west-1'), ['validate']],
  ['twice', one('  input = "x"') + one('  input = "y"'), ['validate']],
  ['no name', 'resource "terraform_data" {\n  input = "x"\n}\n', ['validate']],
  ['colon', one('  input: "x"'), ['validate']],
  ['block name', 'resurce "terraform_data" "a" {\n  input = "x"\n}\n', ['validate']],
  ['output without value', 'output "o" {\n}\nvariable "x" {\n  defualt = 1\n}\n', ['validate']],
  ['cycle', 'resource "terraform_data" "a" {\n  input = terraform_data.b.id\n}\nresource "terraform_data" "b" {\n  input = terraform_data.a.id\n}\n', ['validate']],
  ['comma', one('  input = ["a" "b"]'), ['validate']],
  ['bracket', one('  input = ["a", "b"'), ['validate']],
  ['equals', one('  input "x"'), ['validate']],
  ['no expression', one('  input ='), ['validate']],
  ['extra brace', `${one('  input = "x"')}}\n`, ['validate']],
  ['set twice', one('  input = "x"\n  input = "y"'), ['validate']],
  ['one line', one('  input = "x" triggers_replace = 1'), ['validate']],
  ['one line block', 'resource "terraform_data" "a" { input = "x" triggers_replace = 1 }\n', ['validate']],
  ['single quotes', one("  input = 'x'"), ['validate']],
  ['for_each list', one('  for_each = ["x", "y"]\n  input    = each.key'), ['validate']],
  ['for_each index', `${one('  for_each = toset(["x", "y"])\n  input    = each.key')}output "o" { value = terraform_data.a.id }\noutput "q" { value = each.key }\n`, ['validate']],
  ['count index', `${one('  count = 2\n  input = count.index')}output "o" { value = terraform_data.a.id }\noutput "q" { value = count.index }\n`, ['validate']],
  ['function', one('  input = uper("x")'), ['validate']],
  ['default type', 'variable "l" {\n  type    = list(string)\n  default = "x"\n}\n', ['validate']],
  ['file', one('  input = file("nope.sh")'), ['validate', 'plan']],
  ['heredoc', one('  input = <<-EOT\n    #!/bin/bash\n    echo hi\n  EOT'), ['plan']],
];
const all = CASES.map(([name, code, cmds]) => {
  const cwd = mkdtempSync(join(tmpdir(), 'tf-'));
  const run = (c) => { const r = spawnSync('terraform', [...c.split(' ').slice(0, 1), '-no-color', ...c.split(' ').slice(1)].filter((x, i) => !(x === '-no-color' && /^state/.test(c) && i)), { cwd, encoding: 'utf8', env: { ...process.env, CHECKPOINT_DISABLE: '1' }, input: '' }); return { cmd: c, out: r.stdout + r.stderr, code: r.status }; };
  writeFileSync(join(cwd, 'main.tf'), code);
  spawnSync('terraform', ['init'], { cwd, env: { ...process.env, CHECKPOINT_DISABLE: '1' } });
  const runs = cmds.map(run);
  rmSync(cwd, { recursive: true, force: true });
  return { name, code, runs };
});
writeFileSync(new URL('../tests/fixtures/terraform.json', import.meta.url), `${JSON.stringify(all, null, 1)}\n`);
console.log(`${all.length} cases, ${all.flatMap((x) => x.runs).length} commands`);
