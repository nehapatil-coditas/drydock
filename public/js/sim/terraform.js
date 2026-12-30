// Plan and apply against a simulated AWS account, with real state semantics: drift, replace, import, moved.
// The texts follow terraform 1.14. The language itself is in hcl.js.
import { absent, box } from './guard.js';
import { getopt } from './shell.js';
import { CmdError, resolvePath } from './vfs.js';
import { hash } from './util.js';
import { appFrom, inCidr, launch } from './aws.js';
import { UNKNOWN, TfError, checkCall, diag, die, evaluate, fmtHcl, maybe, near, parseHcl, visit, wrap } from './hcl.js';

export { fmtHcl, parseHcl };
const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const tfErr = (title, detail = '') => fail(box('Error', title, detail));
const sim = (m) => fail(`simulator: ${m}`);
const PICK = 'This command requires that the address references one specific instance.\nTo view the available instances, use "terraform state list". Please modify \nthe address to reference a specific instance.';
const NO_STATE = 'No state file was found!\n\nState management commands require a state file. Run this command\nin a directory where Terraform has been run or use the -state flag\nto point the command to a specific state location.';
const SECRET = '(sensitive value)';
const REGION = 'eu-west-1';
const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
const eq = (a, b) => JSON.stringify(sort(a)) === JSON.stringify(sort(b));
const words = (s) => (s ? s.split(' ') : []);

// need: required arguments. one: required here, although the provider words it differently. force: a change means a new object.
// more: values that only AWS knows, or that have a default (name=value). sub: blocks that the provider fills in.
const RULE = { need: 'from_port to_port protocol', opt: 'cidr_blocks security_groups description ipv6_cidr_blocks prefix_list_ids self', list: 'cidr_blocks security_groups', fill: { cidr_blocks: [], ipv6_cidr_blocks: [], prefix_list_ids: [], security_groups: [], self: false }, hidden: 1 };
const TYPES = {
  terraform_data: { opt: 'input triggers_replace', force: 'triggers_replace', any: true, id: (a, h) => `${h.slice(0, 8)}-${h.slice(1, 5)}-${h.slice(2, 6)}-${h.slice(3, 7)}-${h.slice(0, 12)}`, secs: 0, more: 'output', out: (id, h, x, a = {}) => ('input' in a ? { output: a.input } : {}) },
  aws_instance: {
    one: 'ami instance_type', force: 'ami subnet_id availability_zone key_name', opt: 'tags vpc_security_group_ids user_data associate_public_ip_address user_data_replace_on_change iam_instance_profile monitoring', blocks: { root_block_device: { nested: true, opt: 'volume_size volume_type encrypted delete_on_termination' } }, id: 'i-', secs: 13,
    more: 'arn associate_public_ip_address availability_zone disable_api_stop disable_api_termination ebs_optimized enable_primary_ipv6 force_destroy=false get_password_data=false host_id host_resource_group_arn iam_instance_profile instance_initiated_shutdown_behavior instance_lifecycle instance_state ipv6_address_count ipv6_addresses key_name monitoring outpost_arn password_data placement_group placement_group_id placement_partition_number primary_network_interface_id private_dns private_ip public_dns public_ip secondary_private_ips security_groups source_dest_check=true spot_instance_request_id subnet_id tenancy user_data_base64 user_data_replace_on_change=false vpc_security_group_ids',
    sub: 'capacity_reservation_specification cpu_options ebs_block_device enclave_options ephemeral_block_device instance_market_options maintenance_options metadata_options network_interface primary_network_interface private_dns_name_options root_block_device',
    out: (id, h, x) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:instance/${id}`, public_ip: x ? x.pub ?? '' : `203.0.113.${(parseInt(h.slice(0, 2), 16) % 200) + 10}`, private_ip: x?.priv ?? `10.0.1.${(parseInt(h.slice(2, 4), 16) % 200) + 10}`, instance_state: 'running' }),
  },
  aws_s3_bucket: { force: 'bucket', opt: 'bucket tags force_destroy', id: (a, h) => a.bucket ?? `terraform-20270104090000${h.slice(0, 8)}`, secs: 2, more: 'acceleration_status acl arn bucket_domain_name bucket_prefix bucket_region bucket_regional_domain_name force_destroy=false hosted_zone_id object_lock_enabled policy request_payer website_domain website_endpoint', sub: 'cors_rule grant lifecycle_rule logging object_lock_configuration replication_configuration server_side_encryption_configuration versioning website', out: (id) => ({ arn: `arn:aws:s3:::${id}`, bucket: id, bucket_domain_name: `${id}.s3.amazonaws.com`, bucket_regional_domain_name: `${id}.s3.${REGION}.amazonaws.com` }) },
  aws_s3_bucket_versioning: { need: 'bucket', force: 'bucket', opt: '', blocks: { versioning_configuration: { nested: true, min: 1, need: 'status', opt: 'mfa_delete', known: { mfa_delete: UNKNOWN } } }, id: (a) => a.bucket, secs: 2, out: () => ({}) },
  aws_security_group: { force: 'name vpc_id description', opt: 'name tags', blocks: { ingress: RULE, egress: RULE }, id: 'sg-', secs: 3, more: 'arn description="Managed_by_Terraform" egress ingress name name_prefix owner_id revoke_rules_on_delete=false vpc_id', out: (id) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:security-group/${id}` }) },
  aws_vpc: { one: 'cidr_block', force: 'cidr_block', opt: 'tags enable_dns_hostnames enable_dns_support', id: 'vpc-', secs: 1, more: 'arn default_network_acl_id default_route_table_id default_security_group_id dhcp_options_id enable_dns_hostnames enable_dns_support=true enable_network_address_usage_metrics instance_tenancy="default" ipv6_association_id ipv6_cidr_block ipv6_cidr_block_network_border_group main_route_table_id owner_id', out: (id) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:vpc/${id}` }) },
  aws_subnet: { need: 'vpc_id', one: 'cidr_block', force: 'vpc_id cidr_block availability_zone', opt: 'tags map_public_ip_on_launch', id: 'subnet-', secs: 1, more: 'arn assign_ipv6_address_on_creation=false availability_zone availability_zone_id enable_dns64=false enable_resource_name_dns_a_record_on_launch=false enable_resource_name_dns_aaaa_record_on_launch=false ipv6_cidr_block_association_id ipv6_native=false map_public_ip_on_launch=false owner_id private_dns_hostname_type_on_launch', out: (id) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:subnet/${id}` }) },
  aws_internet_gateway: { opt: 'vpc_id tags', id: 'igw-', secs: 1, more: 'arn owner_id vpc_id', out: (id) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:internet-gateway/${id}` }) },
  aws_route_table: { need: 'vpc_id', force: 'vpc_id', opt: 'tags', blocks: { route: { opt: 'cidr_block gateway_id nat_gateway_id', hidden: 11 } }, id: 'rtb-', secs: 1, more: 'arn owner_id propagating_vgws route', out: (id) => ({ arn: `arn:aws:ec2:${REGION}:000000000000:route-table/${id}` }) },
  aws_route: { need: 'route_table_id', one: 'destination_cidr_block', force: 'route_table_id destination_cidr_block', opt: 'gateway_id', id: 'r-', secs: 1, more: 'instance_id instance_owner_id network_interface_id origin state', out: () => ({}) },
  aws_route_table_association: { need: 'route_table_id', force: 'subnet_id', opt: 'subnet_id gateway_id', id: 'rtbassoc-', secs: 1, out: () => ({}) },
  aws_db_instance: { need: 'instance_class', one: 'identifier engine', force: 'identifier engine availability_zone', opt: 'allocated_storage username password tags skip_final_snapshot backup_retention_period storage_encrypted engine_version db_name', blocks: {}, secret: 'password', id: (a) => a.identifier, secs: 252, more: 'address allocated_storage arn availability_zone backup_retention_period backup_window ca_cert_identifier db_name endpoint engine_version_actual hosted_zone_id iops kms_key_id license_model maintenance_window multi_az port resource_id status storage_type username vpc_security_group_ids', out: (id) => ({ endpoint: `${id}.db.${REGION}.rds.example:5432`, address: `${id}.db.${REGION}.rds.example`, port: 5432 }) },
};
for (const t of Object.values(TYPES)) {
  for (const k of ['need', 'one', 'force', 'opt', 'sub']) t[k] = words(t[k]);
  t.args = [...new Set([...t.need, ...t.one, ...t.force, ...t.opt])];
  t.more = Object.fromEntries(words(t.more).map((x) => { const [k, v] = x.split('='); return [k, v == null ? UNKNOWN : JSON.parse(v.replaceAll('_', ' '))]; }));
  if (t.opt.includes('tags')) t.more.tags_all = UNKNOWN;
  t.names = [...new Set(['id', ...(t.any ? [] : ['region']), ...t.args, ...Object.keys(t.blocks ?? {}), ...Object.keys(t.more)])];
}
const MAPS = new Set(['tags', 'tags_all']);
const LISTS = new Set(['vpc_security_group_ids']);
const META = ['count', 'for_each', 'depends_on', 'provider'];
// Does a version fit "~> 6.0" or ">= 5.0, < 6.0"?
const fits = (version, rule) => rule.split(',').every((part) => {
  const [, op, want] = /^\s*(~>|>=|<=|!=|=|>|<)?\s*v?([\d.]+)/.exec(part) ?? [];
  if (!want) return false;
  const a = version.split('.').map(Number);
  const b = want.split('.').map(Number);
  const c = [0, 1, 2].map((i) => a[i] - (b[i] ?? 0)).find((x) => x) ?? 0;
  if (op === '~>') return c >= 0 && b.slice(0, Math.max(1, b.length - 1)).every((x, i) => x === a[i]);
  return { '>=': c >= 0, '<=': c <= 0, '!=': c !== 0, '>': c > 0, '<': c < 0 }[op] ?? c === 0;
});
// One exact version, such as "6.0.0", is installed as it is.
const exact = (rule) => { const m = /^\s*=?\s*([456])\.(\d+)(?:\.(\d+))?\s*$/.exec(rule); return m ? `${m[1]}.${m[2]}.${m[3] ?? 0}` : null; };
const VERSIONS = { 4: '4.67.0', 5: '5.100.0', 6: '6.28.0' };

// ---- configuration ----------------------------------------------------------------------------

const TOP = ['terraform', 'provider', 'variable', 'locals', 'output', 'module', 'data', 'resource', 'moved', 'import', 'check', 'removed', 'ephemeral', 'action'];
const ARGS = { variable: ['type', 'default', 'description', 'validation', 'sensitive', 'nullable', 'ephemeral', 'deprecated'], output: ['value', 'description', 'sensitive', 'depends_on', 'ephemeral', 'deprecated'] };
const bare = (p) => ({ ...p, ctx: '' });

function load(w, dir, verb = 'plan', saved = null) {
  const names = saved ? Object.keys(saved) : w.fs.list(dir).filter((n) => n.endsWith('.tf'));
  if (!names.length) tfErr('No configuration files', verb === 'apply' || verb === 'destroy' ? 'Apply requires configuration to be present. Applying without a configuration\nwould mark everything for destruction, which is normally not what is desired.\nIf you would like to destroy everything, run \'terraform destroy\' instead.' : 'Plan requires configuration to be present. Planning without a configuration\nwould mark everything for destruction, which is normally not what is\ndesired. If you would like to destroy everything, run plan with the\n-destroy option. Otherwise, create a Terraform configuration file (.tf\nfile) and try again.');
  const cfg = { res: [], vars: {}, locals: {}, outputs: {}, moved: [], imports: [], providers: [], version: null, dir };
  const bad = [];
  const say = (...x) => bad.push(diag(...x));
  for (const n of names) {
    const b = parseHcl(saved ? saved[n] : w.fs.read(`${dir}/${n}`), n);
    for (const k of Object.keys(b.attrs)) say('Unsupported argument', `An argument named "${k}" is not expected here.`, bare(b.at[k]));
    for (const x of b.blocks) {
      const [type, name] = x.labels;
      if (x.type === 'resource') {
        if (!name || x.labels.length > 2) { say(name ? 'Extraneous label for resource' : 'Missing name for resource', name ? 'Only 2 labels (type, name) are expected for resource blocks.' : 'All resource blocks must have 2 labels (type, name).', x.pos); continue; }
        const twin = cfg.res.find((r) => r.type === type && r.name === name);
        if (twin) say(`Duplicate resource "${type}" configuration`, `A ${type} resource named "${name}" was already declared at ${twin.file}:${twin.line},1-${twin.pos.rows[twin.line - 1].indexOf('{')}. Resource names must be unique per type in each module.`, bare(x.pos));
        cfg.res.push({ ...x, type, name });
      } else if (x.type === 'variable' || x.type === 'output') {
        for (const k of Object.keys(x.body.attrs)) if (!ARGS[x.type].includes(k)) say('Unsupported argument', `An argument named "${k}" is not expected here.${maybe(k, ARGS[x.type])}`, x.body.at[k]);
        if (x.type === 'output' && !x.body.attrs.value) say('Missing required argument', 'The argument "value" is required, but no definition was found.', x.pos);
        const all = x.type === 'variable' ? cfg.vars : cfg.outputs;
        if (all[type]) say(`Duplicate ${x.type === 'variable' ? 'variable declaration' : 'output definition'}`, `${x.type === 'variable' ? 'A variable' : 'An output'} named "${type}" was already ${x.type === 'variable' ? 'declared' : 'defined'} at ${all[type].file}:${all[type].line},1-${all[type].pos.rows[all[type].line - 1].indexOf('{')}. ${x.type === 'variable' ? 'Variable' : 'Output'} names must be unique within a module.`, bare(x.pos));
        all[type] = x;
      } else if (x.type === 'locals') for (const [k, e] of Object.entries(x.body.attrs)) cfg.locals[k] = { e, at: x.body.at[k] };
      else if (x.type === 'moved') cfg.moved.push([refStr(x.body.attrs.from), refStr(x.body.attrs.to)]);
      else if (x.type === 'import') {
        if (x.body.attrs.for_each) sim('for_each in an import block is real Terraform, but this site does not simulate it.');
        const lost = ['to', 'id'].filter((k) => !x.body.attrs[k]);
        for (const k of lost) say('Missing required argument', `The argument "${k}" is required, but no definition was found.`, x.pos);
        if (!lost.length) cfg.imports.push({ to: refStr(x.body.attrs.to), id: x.body.attrs.id, pos: x.body.at.id, toPos: x.body.at.to });
      }
      else if (x.type === 'provider') cfg.providers.push(type);
      else if (x.type === 'terraform') { const e = x.body.blocks.find((y) => y.type === 'required_providers')?.body.attrs.aws; cfg.version = e ? evaluate(e, {}).version ?? null : null; if (x.body.blocks.some((y) => y.type === 'backend' || y.type === 'cloud')) sim('a remote backend is a real and important part of Terraform, but this site does not simulate it. The state stays in this directory.'); } else if (TOP.includes(x.type)) sim(`"${x.type}" blocks are real Terraform, but this site does not simulate them.`);
      else say('Unsupported block type', `Blocks of type "${x.type}" are not expected here.${maybe(x.type, TOP)}`, bare(x.pos));
    }
  }
  for (const v of Object.values(cfg.vars)) if (v.body.attrs.default) { const r = convert(evaluate(v.body.attrs.default, {}), v.body.attrs.type); if (r.err) say('Invalid default value for variable', `This default value is not compatible with the variable's type constraint: ${r.err}.`, v.body.at.default); }
  if (bad.length) throw new TfError(bad);
  return cfg;
}

const refStr = (r) => (r?.path ?? []).map((p, i) => (typeof p === 'string' ? (i ? '.' : '') + p : `[${typeof p.v === 'string' ? `"${p.v}"` : p.v}]`)).join('');

// Fits a value to the type of a variable, as Terraform does for values from the command line.
function convert(v, type) {
  const name = type?.k === 'ref' ? type.path[0] : type?.fn;
  if (v == null || !name || name === 'any') return { v };
  if (name === 'string') return typeof v === 'object' ? { err: 'string required' } : { v: String(v) };
  if (name === 'number') return typeof v === 'object' || v === '' || Number.isNaN(Number(v)) || typeof v === 'boolean' ? { err: 'a number is required' } : { v: Number(v) };
  if (name === 'bool') return ['true', 'false', true, false].includes(v) ? { v: String(v) === 'true' } : { err: 'a bool is required' };
  if (name === 'list' || name === 'set' || name === 'tuple') { const of = type.a?.[0]?.path?.[0]; return Array.isArray(v) ? { v } : { err: `${name} of ${of ?? 'any single type'} required${typeof v === 'string' ? ', but have string' : ''}` }; }
  return typeof v === 'object' && !Array.isArray(v) ? { v } : { err: `${name} of ${type.a?.[0]?.path?.[0] ?? 'any single type'} required` };
}

const known = (t, a) => TYPES[t].names.includes(a);
const multi = (r) => (r.body.attrs.for_each ? 'for_each' : r.body.attrs.count ? 'count' : null);

// Everything that can be said about the code without asking AWS. This is what validate reports.
function lint(cfg, read) {
  const bad = [];
  const say = (...x) => { const d = diag(...x); if (!bad.includes(d)) bad.push(d); };
  const refs = (e, r) => visit(e, (x) => {
    if (x.k === 'call') { const d = checkCall(x); if (d && !bad.includes(d)) bad.push(d); if (x.fn === 'file' && x.a[0]?.k === 'lit') try { read(x.a[0].v, x.pos); } catch (err) { if (!(err instanceof TfError)) throw err; bad.push(...err.diags); } return; }
    const [root, a, ...rest] = x.path;
    const p = x.pos;
    if (root === 'var') { if (!cfg.vars[a]) say('Reference to undeclared input variable', `An input variable with the name "${a}" has not been declared.${maybe(a, Object.keys(cfg.vars), ` This variable can be declared with a variable "${a}" {} block.`)}`, p); return; }
    if (root === 'local') { if (!cfg.locals[a]) say('Reference to undeclared local value', `A local value with the name "${a}" has not been declared.${maybe(a, Object.keys(cfg.locals))}`, p); return; }
    if (root === 'each') { if (!r?.body.attrs.for_each) say('Reference to "each" in context without for_each', 'The "each" object can be used only in "module" or "resource" blocks, and only when the "for_each" argument is set.', p); return; }
    if (root === 'count') { if (!r?.body.attrs.count) say('Reference to "count" in non-counted context', 'The "count" object can only be used in "module", "resource", and "data" blocks, and only when the "count" argument is set.', p); return; }
    if (['path', 'terraform', 'self'].includes(root)) return;
    if (root === 'data' || root === 'module') sim(`${root === 'data' ? 'data sources' : 'modules'} are real Terraform, but this site does not simulate them.`);
    if (typeof a !== 'string') { say('Invalid reference', 'A reference to a resource type must be followed by at least one attribute access, specifying the resource name.', p); return; }
    const t = cfg.res.find((y) => y.type === root && y.name === a);
    if (!t) { say('Reference to undeclared resource', `A managed resource "${root}" "${a}" has not been declared in the root module.`, p); return; }
    if (!TYPES[root]) return;
    const m = multi(t);
    const indexed = rest[0] === '*' || (rest.length && typeof rest[0] !== 'string');
    if (m && rest.length && !indexed) { say('Missing resource instance key', `Because ${root}.${a} has "${m}" set, its attributes must be accessed on specific instances.\n\nFor example, to correlate with indices of a referring resource, use:\n    ${root}.${a}[${m === 'count' ? 'count.index' : 'each.key'}]`, p); return; }
    const attr = rest[indexed ? 1 : 0];
    if (typeof attr === 'string' && !known(root, attr)) { const like = near(attr, TYPES[root].names); say('Unsupported attribute', `This object has no argument, nested block, or exported attribute named "${attr}".${like ? ` Did you mean "${like}"?` : ''}`, p); }
  });
  const block = (b, spec, who) => {
    const args = [...words(spec.need), ...words(spec.opt)];
    for (const k of words(spec.need)) if (!b.body.attrs[k]) say('Missing required argument', `The argument "${k}" is required, but no definition was found.`, { ...who, from: b.line, to: b.line, ln: b.line });
    for (const k of Object.keys(b.body.attrs)) if (!args.includes(k)) say('Unsupported argument', `An argument named "${k}" is not expected here.${maybe(k, args)}`, b.body.at[k]);
  };
  for (const r of cfg.res) {
    const t = TYPES[r.type];
    if (!t) { const like = near(r.type, Object.keys(TYPES)); if (like) say('Invalid resource type', `The provider hashicorp/aws does not support resource type "${r.type}". Did you mean "${like}"?`, r.pos); else sim(`the resource type ${r.type} is not simulated. Simulated here: ${Object.keys(TYPES).join(', ')}.`); continue; }
    const blocks = Object.keys(t.blocks ?? {});
    for (const [k, e] of Object.entries(r.body.attrs)) {
      if (!t.args.includes(k) && !META.includes(k)) { if (known(r.type, k) && !blocks.includes(k)) sim(`the argument ${k} of ${r.type} is real, but this site does not simulate it.`); say('Unsupported argument', `An argument named "${k}" is not expected here.${blocks.includes(k) ? ` Did you mean to define a block of type "${k}"?` : maybe(k, [...t.args, ...blocks])}`, r.body.at[k]); }
      if (k === 'for_each' && e.k === 'list') say('Invalid for_each argument', 'The given "for_each" argument value is unsuitable: the "for_each" argument must be a map, or set of strings, and you have provided a value of type tuple.', r.body.at[k]);
    }
    for (const b of r.body.blocks) {
      if (b.type === 'lifecycle') continue;
      if (!blocks.includes(b.type)) say('Unsupported block type', `Blocks of type "${b.type}" are not expected here.${t.args.includes(b.type) ? ` Did you mean to define argument "${b.type}"? If so, use the equals sign to assign it a value.` : maybe(b.type, blocks)}`, { ...r.pos, ln: b.line });
      else block(b, t.blocks[b.type], r.pos);
    }
    for (const k of t.need) if (!r.body.attrs[k]) say('Missing required argument', `The argument "${k}" is required, but no definition was found.`, r.pos);
    if (r.type === 'aws_instance') for (const k of ['ami', 'instance_type']) if (!r.body.attrs[k]) say('Missing required argument', `"${k}": one of \`${k},launch_template\` must be specified`, { ...r.pos, with: `aws_instance.${r.name}` });
    for (const k of blocks) if (t.blocks[k].min && !r.body.blocks.some((b) => b.type === k)) say(`Insufficient ${k} blocks`, `At least 1 "${k}" blocks are required.`, r.pos);
    refs(Object.values(r.body.attrs), r);
    for (const b of r.body.blocks) if (b.type !== 'lifecycle') refs(Object.values(b.body.attrs), r);
  }
  for (const l of Object.values(cfg.locals)) refs(l.e);
  for (const o of Object.values(cfg.outputs)) refs(o.body.attrs.value);
  if (!bad.length) ordered(cfg);
  if (bad.length) throw new TfError(bad);
}

function ordered(cfg) {
  const out = [];
  const go = (r, trail) => {
    if (out.includes(r)) return;
    if (trail.includes(r)) die(`Cycle: ${trail.slice(trail.indexOf(r)).reverse().map((x) => `${x.type}.${x.name}`).join(', ')}`);
    const seen = [];
    const find = (e) => visit(e, (x) => { if (x.k !== 'ref') return; if (x.path[0] === 'local') { if (!seen.includes(x.path[1])) { seen.push(x.path[1]); find(cfg.locals[x.path[1]]?.e); } return; } const t = cfg.res.find((y) => y.type === x.path[0] && y.name === x.path[1]); if (t) go(t, [...trail, r]); });
    find([...Object.values(r.body.attrs), ...r.body.blocks.filter((b) => b.type !== 'lifecycle').flatMap((b) => Object.values(b.body.attrs))]);
    out.push(r);
  };
  cfg.res.forEach((r) => go(r, []));
  return out;
}

// ---- values -----------------------------------------------------------------------------------

function secret(e, cfg) {
  let hit = false;
  visit(e, (x) => { if (x.k === 'ref' && ((x.path[0] === 'var' && cfg.vars[x.path[1]]?.body.attrs.sensitive?.v === true) || (x.path[0] === 'local' && cfg.locals[x.path[1]] && secret(cfg.locals[x.path[1]].e, cfg)))) hit = true; });
  return hit;
}

// Does a resource need one of these variables, directly or through something else?
function uses(r, cfg, names, seen = new Set()) {
  if (seen.has(r)) return false;
  seen.add(r);
  let hit = false;
  const find = (e) => visit(e, (x) => {
    if (x.k !== 'ref' || hit) return;
    const [root, a] = x.path;
    if (root === 'var') { hit = names.includes(a); return; }
    if (root === 'local') { const l = cfg.locals[a]; if (l && !seen.has(l)) { seen.add(l); find(l.e); } return; }
    const t = cfg.res.find((y) => y.type === root && y.name === a);
    if (t && uses(t, cfg, names, seen)) hit = true;
  });
  find([...Object.values(r.body.attrs), ...r.body.blocks.filter((b) => b.type !== 'lifecycle').flatMap((b) => Object.values(b.body.attrs))]);
  return hit;
}

function scope(w, dir, cfg, all) {
  const vars = {};
  const s = scopeOf(w, { cfg, vars, state: [] });
  const cli = {};
  const warn = [];
  const from = (name, how) => {
    if (!w.fs.exists(resolvePath(name, dir))) { if (how) die('Failed to read variables file', `Given variables file ${name} does not exist.`); return; }
    const b = parseHcl(w.fs.read(resolvePath(name, dir)), name);
    for (const [k, e] of Object.entries(b.attrs)) {
      visit(e, (x) => { if (x.k === 'ref') die('Variables not allowed', 'Variables may not be used here.', { ...x.pos, ctx: '' }); });
      if (cfg.vars[k]) cli[k] = { v: evaluate(e, s), how: `from ${name}` };
      else warn.push(diag('Value for undeclared variable', `The root module does not declare a variable named "${k}" but a value was found in file "${name}". If you meant to use this value, add a "variable" block to the configuration.\n\nTo silence these warnings, use TF_VAR_... environment variables to provide certain "global" settings to all configurations in your organization. To reduce the verbosity of these warnings, use the -compact-warnings option.`, null, 'Warning'));
    }
  };
  for (const n of Object.keys(cfg.vars)) if (`TF_VAR_${n}` in w.env) cli[n] = { text: w.env[`TF_VAR_${n}`], how: `using the environment variable TF_VAR_${n}` };
  from('terraform.tfvars');
  for (const n of w.fs.list(dir).filter((x) => x.endsWith('.auto.tfvars'))) from(n);
  for (const n of all?.['var-file'] ?? []) from(n, true);
  const bad = [];
  const broken = [];
  for (const v of all?.var ?? []) {
    const n = v.slice(0, v.indexOf('='));
    if (!v.includes('=')) bad.push(diag('Invalid -var option', `The given -var option "${v}" is not correctly specified. Must be a variable name and value separated by an equals sign, like -var="key=value".`));
    else if (!cfg.vars[n]) bad.push(diag('Value for undeclared variable', `A variable named "${n}" was assigned on the command line, but the root module does not declare a variable of that name. To use this value, add a "variable" block to the configuration.`));
    else cli[n] = { text: v.slice(v.indexOf('=') + 1), how: `set using -var="${n}=..."` };
  }
  const missing = [];
  for (const [n, x] of Object.entries(cfg.vars)) {
    const a = x.body.attrs;
    const given = cli[n];
    if (!given && a.default) { vars[n] = convert(evaluate(a.default, s), a.type).v; continue; }
    if (!given) { missing.push(n); bad.push(diag('No value for required variable', `The root module input variable "${n}" is not set, and has no default value. Use a -var or -var-file command line argument to provide a value for this variable.`, bare(x.pos))); continue; }
    let v = given.v;
    if (given.text != null) v = a.type?.k === 'call' ? evaluate(parseHcl(`x = ${given.text}\n`, `<value for var.${n}>`).attrs.x, s) : given.text;
    const r = convert(v, a.type);
    if (r.err) bad.push(diag('Invalid value for input variable', `Unsuitable value for var.${n} ${given.how}: ${r.err}.`, bare(x.pos)));
    vars[n] = r.v;
  }
  if (!bad.length) for (const [n, x] of Object.entries(cfg.vars)) for (const b of x.body.blocks.filter((y) => y.type === 'validation')) {
    if (evaluate(b.body.attrs.condition, s) !== false) continue;
    broken.push(n);
    bad.push(diag('Invalid value for variable', `${evaluate(b.body.attrs.error_message, s)}\n\nThis was checked by the validation rule at ${b.file}:${b.span}.`, { ...bare(x.pos), note: [`var.${n} is ${typeof vars[n] === 'object' ? (Array.isArray(vars[n]) ? 'a list' : 'a map') : JSON.stringify(vars[n])}`] }));
  }
  return { vars, bad, warn, missing, broken };
}

// Adds what evaluate() needs: how to follow a reference, and how to read a file.
function scopeOf(w, s) {
  s.read = (name, pos) => { const p = `${s.cfg.dir}/${name.replace(/^\.\//, '')}`; return w.fs.exists(p) ? w.fs.read(p) : die('Invalid function argument', `Invalid value for "path" parameter: no file exists at "${name}"; this function works only with files that are distributed as part of the configuration source code, so if this file will be created by a resource in this configuration you must instead obtain this result from an attribute of that resource.`, { ...pos, note: ['while calling file(path)'] }); };
  s.ref = ({ path: [root, a, ...rest] }, step) => {
    const me = s.now ?? s;
    if (root === 'var') return rest.reduce(step, s.vars[a]);
    if (root === 'local') return rest.reduce(step, evaluate(s.cfg.locals[a].e, { ...s, names: null }));
    if (root === 'count') return me.count;
    if (root === 'each') return a === 'key' ? me.each?.key : rest.reduce(step, me.each?.value);
    if (root === 'path' || root === 'terraform') return a === 'workspace' ? 'default' : '.';
    const r = s.cfg.res.find((x) => x.type === root && x.name === a);
    if (!r) return UNKNOWN;
    const base = `${root}.${a}`;
    // A planned value counts more than the state. What nobody has written down is known only after the apply.
    const object = (addr) => {
      const x = s.state.find((y) => y.addr === addr);
      const old = x && !s.stale?.has(addr) ? { ...x.attrs, ...x.computed, id: x.id } : null;
      const plan = s.planned?.get(addr);
      if (!old && !plan) return undefined;
      return new Proxy({ ...old, ...plan }, { get: (o, k) => (typeof k !== 'string' || k in o || !known(root, k) ? o[k] : old ? TYPES[root].more[k] === UNKNOWN || TYPES[root].more[k] == null ? null : TYPES[root].more[k] : UNKNOWN) });
    };
    const m = multi(r);
    if (!m) { const o = object(base); return o ? rest.reduce(step, o) : UNKNOWN; }
    const all = [...new Set([...s.state.map((x) => x.addr), ...(s.planned?.keys() ?? [])])].filter((x) => x.startsWith(`${base}[`) && (!s.wanted || s.wanted.has(x)));
    const keyOf = (addr) => JSON.parse(addr.slice(base.length + 1, -1));
    const whole = m === 'count' ? all.sort((x, y) => keyOf(x) - keyOf(y)).map(object) : Object.fromEntries(all.sort().map((x) => [keyOf(x), object(x)]));
    return rest.reduce(step, whole) ?? UNKNOWN;
  };
  return s;
}

function bodyVal(r, s) {
  const o = {};
  const t = TYPES[r.type];
  const read = (b, spec, into) => { for (const [k, e] of Object.entries(b.attrs)) if (!META.includes(k) || b !== r.body) { const v = evaluate(e, s); if (v !== null) into[k] = v; } return into; };
  read(r.body, t, o);
  if (t.any) return o;
  for (const b of r.body.blocks) if (b.type !== 'lifecycle') (o[b.type] ??= []).push(read(b.body, t.blocks[b.type], {}));
  const type = (k, what, at) => die('Incorrect attribute value type', `Inappropriate value for attribute "${k}": ${what} required.`, at);
  for (const k of Object.keys(o)) {
    if (o[k] === UNKNOWN) continue;
    if (MAPS.has(k) && (typeof o[k] !== 'object' || Array.isArray(o[k]))) type(k, 'map of string', r.body.at[k]);
    if (MAPS.has(k)) for (const n of Object.keys(o[k])) if (o[k][n] !== UNKNOWN) o[k][n] = String(o[k][n]);
    if (LISTS.has(k) && !Array.isArray(o[k])) type(k, 'set of string', r.body.at[k]);
    if (!t.blocks?.[k] && !MAPS.has(k) && !LISTS.has(k) && typeof o[k] === 'object') type(k, 'string', r.body.at[k]);
  }
  for (const b of r.body.blocks) for (const k of words(t.blocks?.[b.type]?.list)) { const v = b.body.attrs[k] && evaluate(b.body.attrs[k], s); if (v && v !== UNKNOWN && !Array.isArray(v)) type(k, 'list of string', b.body.at[k]); }
  for (const k of ['cidr_block', 'destination_cidr_block']) if (typeof o[k] === 'string' && o[k] !== UNKNOWN && !/^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/.test(o[k])) die(`"${o[k]}" is not a valid CIDR block: invalid CIDR address: ${o[k]}`, '', { ...r.body.at[k], with: `${r.type}.${r.name}` });
  for (const k of t.one) if (!(k in o) && r.type !== 'aws_instance') sim(`${r.type} without ${k} is not simulated. Add it.`);
  return o;
}

function instances(r, s) {
  const a = r.body.attrs;
  const base = `${r.type}.${r.name}`;
  if (a.count) {
    const n = evaluate(a.count, s);
    if (n === UNKNOWN) die('Invalid count argument', 'The "count" value depends on resource attributes that cannot be determined until apply, so Terraform cannot predict how many instances will be created. To work around this, use the -target argument to first apply only the resources that the count depends on.', r.body.at.count);
    if (!Number.isInteger(Number(n)) || n < 0) die('Invalid count argument', 'The given "count" argument value is unsuitable: must be a whole number that is zero or more.', r.body.at.count);
    return Array.from({ length: Number(n) }, (_, i) => ({ addr: `${base}[${i}]`, now: { count: i } }));
  }
  if (a.for_each) {
    const v = evaluate(a.for_each, s);
    if (v === UNKNOWN) die('Invalid for_each argument', 'The "for_each" set includes values derived from resource attributes that cannot be determined until apply, and so Terraform cannot determine the full set of keys that will identify the instances of this resource.', r.body.at.for_each);
    const set = a.for_each.k === 'call' && ['toset', 'setunion'].includes(a.for_each.fn);
    if (typeof v !== 'object' || (Array.isArray(v) && !set && !isSet(a.for_each, s.cfg))) die('Invalid for_each argument', `The given "for_each" argument value is unsuitable: the "for_each" argument must be a map, or set of strings, and you have provided a value of type ${Array.isArray(v) ? (a.for_each.path?.[0] === 'var' && s.cfg.vars[a.for_each.path[1]]?.body.attrs.type ? 'list of string' : 'tuple') : typeof v}.`, r.body.at.for_each);
    return (Array.isArray(v) ? v.map((x) => [x, x]) : Object.keys(v).sort().map((k) => [k, v[k]])).map(([k, x]) => ({ addr: `${base}["${k}"]`, now: { each: { key: k, value: x } } }));
  }
  return [{ addr: base, now: {} }];
}
// A local value or a variable can hold a set as well.
const isSet = (e, cfg) => (e.k === 'call' ? e.fn === 'toset' : e.k === 'cond' ? isSet(e.a, cfg) : e.k === 'ref' && (e.path[0] === 'local' ? isSet(cfg.locals[e.path[1]].e, cfg) : e.path[0] === 'var' && cfg.vars[e.path[1]]?.body.attrs.type?.fn === 'set'));

// ---- plan and apply ---------------------------------------------------------------------------

// Takes an object that already exists in the account into the state.
function adopt(w, addr, id) {
  const type = addr.split('.')[0];
  const real = Object.hasOwn(w.cloud, id) ? w.cloud[id] : null;
  if (!real || real.type !== type || real.state === 'terminated') tfErr('Cannot import non-existent remote object', wrap(`While attempting to import an existing object to "${addr}", the provider detected that no object exists with the given id. Only pre-existing objects can be imported; check that the id is correct and that it is associated with the provider's configured region or endpoint, or use "terraform apply" to create a new remote object for this resource.`));
  return { addr, type, id, attrs: structuredClone(real.attrs), keys: Object.keys(real.attrs), computed: TYPES[type].out(id, hash(id), real.priv ? real : undefined) };
}

export function plan(w, dir, { all = {}, destroy = false, saved = null } = {}) {
  const T = w.tf[dir];
  const cfg = load(w, dir, 'plan', saved);
  lint(cfg, scopeOf(w, { cfg, state: [] }).read);
  const { vars, bad, warn, missing, broken } = scope(w, dir, cfg, all);
  if (bad.length) { const e = new TfError(bad); if (missing.length === bad.length) e.missing = missing.map((n) => cfg.vars[n]); if (broken.length) { const ok = T.state.filter((x) => { const r = cfg.res.find((y) => x.addr.replace(/\[.*/, '') === `${y.type}.${y.name}`); return !r || !uses(r, cfg, broken); }); e.out = `${ok.map((x) => `${x.addr}: Refreshing state... [id=${x.id}]\n`).join('')}\nPlanning failed. Terraform encountered an error while generating this plan.\n\n`; } throw e; }
  const state = structuredClone(T.state);
  const drift = [];
  const refreshed = state.map((x) => `${x.addr}: Refreshing state... [id=${x.id}]`);
  for (const [from, to] of cfg.moved) for (const x of state) if (x.addr === from && !state.some((y) => y.addr === to)) { x.addr = to; x.moved = from; }
  if (!destroy) for (const m of cfg.imports) {
    if (state.some((x) => x.addr === m.to)) continue;
    if (!cfg.res.some((x) => m.to === `${x.type}.${x.name}` || m.to.startsWith(`${x.type}.${x.name}[`))) die('Configuration for import target does not exist', `The configuration for the given import target ${m.to} does not exist. All target instances must have an associated configuration to be imported.`, bare(m.toPos));
    const id = evaluate(m.id, scopeOf(w, { cfg, vars, state }));
    if (id === UNKNOWN) die('Invalid import id argument', 'The import block "id" argument depends on resource attributes that cannot be determined until apply, so Terraform cannot plan to import this resource.', bare(m.pos));
    state.push({ ...adopt(w, m.to, id), imported: true });
    refreshed.push(`${m.to}: Preparing import... [id=${id}]`, `${m.to}: Refreshing state... [id=${id}]`);
  }
  for (const x of [...state]) {
    const real = w.cloud[x.id]?.state === 'terminated' ? undefined : w.cloud[x.id];
    if (!real) { drift.push(`${x.addr} has been deleted`); state.splice(state.indexOf(x), 1); continue; }
    if (!eq(x.attrs, real.attrs)) { drift.push(`${x.addr} has changed`); x.attrs = structuredClone(real.attrs); }
  }
  const actions = [];
  const wanted = new Set();
  const stale = new Set();
  const planned = new Map();
  const s = scopeOf(w, { cfg, vars, state, stale, planned, wanted });
  if (!destroy) for (const r of ordered(cfg)) for (const { addr, now } of instances(r, s)) {
    const after = bodyVal(r, scopeOf(w, { ...s, now }));
    wanted.add(addr);
    const cur = state.find((x) => x.addr === addr);
    const targeted = !all.target || all.target.some((t) => addr === t || addr.startsWith(`${t}[`));
    if (!cur) { planned.set(addr, after); if (targeted) actions.push({ act: 'create', addr, r, now, after }); continue; }
    const diff = {};
    for (const k of new Set([...Object.keys(after), ...(cur.keys ?? [])])) if (!eq(after[k], cur.attrs[k])) diff[k] = [cur.attrs[k], after[k]];
    if (Object.keys(diff).length && targeted) {
      const force = Object.keys(diff).filter((k) => TYPES[r.type].force.includes(k));
      if (diff.user_data && after.user_data_replace_on_change) force.push('user_data');
      actions.push({ act: force.length ? 'replace' : 'update', addr, r, now, after, diff, force, cur });
      if (force.length) stale.add(addr);
      planned.set(addr, TYPES[r.type].any && diff.input ? { ...after, output: UNKNOWN } : after);
    } else if (cur.moved) actions.push({ act: 'move', addr, from: cur.moved, cur });
    else if (cur.imported && targeted) actions.push({ act: 'import', addr, cur });
  }
  for (const x of state) if (!wanted.has(x.addr)) actions.push({ act: 'delete', addr: x.addr, cur: x });
  const outs = destroy ? {} : Object.fromEntries(Object.entries(cfg.outputs).map(([k, o]) => {
    const hide = o.body.attrs.sensitive?.v === true;
    if (!hide && secret(o.body.attrs.value, cfg)) die('Output refers to sensitive values', 'To reduce the risk of accidentally exporting sensitive data that was intended to be only internal, Terraform requires that any root module output containing sensitive data be explicitly marked as sensitive, to confirm your intent.\n\nIf you do intend to export this data, annotate the output value as sensitive by adding the following argument:\n    sensitive = true', bare(o.pos));
    return [k, { v: plainOf(evaluate(o.body.attrs.value, s)), hide }];
  }));
  const p = { cfg, vars, state, actions, drift, outs, refreshed, warn, old: T.outputs ?? {}, hidden: T.hidden ?? [], destroy };
  for (const a of actions) if (a.act === 'delete' || a.act === 'replace') {
    const r = cfg.res.find((x) => a.addr === `${x.type}.${x.name}` || a.addr.startsWith(`${x.type}.${x.name}[`));
    if (r?.body.blocks.find((b) => b.type === 'lifecycle')?.body.attrs.prevent_destroy?.v !== true) continue;
    const e = new TfError([diag('Instance cannot be destroyed', `Resource ${a.addr} has lifecycle.prevent_destroy set, but the plan calls for this resource to be destroyed. To avoid this error and continue with the plan, either disable lifecycle.prevent_destroy or reduce the scope of the plan using the -target option.`, bare(r.pos))]);
    e.out = render(p, true);
    throw e;
  }
  return p;
}
// An object that stands for a whole resource becomes a normal value.
const plainOf = (v) => (Array.isArray(v) ? v.map(plainOf) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainOf(x)])) : v === undefined ? null : v);

const count = (p) => { const n = (a) => p.actions.filter((x) => a.includes(x.act)).length; return { add: n(['create', 'replace']), change: n(['update']), destroy: n(['delete', 'replace']), take: p.actions.filter((x) => x.cur?.imported).length }; };
const outDiff = (p) => {
  const out = [];
  for (const k of [...new Set([...Object.keys(p.outs), ...Object.keys(p.old)])].sort()) {
    const [a, b] = [p.old[k], p.outs[k]?.v];
    const hide = p.outs[k]?.hide || p.hidden.includes(k);
    if (!(k in p.outs)) out.push([k, '-', hide ? SECRET : a]); else if (!(k in p.old)) out.push([k, '+', hide ? SECRET : b]); else if (!eq(a, b)) out.push([k, '~', hide ? SECRET : a, hide ? SECRET : b]);
  }
  return out;
};

// ---- printing ---------------------------------------------------------------------------------

const quote = (k, q) => (q || !/^[A-Za-z_][\w-]*$/.test(k) ? `"${k}"` : k);
// A value as Terraform prints it. n: the column where the name starts. sign: + or -, or a space.
function show(v, n, sign = ' ', q = false) {
  const pad = (m, c = sign) => `${' '.repeat(m - 2)}${c} `;
  if (v === undefined || v === null) return 'null';
  if (v === UNKNOWN || v === SECRET) return v;
  if (typeof v === 'string') return v.includes('\n') ? `<<-EOT\n${v.replace(/\n$/, '').split('\n').map((l) => `${' '.repeat(n + 4)}${l}`).join('\n')}\n${' '.repeat(n)}EOT` : JSON.stringify(v);
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => `${pad(n + 4)}${show(x, n + 4, sign)},\n`).join('')}${' '.repeat(n)}]` : '[]';
  const keys = Object.keys(v).filter((k) => k !== '#');
  if (!keys.length) return '{}';
  const w = Math.max(...keys.map((k) => quote(k, q).length));
  return `{\n${keys.sort().map((k) => `${pad(n + 4)}${quote(k, q).padEnd(w)} = ${show(v[k], n + 4, sign)}\n`).join('')}${v['#'] ? `${' '.repeat(n + 4)}# (${v['#']} unchanged attribute${v['#'] > 1 ? 's' : ''} hidden)\n` : ''}${' '.repeat(n)}}`;
}
// A list shows one unchanged neighbour on each side of a change and hides the others. A set hides all of them.
function listDiff(a, b, n, set) {
  const len = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i][j] = eq(a[i], b[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const ops = [];
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(a[i], b[j])) { ops.push([' ', a[i++], j++]); continue; }
    if (!set && a.length === b.length) { ops.push(['~', a[i++], b[j++]]); continue; }
    const gone = i < a.length && (j >= b.length || len[i + 1][j] >= len[i][j + 1]);
    if (!set && i < a.length && j < b.length && obj(a[i]) && obj(b[j])) ops.push(['~', a[i++], b[j++]]);
    else if (gone) ops.push(['-', a[i++]]);
    else ops.push(['+', b[j++]]);
  }
  const near1 = (k) => !set && [k - 1, k + 1].some((m) => ops[m] && ops[m][0] !== ' ');
  let out = '[\n';
  let hid = 0;
  const flush = () => { if (hid) out += `${' '.repeat(n + 4)}# (${hid} unchanged element${hid > 1 ? 's' : ''} hidden)\n`; hid = 0; };
  ops.forEach(([c, x, y], k) => {
    if (c === ' ' && !near1(k)) { hid++; return; }
    if (!set) flush();
    out += `${' '.repeat(n + 2)}${c} ${c === '~' ? change(x, y, n + 4) : show(x, n + 4, c)},\n`;
  });
  flush();
  return `${out}${' '.repeat(n)}]`;
}
function change(a, b, n, q) {
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== '#').sort();
    const w = Math.max(...keys.map((k) => quote(k, q).length));
    const same = keys.filter((k) => eq(a[k], b[k]) && !(q && k === 'Name'));
    return `{\n${keys.filter((k) => !same.includes(k)).map((k) => { const c = !(k in b) ? '-' : !(k in a) ? '+' : eq(a[k], b[k]) ? ' ' : '~'; return `${' '.repeat(n + 2)}${c} ${quote(k, q).padEnd(w)} = ${c === '~' ? change(a[k], b[k], n + 4) : c === '-' ? `${show(a[k], n + 4, '-')} -> null` : show(b[k], n + 4, c)}\n`; }).join('')}${same.length ? `${' '.repeat(n + 4)}# (${same.length} unchanged ${q ? 'element' : 'attribute'}${same.length > 1 ? 's' : ''} hidden)\n` : ''}${' '.repeat(n)}}`;
  }
  if (Array.isArray(a) && Array.isArray(b)) return listDiff(a, b, n, q === 'set');
  return `${show(a, n, '-')} -> ${show(b, n, '+')}`;
}

// The attributes of a resource with everything the provider adds. Blocks that the provider treats as lists get their empty fields.
function full(type, attrs, r, cfg, created) {
  const t = TYPES[type];
  const o = { ...(created ? { id: UNKNOWN, ...(t.any ? {} : { region: REGION }), ...t.more } : {}), ...attrs };
  if (attrs.tags && t.opt.includes('tags')) o.tags_all = attrs.tags;
  for (const [k, spec] of Object.entries(t.blocks ?? {})) if (attrs[k] && !spec.nested) o[k] = attrs[k].map((x) => { const y = { ...spec.fill, ...x }; const gone = (spec.hidden ?? 0) - (spec.fill && 'description' in x ? 1 : 0); return gone ? { ...y, '#': gone } : y; });
  for (const k of Object.keys(o)) if (o[k] !== undefined && (t.secret === k || (r && r.body.attrs[k] && secret(r.body.attrs[k], cfg)))) o[k] = SECRET;
  return o;
}

function section(type, o, sign, n = 8) {
  const t = TYPES[type];
  const nested = (k) => t.blocks?.[k]?.nested;
  const names = Object.keys(o).filter((k) => !nested(k) && o[k] !== undefined).sort();
  const w = Math.max(...names.map((k) => k.length));
  const lead = `${' '.repeat(n - 2)}${sign} `;
  const end = sign === '-' ? ' -> null' : '';
  let out = names.map((k) => `${lead}${k.padEnd(w)} = ${show(o[k], n, sign, MAPS.has(k))}${end}\n`).join('');
  const blocks = Object.keys(o).filter((k) => nested(k) && Array.isArray(o[k]));
  for (const k of [...new Set([...blocks, ...(sign === '+' ? t.sub : [])])].sort()) {
    if (!blocks.includes(k)) { out += `\n${lead}${k} (known after apply)\n`; continue; }
    for (const x of o[k]) out += `\n${lead}${k} ${show(sign === '+' ? { ...t.blocks[k].known, ...x } : x, n, sign)}\n`;
  }
  return out;
}

function changed(a, cfg) {
  const type = a.addr.split('.')[0];
  const t = TYPES[type];
  const old = full(type, a.cur.attrs, a.r, cfg);
  const next = full(type, a.after, a.r, cfg);
  const diff = Object.keys(a.diff);
  if (diff.includes('tags')) diff.push('tags_all');
  const gone = a.act === 'replace' ? Object.keys(t.more).filter((k) => !(k in a.after) && t.more[k] === UNKNOWN && k in (a.cur.computed ?? {})) : t.any && a.diff.input ? ['output'] : [];
  const still = ['name', 'tags', 'bucket'].filter((k) => k in next && !diff.includes(k));
  const nested = (k) => t.blocks?.[k]?.nested;
  const names = ['id', ...diff, ...gone, ...still].filter((k) => !nested(k)).sort();
  const w = Math.max(...names.map((k) => k.length));
  let out = '';
  for (const k of names) {
    const lead = k === 'id' ? (a.act === 'replace' ? '~' : ' ') : still.includes(k) ? ' ' : gone.includes(k) ? '~' : old[k] === undefined ? '+' : next[k] === undefined ? '-' : '~';
    const v = k === 'id' ? (a.act === 'replace' ? `"${a.cur.id}" -> ${UNKNOWN}` : `"${a.cur.id}"`) : still.includes(k) ? show(next[k], 8, ' ', MAPS.has(k)) : gone.includes(k) ? `${show(a.cur.computed[k], 8, '-')} -> ${UNKNOWN}` : lead === '+' ? show(next[k], 8, '+', MAPS.has(k)) : lead === '-' ? `${show(old[k], 8, '-', MAPS.has(k))} -> null` : old[k] === SECRET ? SECRET : change(old[k], next[k], 8, LISTS.has(k) ? 'set' : MAPS.has(k));
    out += `      ${lead} ${k.padEnd(w)} = ${v}${a.force?.includes(k) && !t.any ? ' # forces replacement' : ''}\n`;
  }
  const hidden = t.names.filter((k) => !names.includes(k) && !nested(k) && (k === 'region' || k in t.more || old[k] !== undefined) && !(t.any && old[k] === undefined && !(k in (a.cur.computed ?? {})))).length;
  if (hidden > 0) out += `        # (${hidden} unchanged attribute${hidden > 1 ? 's' : ''} hidden)\n`;
  for (const k of diff.filter(nested)) out += `\n      ~ ${k} ${change(old[k]?.[0] ?? {}, next[k]?.[0] ?? {}, 8)}\n`;
  if (t.sub.length) out += `\n        # (${t.sub.length} unchanged blocks hidden)\n`;
  return out;
}

function render(p, failed = false) {
  let out = p.refreshed.length ? `${p.refreshed.join('\n')}\n` : '';
  if (p.drift.length) out += `\nNote: Objects have changed outside of Terraform\n\nTerraform detected the following changes made outside of Terraform since the\nlast "terraform apply" which may have affected this plan:\n\n${p.drift.map((d) => `  # ${d}`).join('\n')}\n\nUnless you have made equivalent changes to your configuration, or ignored the\nrelevant attributes using ignore_changes, the following plan may include\nactions to undo or respond to these changes.\n\n─────────────────────────────────────────────────────────────────────────────\n`;
  const outs = outDiff(p);
  const real = p.actions.filter((a) => a.act !== 'move' && a.act !== 'import');
  if (!p.actions.length && !outs.length) return `${out}\n${p.destroy ? 'No changes. No objects need to be destroyed.\n\nEither you have not created any objects yet or the existing objects were\nalready deleted outside of Terraform.\n' : 'No changes. Your infrastructure matches the configuration.\n\nTerraform has compared your real infrastructure against your configuration\nand found no differences, so no changes are needed.\n'}`;
  if (p.actions.length) {
    const has = (k) => real.some((a) => a.act === k);
    out += `\nTerraform used the selected providers to generate the following execution\nplan.${real.length ? ` Resource actions are indicated with the following symbols:\n${has('create') ? '  + create\n' : ''}${has('update') ? '  ~ update in-place\n' : ''}${has('delete') ? '  - destroy\n' : ''}${has('replace') ? '-/+ destroy and then create replacement\n' : ''}` : '\n'}\n${failed ? 'Terraform planned the following actions, but then encountered a problem' : 'Terraform will perform the following actions'}:\n`;
    for (const a of [...p.actions].sort((x, y) => (x.addr < y.addr ? -1 : 1))) {
      const [t, n] = a.addr.split('.');
      const head = `resource "${t}" "${n.replace(/\[.*/, '')}" {\n`;
      if (a.act === 'move') { out += `\n  # ${a.from} has moved to ${a.addr}\n    ${head}        id = "${a.cur.id}"\n        # (${TYPES[t].names.length - 1} unchanged attributes hidden)\n    }\n`; continue; }
      if (a.act === 'import') { out += `\n  # ${a.addr} will be imported\n    ${head}${section(t, { ...full(t, a.cur.attrs, null, p.cfg), ...a.cur.computed, id: a.cur.id }, ' ')}    }\n`; continue; }
      out += `\n  # ${a.addr} ${{ create: 'will be created', update: 'will be updated in-place', replace: 'must be replaced', delete: 'will be destroyed' }[a.act]}\n`;
      if (a.cur?.imported) out += `  # (imported from "${a.cur.id}")\n`;
      if (a.act === 'delete' && !p.destroy) out += `  # (because ${p.cfg.res.some((x) => a.addr.startsWith(`${x.type}.${x.name}[`)) ? (/\["/.test(a.addr) ? `key ${a.addr.slice(a.addr.indexOf('['))} is not in for_each map` : `index ${a.addr.slice(a.addr.indexOf('['))} is out of range for count`) : `${a.addr.replace(/\[.*/, '')} is not in configuration`})\n`;
      out += `${{ create: '  + ', update: '  ~ ', replace: '-/+ ', delete: '  - ' }[a.act]}${head}`;
      if (a.act === 'create') out += section(t, full(t, a.after, a.r, p.cfg, true), '+');
      else if (a.act === 'delete') out += section(t, { ...full(t, a.cur.attrs, null, p.cfg), ...a.cur.computed, id: a.cur.id }, '-');
      else out += changed(a, p.cfg);
      out += '    }\n';
    }
    const c = count(p);
    out += `\nPlan: ${c.take ? `${c.take} to import, ` : ''}${c.add} to add, ${c.change} to change, ${c.destroy} to destroy.\n`;
  }
  if (outs.length) {
    const w = Math.max(...outs.map(([k]) => k.length));
    out += `\nChanges to Outputs:\n${outs.map(([k, c, a, b]) => `  ${c} ${k.padEnd(w)} = ${c === '~' ? (a === SECRET ? SECRET : change(a, b, 4)) : c === '-' ? `${show(a, 4, '-')} -> null` : show(a, 4, '+')}\n`).join('')}`;
    if (!p.actions.length) out += '\nYou can apply this plan to save these new output values to the Terraform\nstate, without changing any real infrastructure.\n';
  }
  return out + (p.warn.length ? `${p.warn.join('\n')}\n` : '');
}

// The values of terraform output, where nothing has a sign in front of it.
const plainOut = (v, n = 0) => (v && typeof v === 'object' ? (Array.isArray(v) ? (v.length ? `[\n${v.map((x) => `${' '.repeat(n + 2)}${plainOut(x, n + 2)},\n`).join('')}${' '.repeat(n)}]` : '[]') : Object.keys(v).length ? `{\n${Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => `${' '.repeat(n + 2)}"${k}" = ${plainOut(x, n + 2)}\n`).join('')}${' '.repeat(n)}}` : '{}') : typeof v === 'string' && v.includes('\n') ? `<<EOT\n${v}\nEOT` : JSON.stringify(v ?? null));

function save(w, dir) {
  const T = w.tf[dir];
  T.serial = (T.serial ?? 0) + 1;
  w.fs.nodes[`${dir}/terraform.tfstate`] = { t: 'f', m: 0o644, o: 'dev', c: JSON.stringify({ version: 4, serial: T.serial, outputs: T.outputs ?? {}, resources: T.state.map((x) => ({ address: x.addr, type: x.type, id: x.id, attributes: x.attrs })) }, null, 2) + '\n' };
}

// Creates the object in the account. What AWS would refuse is refused here as well.
function make(w, a, attrs) {
  const { type } = a.r;
  const t = TYPES[type];
  const h = hash(type + JSON.stringify(attrs) + w.id('cloud'));
  const no = (what, op, code, text) => die(`${what}: operation error ${op}, https response error StatusCode: 400, RequestID: ${h.slice(0, 8)}-${h.slice(0, 4)}-4${h.slice(4, 7)}-a${h.slice(1, 4)}-${h.slice(0, 12)}, api error ${code}: ${text}`, '', { ...a.r.pos, with: a.addr });
  let id = typeof t.id === 'string' ? t.id + h.slice(0, 12) : t.id(attrs, h);
  if (type === 'aws_s3_bucket_versioning') id = `${id}/versioning`;
  const of = (x) => w.cloud[x]?.attrs;
  if (type === 'aws_s3_bucket') {
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(id)) die(`validating S3 Bucket (${id}) name: ${id.length < 3 || id.length > 63 ? `expected length of bucket to be in the range (3 - 63), got ${id}` : `only lowercase alphanumeric characters and hyphens allowed in "${id}"`}`, '', { ...a.r.pos, with: a.addr });
    if (w.cloud[id]) no(`creating S3 Bucket (${id})`, 'S3: CreateBucket', 'BucketAlreadyOwnedByYou', 'Your previous request to create the named bucket succeeded and you already own it.');
  }
  if (type === 'aws_db_instance' && w.cloud[id]) no(`creating RDS DB Instance (${id})`, 'RDS: CreateDBInstance', 'DBInstanceAlreadyExists', 'DB instance already exists');
  if (type === 'aws_subnet' && of(attrs.vpc_id)) {
    const size = (c) => Number(c.split('/')[1]);
    const net = of(attrs.vpc_id).cidr_block;
    const c = attrs.cidr_block;
    if (!inCidr(c.split('/')[0], net) || size(c) < size(net)) no('creating EC2 Subnet', 'EC2: CreateSubnet', 'InvalidSubnet.Range', `The CIDR '${c}' is invalid.`);
    if (Object.values(w.cloud).some((x) => x.type === 'aws_subnet' && x.attrs.vpc_id === attrs.vpc_id && (inCidr(c.split('/')[0], x.attrs.cidr_block) || inCidr(x.attrs.cidr_block.split('/')[0], c)))) no('creating EC2 Subnet', 'EC2: CreateSubnet', 'InvalidSubnet.Conflict', `The CIDR '${c}' conflicts with another subnet`);
  }
  if (type === 'aws_security_group') { attrs.name ??= `terraform-20270104090000${h.slice(0, 8)}`; if (Object.values(w.cloud).some((x) => x.type === type && x.attrs.name === attrs.name && x.attrs.vpc_id === attrs.vpc_id)) no(`creating Security Group (${attrs.name})`, 'EC2: CreateSecurityGroup', 'InvalidGroup.Duplicate', `The security group '${attrs.name}' already exists for VPC '${attrs.vpc_id}'`); }
  if (type === 'aws_instance') {
    if (!/^ami-[0-9a-f]{8,17}$/.test(attrs.ami)) no('creating EC2 Instance', 'EC2: RunInstances', 'InvalidAMIID.Malformed', `Invalid id: "${attrs.ami}"`);
    for (const g of attrs.vpc_security_group_ids ?? []) if (!of(g)) no('creating EC2 Instance', 'EC2: RunInstances', 'InvalidGroup.NotFound', `The security group '${g}' does not exist`); else if (of(attrs.subnet_id) && of(g).vpc_id !== of(attrs.subnet_id).vpc_id) no('creating EC2 Instance', 'EC2: RunInstances', 'InvalidParameter', `Security group ${g} and subnet ${attrs.subnet_id} belong to different networks.`);
    if (of(attrs.subnet_id)) { id = launch(w, structuredClone(attrs), { app: appFrom(attrs.user_data ?? ''), ...('associate_public_ip_address' in attrs ? { pub: attrs.associate_public_ip_address } : {}) }); return { id, computed: t.out(id, h, w.cloud[id]) }; }
  }
  w.cloud[id] = { type, attrs: structuredClone(attrs) };
  if (type === 'aws_route_table') Object.assign(w.cloud[id], { routes: routes(w, attrs), subnets: [] });
  link(w, type, attrs, true);
  return { id, computed: t.out(id, h, undefined, attrs) };
}
const routes = (w, a) => [{ cidr: w.cloud[a.vpc_id]?.attrs.cidr_block ?? '10.0.0.0/16', to: 'local' }, ...(a.route ?? []).map((r) => ({ cidr: r.cidr_block, to: r.gateway_id }))];
// A route and an association are part of a route table.
function link(w, type, a, on) {
  const t = w.cloud[a.route_table_id];
  if (!t?.routes) return;
  if (type === 'aws_route') { t.routes = t.routes.filter((r) => r.cidr !== a.destination_cidr_block); if (on) t.routes.push({ cidr: a.destination_cidr_block, to: a.gateway_id }); }
  if (type === 'aws_route_table_association') { t.subnets = (t.subnets ?? []).filter((x) => x !== a.subnet_id); if (on) t.subnets.push(a.subnet_id); }
}
const time = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60}s`);
const waits = (addr, what, secs, id = '') => { const n = secs > 60 ? 2 : Math.floor(secs / 10); return Array.from({ length: n }, (_, i) => `${addr}: Still ${what}... [${id}${String(Math.floor((i + 1) / 6)).padStart(2, '0')}m${String(((i + 1) * 10) % 60).padStart(2, '0')}s elapsed]\n`).join(''); };

function apply(w, dir, p) {
  const T = w.tf[dir];
  const taken = p.actions.filter((a) => a.cur?.imported);
  const c = count(p);
  T.state = p.state.map((x) => { delete x.moved; delete x.imported; return x; });
  const live = (now) => scopeOf(w, { cfg: p.cfg, vars: p.vars, state: T.state, now });
  const deps = p.cfg.res.length ? ordered(p.cfg).map((r) => `${r.type}.${r.name}`) : [];
  const rank = (a) => { const i = deps.indexOf(a.addr.replace(/\[.*/, '')); return i < 0 ? 99 : i; };
  let out = taken.map((a) => `${a.addr}: Importing... [id=${a.cur.id}]\n${a.addr}: Import complete [id=${a.cur.id}]\n`).join('');
  try {
    for (const a of p.actions.filter((x) => x.act === 'delete' || x.act === 'replace').sort((x, y) => rank(y) - rank(x))) {
      const secs = a.addr.startsWith('aws_instance') ? 31 : 1;
      out += `${a.addr}: Destroying... [id=${a.cur.id}]\n${waits(a.addr, 'destroying', secs, `id=${a.cur.id}, `)}`;
      link(w, a.cur.type, a.cur.attrs, false);
      delete w.cloud[a.cur.id];
      T.state = T.state.filter((x) => x.addr !== a.addr);
      out += `${a.addr}: Destruction complete after ${time(secs)}\n`;
    }
    for (const a of p.actions) {
      if (a.act === 'create' || a.act === 'replace') {
        const { secs } = TYPES[a.r.type];
        out += `${a.addr}: Creating...\n`;
        const attrs = bodyVal(a.r, live(a.now));
        const keys = Object.keys(attrs);
        const m = make(w, a, attrs);
        T.state.push({ addr: a.addr, type: a.r.type, attrs, keys, ...m });
        out += `${waits(a.addr, 'creating', secs)}${a.addr}: Creation complete after ${time(secs)} [id=${m.id}]\n`;
      }
      if (a.act === 'update') {
        const x = T.state.find((y) => y.addr === a.addr);
        out += `${a.addr}: Modifying... [id=${x.id}]\n`;
        const attrs = bodyVal(a.r, live(a.now));
        link(w, x.type, x.attrs, false);
        x.attrs = { ...x.attrs, ...attrs };
        for (const k of x.keys ?? []) if (!(k in attrs)) delete x.attrs[k];
        x.keys = Object.keys(attrs);
        w.cloud[x.id].attrs = structuredClone(x.attrs);
        if (TYPES[x.type].any) x.computed = TYPES[x.type].out(x.id, '', undefined, x.attrs);
        if (x.type === 'aws_route_table') w.cloud[x.id].routes = routes(w, x.attrs);
        link(w, x.type, x.attrs, true);
        out += `${a.addr}: Modifications complete after 1s [id=${x.id}]\n`;
      }
    }
    T.outputs = p.destroy ? {} : Object.fromEntries(Object.entries(p.cfg.outputs).map(([k, o]) => [k, plainOf(evaluate(o.body.attrs.value, live()))]));
    T.hidden = Object.keys(p.outs).filter((k) => p.outs[k].hide);
  } catch (e) { e.out = (e.out ?? '') + out; throw e; } finally { save(w, dir); }
  return `${out}\n${p.destroy ? `Destroy complete! Resources: ${c.destroy} destroyed.` : `Apply complete! Resources: ${c.take ? `${c.take} imported, ` : ''}${c.add} added, ${c.change} changed, ${c.destroy} destroyed.`}\n${Object.keys(T.outputs).length ? `\nOutputs:\n\n${listOut(T)}\n` : ''}`;
}
const listOut = (T) => Object.keys(T.outputs).sort().map((k) => `${k} = ${T.hidden?.includes(k) ? '<sensitive>' : plainOut(T.outputs[k])}`).join('\n');

// ---- the command ------------------------------------------------------------------------------

const BROKEN = 'Terraform encountered problems during initialisation, including problems with the configuration, described below.\n\nThe Terraform configuration must be valid before initialization so that Terraform can determine which modules and providers need to be installed.';
const NOTE = '\n─────────────────────────────────────────────────────────────────────────────\n\n';

function init(w, dir, T) {
  const start = 'Initializing the backend...\n';
  let cfg;
  try { cfg = load(w, dir); } catch (e) { if (!(e instanceof TfError)) throw e; const x = new TfError([box('Error', wrap(BROKEN), ''), ...e.diags]); x.out = start; throw x; }
  const v = Object.values(VERSIONS).reverse().find((x) => !cfg.version || fits(x, cfg.version)) ?? exact(cfg.version) ?? sim(`version "${cfg.version}" of the AWS provider is not available here. Use "~> 6.0".`);
  const again = T.init === v;
  T.init = v;
  if (!again) w.fs.write(`${dir}/.terraform.lock.hcl`, `# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/hashicorp/aws" {\n  version = "${v}"${cfg.version ? `\n  constraints = "${cfg.version}"` : ''}\n}\n`);
  return `${start}Initializing provider plugins...\n${again ? `- Reusing previous version of hashicorp/aws from the dependency lock file\n- Using previously-installed hashicorp/aws v${v}\n` : `- Finding ${cfg.version ? `hashicorp/aws versions matching "${cfg.version}"` : 'latest version of hashicorp/aws'}...\n- Installing hashicorp/aws v${v}...\n- Installed hashicorp/aws v${v} (signed by HashiCorp)\nTerraform has created a lock file .terraform.lock.hcl to record the provider\nselections it made above. Include this file in your version control repository\nso that Terraform can guarantee to make the same selections by default when\nyou run "terraform init" in the future.\n`}\nTerraform has been successfully initialized!\n\nYou may now begin working with Terraform. Try running "terraform plan" to see\nany changes that are required for your infrastructure. All Terraform commands\nshould now work.\n\nIf you ever set or change modules or backend configuration for Terraform,\nrerun this command to reinitialize your working directory. If you forget, other\ncommands will detect it and remind you to do so if necessary.`;
}

export const terraform = {
  tf: (c) => terraform.terraform(c), tofu: (c) => terraform.terraform(c),
  terraform({ w, args }) {
    const dir = w.cwd;
    const { f, all, _ } = getopt(args.map((a) => (/^-[a-z]{2,}/.test(a) ? '-' + a : a)), 'var target var-file out');
    const [verb, ...r] = _;
    const T = (w.tf[dir] ??= { init: false, state: [] });
    const approved = w.approved;
    w.approved = false;
    const ready = () => { if (!T.init) { load(w, dir, verb); if (verb === 'validate') tfErr('Missing required provider', "This configuration requires provider registry.terraform.io/hashicorp/aws,\nbut that provider isn't available. You may be able to install it\nautomatically by running:\n  terraform init"); tfErr('Inconsistent dependency lock file', 'The following dependency selections recorded in the lock file are\ninconsistent with the current configuration:\n  - provider registry.terraform.io/hashicorp/aws: required by this configuration but no version is selected\n\nTo make the initial dependency selections that will initialize the\ndependency lock file, run:\n  terraform init'); } };
    const unlocked = () => { if (T.lock) tfErr('Error acquiring the state lock', `Error message: resource temporarily unavailable\nLock Info:\n  ID:        ${T.lock.id}\n  Operation: ${T.lock.op}\n  Who:       ${T.lock.who}\n  Created:   ${T.lock.created}\n\nTerraform acquires a state lock to protect the state from being written\nby multiple users at the same time. Please resolve the issue above and try\nagain. For most commands, you can disable locking with the "-lock=false"\nflag, but this is not recommended.`); };
    // A variable without a value is asked for, one after the other.
    const planned = (o) => {
      try { return plan(w, dir, o); } catch (e) {
        if (!e.missing || f.input === 'false') throw e;
        const [v] = e.missing;
        w.pending = { argv: ['terraform', ...args], name: v.labels[0] };
        const text = v.body.attrs.description?.v;
        return { ask: `var.${v.labels[0]}\n${text ? `  ${text}\n` : ''}\n  Enter a value: ` };
      }
    };
    switch (verb) {
      case 'init': if (!w.fs.list(dir).some((n) => n.endsWith('.tf'))) return 'Terraform initialized in an empty directory!\n\nThe directory has no Terraform configuration files. You may begin working\nwith Terraform immediately by creating Terraform configuration files.'; return init(w, dir, T);
      case 'fmt': {
        const ch = [];
        const bad = [];
        for (const n of w.fs.list(dir).filter((x) => /\.tf(vars)?$/.test(x))) {
          const a = w.fs.read(`${dir}/${n}`);
          try { parseHcl(a, n); } catch (e) { if (!(e instanceof TfError)) throw e; bad.push(...e.diags); continue; }
          const b = fmtHcl(a);
          if (a !== b) { ch.push(n); if (!f.check) w.fs.write(`${dir}/${n}`, b); }
        }
        return { out: ch.join('\n'), err: bad.join('\n'), code: bad.length ? 2 : f.check && ch.length ? 3 : 0 };
      }
      case 'validate': { ready(); const cfg = load(w, dir); lint(cfg, scopeOf(w, { cfg, state: [] }).read); return 'Success! The configuration is valid.\n'; }
      case 'plan': {
        ready(); unlocked();
        const p = planned({ all, destroy: f.destroy });
        if (p.ask) return p.ask;
        const n = p.actions.length + outDiff(p).length;
        if (f.out) { T.saved = { ...T.saved, [f.out]: { serial: T.serial ?? 0, destroy: !!f.destroy, all, files: Object.fromEntries(w.fs.list(dir).filter((x) => x.endsWith('.tf')).map((x) => [x, w.fs.read(`${dir}/${x}`)])) } }; w.fs.write(w.path(f.out), 'PK (a saved plan, not readable as text)\n'); }
        return { out: render(p) + (!n ? '' : f.out ? `${NOTE}Saved the plan to: ${f.out}\n\nTo perform exactly these actions, run the following command to apply:\n    terraform apply "${f.out}"` : `${NOTE}Note: You didn't use the -out option to save this plan, so Terraform can't\nguarantee to take exactly these actions if you run "terraform apply" now.`), code: f['detailed-exitcode'] && n ? 2 : 0 };
      }
      case 'apply': case 'destroy': {
        ready(); unlocked();
        if (f['refresh-only']) { const p = plan(w, dir, { all });
          T.state = p.state.filter((x) => !x.imported);
          // Outputs come from the state as it is now. What does not exist yet has no value.
          for (const [k, o] of Object.entries(p.cfg.outputs)) try { const v = plainOf(evaluate(o.body.attrs.value, scopeOf(w, { cfg: p.cfg, vars: p.vars, state: T.state }))); if (v !== undefined && !JSON.stringify([v]).includes(UNKNOWN)) (T.outputs ??= {})[k] = v; } catch (e) { if (!(e instanceof TfError)) throw e; }
          T.hidden = Object.keys(p.outs).filter((k) => p.outs[k].hide);
          save(w, dir);
          const tail = Object.keys(T.outputs ?? {}).length ? `\n\nOutputs:\n\n${listOut(T)}` : '';
          return (p.drift.length ? `${p.drift.join('\n')}\n\nApply complete! State updated to match the real infrastructure.` : 'No changes. Your infrastructure still matches the configuration.') + tail; }
        const old = r[0] ? T.saved?.[r[0]] ?? tfErr(`Failed to load "${r[0]}" as a plan file`, `Error: stat ${r[0]}: no such file or directory`) : null;
        if (old && old.serial !== (T.serial ?? 0)) die('Saved plan is stale', 'The given plan file can no longer be applied because the state was changed by another operation after the plan was created.');
        const p = planned(old ? { all: old.all, destroy: old.destroy, saved: old.files } : { all, destroy: verb === 'destroy' || !!f.destroy });
        if (p.ask) return p.ask;
        if (old || approved) return apply(w, dir, p);
        if (!p.actions.length && !outDiff(p).length) { T.state = p.state; if (T.serial) save(w, dir); return `${render(p)}\n${p.destroy ? 'Destroy complete! Resources: 0 destroyed.' : `Apply complete! Resources: 0 added, 0 changed, 0 destroyed.${Object.keys(T.outputs ?? {}).length ? `\n\nOutputs:\n\n${listOut(T)}` : ''}`}`; }
        if (!f['auto-approve']) { w.pending = { argv: ['terraform', ...args], approve: p.destroy ? 'Destroy' : 'Apply' }; return `${render(p)}\n${p.destroy ? "Do you really want to destroy all resources?\n  Terraform will destroy all your managed infrastructure, as shown above.\n  There is no undo. Only 'yes' will be accepted to confirm." : "Do you want to perform these actions?\n  Terraform will perform the actions described above.\n  Only 'yes' will be accepted to approve."}\n\n  Enter a value: `; }
        try { return render(p) + apply(w, dir, p); } catch (e) { if (e.out != null) e.out = render(p) + e.out; throw e; }
      }
      case 'output': {
        const o = T.outputs ?? {};
        if (r[0]) return r[0] in o ? (f.raw ? (typeof o[r[0]] === 'object' ? tfErr('Unsupported value for raw output', `The -raw option only supports strings, numbers, and boolean values, but output value "${r[0]}" is ${Array.isArray(o[r[0]]) ? 'tuple' : 'object'}.\n\nUse the -json option for machine-readable representations of output values\nthat have complex types.`) : { out: String(o[r[0]]) }) : f.json ? JSON.stringify(o[r[0]]) : plainOut(o[r[0]])) : tfErr(`Output "${r[0]}" not found`, 'The output variable requested could not be found in the state\nfile. If you recently added this to your configuration, be\nsure to run `terraform apply`, since the state won\'t be updated\nwith new output variables until that command is run.');
        if (f.json) return JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { sensitive: !!T.hidden?.includes(k), type: Array.isArray(v) ? ['tuple', v.map(() => 'string')] : typeof v === 'boolean' ? 'bool' : typeof v, value: v }])), null, 2);
        if (!Object.keys(o).length) return box('Warning', 'No outputs found', wrap('The state file either has no outputs defined, or all the defined outputs are empty. Please define an output in your configuration with the `output` keyword and run `terraform refresh` for it to become available. If you are using interpolation, please verify the interpolated value is not empty. You can use the `terraform console` command to assist.'));
        return listOut(T);
      }
      case 'show': return T.state.length ? `${T.state.map((x) => showRes(x)).join('\n\n')}${Object.keys(T.outputs ?? {}).length ? `\n\n\nOutputs:\n\n${listOut(T)}` : ''}` : 'No state.';
      case 'refresh': return terraform.terraform({ w, args: ['apply', '-refresh-only', '-auto-approve'] });
      case 'state': {
        const [sv, a, b] = r;
        if (!T.state.length && sv !== 'show' && !w.fs.exists(`${dir}/terraform.tfstate`)) fail(NO_STATE);
        if (sv === 'list') return T.state.map((x) => x.addr).filter((x) => !a || x === a || x.startsWith(`${a}[`)).sort().join('\n');
        const x = T.state.find((y) => y.addr === a) ?? (sv === 'show' ? fail(`${/^[\w-]+\./.test(a) ? 'No instance found for the given address!' : `Error parsing instance address: ${a}`}\n\n${PICK}`) : tfErr('Invalid target address', 'No matching objects found. To view the available instances, use "terraform\nstate list". Please modify the address to reference a specific instance.'));
        if (sv === 'show') return showRes(x);
        unlocked();
        if (sv === 'rm') { T.state = T.state.filter((y) => y !== x); save(w, dir); return `Removed ${a}\nSuccessfully removed 1 resource instance(s).`; }
        if (sv === 'mv') { if (T.state.some((y) => y.addr === b)) tfErr('Invalid target address', `Cannot move to ${b}: there is already a resource instance at that address.`); x.addr = b; save(w, dir); return `Move "${a}" to "${b}"\nSuccessfully moved 1 object(s).`; }
        return fail(absent(`terraform state ${sv}`));
      }
      case 'import': {
        ready(); unlocked();
        const [addr, id] = r;
        const cfg = load(w, dir);
        const type = addr?.split('.')[0];
        if (!cfg.res.some((x) => addr === `${x.type}.${x.name}` || addr?.startsWith(`${x.type}.${x.name}[`))) tfErr(`resource address "${addr}" does not exist in the configuration.`, `Before importing this resource, please create its configuration in the root module. For example:\n\nresource "${type}" "${addr?.split('.')[1] ?? 'name'}" {\n  # (resource arguments)\n}`);
        const x = adopt(w, addr, id);
        if (T.state.some((x) => x.addr === addr)) tfErr('Resource already managed by Terraform', `Terraform is already managing a remote object for ${addr}. To import to this\naddress you must first remove the existing object from the state.`);
        T.state.push(x);
        save(w, dir);
        return `${addr}: Importing from ID "${id}"...\n${addr}: Import prepared!\n  Prepared ${type} for import\n${addr}: Refreshing state... [id=${id}]\n\nImport successful!\n\nThe resources that were imported are shown above. These resources are now in\nyour Terraform state and will henceforth be managed by Terraform.`;
      }
      case 'force-unlock': { if (!T.lock) tfErr('Failed to unlock state', 'The state is not locked.'); if (r[0] !== T.lock.id) tfErr('Failed to unlock state', `lock ID "${r[0]}" does not match existing lock ID "${T.lock.id}"`); delete T.lock; return 'Terraform state has been successfully unlocked!'; }
      case 'providers': { const cfg = load(w, dir); return `\nProviders required by configuration:\n.\n└── provider[registry.terraform.io/hashicorp/aws]${cfg.version ? ` ${cfg.version}` : ''}\n${T.state.length ? '\nProviders required by state:\n\n    provider[registry.terraform.io/hashicorp/aws]\n' : ''}`; }
      case 'version': return `Terraform v1.14.4 (simulated)${T.init ? `\n+ provider registry.terraform.io/hashicorp/aws v${T.init}` : ''}`;
      case 'workspace': return '* default';
      default: return fail(absent(`terraform ${verb}`));
    }
  },
};
function showRes(x) {
  const o = { ...full(x.type, x.attrs, null, { vars: {} }), ...x.computed, id: x.id };
  const nested = Object.entries(TYPES[x.type].blocks ?? {}).filter(([k, b]) => b.nested && Array.isArray(o[k]));
  const names = Object.keys(o).filter((k) => !nested.some(([n]) => n === k)).sort();
  const w = Math.max(...names.map((k) => k.length));
  return `# ${x.addr}:\nresource "${x.type}" "${x.addr.split('.')[1].replace(/\[.*/, '')}" {\n${names.map((k) => `    ${k.padEnd(w)} = ${show(o[k], 4, ' ', MAPS.has(k))}`).join('\n')}${nested.map(([k]) => o[k].map((b) => `\n\n    ${k} ${show(b, 4)}`).join('')).join('')}\n}`;
}
