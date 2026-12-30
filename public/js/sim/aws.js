// A small AWS account behind the real command line syntax. Resources live in w.cloud, which Terraform shares.
// attrs holds what Terraform compares. Everything else on an entry is run time state.
import { CmdError, basename } from './vfs.js';
import { hash } from './util.js';
import { runHandler } from './lambda.js';
import { awsName, awsUsage } from './guard.js';
import { AWS } from './real.js';
import { compile } from './jmespath.js';
import { FORMATS, format } from './awsout.js';
import * as shape from './awsshape.js';

const { REGION, ACCOUNT, arr } = shape;
export { REGION };
export const lbArn = shape.lbArn;
export const MY_IP = '198.51.100.7';

const raise = (m, code) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const usage = (m) => raise(/^(Error parsing|--zip-file)/.test(m) ? `\naws: [ERROR]: ${m}` : awsUsage(m), 252);
const sim = (m) => raise(`simulator: ${m}`, 252);
const mustExist = (svc, cmd) => { const m = awsName(AWS_WORDS, svc, cmd); if (m) raise(m, 252); };
const err = (code, op, msg) => raise(`An error occurred (${code}) when calling the ${op} operation: ${msg}`, 254);
const list = (w, type) => Object.entries(w.cloud).filter(([, x]) => x.type === type);
const get = (w, id, type) => (Object.hasOwn(w.cloud, id) && w.cloud[id].type === type ? w.cloud[id] : null);
const pascal = (s) => s.split('-').map((p) => (p[0] ?? '').toUpperCase() + p.slice(1)).join('');
const one = (o, k) => (Array.isArray(o[k]) ? o[k][0] : undefined);
const newId = (w, prefix) => `${prefix}-0${w.id('aws', 12)}`;
const wild = (pattern, s, flags = '') => new RegExp(`^${String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '.')}$`, flags).test(s);

// ---- IAM --------------------------------------------------------------------------------------

const allow = (Action, Resource = '*') => ({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action, Resource }] });
const MANAGED = {
  AdministratorAccess: allow('*'),
  ReadOnlyAccess: allow(['s3:Get*', 's3:List*', 'ec2:Describe*', 'iam:Get*', 'iam:List*', 'lambda:Get*', 'lambda:List*', 'rds:Describe*', 'autoscaling:Describe*', 'elasticloadbalancing:Describe*', 'cloudwatch:Get*', 'logs:Get*', 'logs:FilterLogEvents']),
  AmazonS3ReadOnlyAccess: allow(['s3:Get*', 's3:List*']),
  AmazonS3FullAccess: allow('s3:*'),
  'service-role/AWSLambdaBasicExecutionRole': allow(['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents']),
};
const everyone = (p) => p === '*' || arr(p?.AWS).includes('*');

// An explicit Deny wins, then an Allow is needed. Everything else is refused.
export function decide(docs, action, resource, who) {
  let ok = false;
  for (const s of docs.flatMap((d) => arr(d.Statement))) {
    if (who && !who(s.Principal)) continue;
    if (!arr(s.Action).some((a) => wild(a, action, 'i')) || !arr(s.Resource).some((r) => wild(r, resource))) continue;
    if (s.Effect === 'Deny') return 'deny';
    ok = true;
  }
  return ok ? 'allow' : 'none';
}
const docsOf = (p) => [...Object.values(p.inline ?? {}), ...(p.managed ?? []).map((m) => p.own?.[m] ?? MANAGED[m])];
// A Deny for everybody in the policy of a bucket counts for roles and users too.
const denied = (w, action, resource) => { const b = /^arn:aws:s3:::([^/]+)/.exec(resource)?.[1]; const p = b && get(w, b, 'aws_s3_bucket')?.policy; return !!p && decide([p], action, resource, everyone) === 'deny'; };
export const can = (w, principal, action, resource = '*') => { const p = w.cloud[principal]; return !!p && !denied(w, action, resource) && decide(docsOf(p), action, resource) === 'allow'; };

function check(w, ctx, action, resource, op) {
  if (!ctx.who) return;
  const verdict = decide(docsOf(w.cloud[`user/${ctx.who}`]), action, resource);
  if (verdict !== 'allow') err('AccessDenied', op, `User: arn:aws:iam::${ACCOUNT}:user/${ctx.who} is not authorized to perform: ${action} on resource: "${resource}" ${verdict === 'deny' ? 'with an explicit deny in an identity-based policy' : `because no identity-based policy allows the ${action} action`}`);
}

function document(w, value, op, kind) {
  const text = fileArg(w, value);
  const bad = (m, code = 'MalformedPolicyDocument') => err(kind === 'bucket' ? 'MalformedPolicy' : code, op, m);
  let d;
  try { d = JSON.parse(text); } catch { bad(kind === 'bucket' ? 'Policies must be valid JSON and the first byte must be \'{\'' : 'Syntax errors in policy.'); }
  const st = arr(d?.Statement);
  if (!st.length) bad('Syntax errors in policy: a Statement is required.');
  for (const s of st) {
    if (!s || typeof s !== 'object' || !['Allow', 'Deny'].includes(s.Effect)) bad('Syntax errors in policy: Effect must be Allow or Deny.');
    if (s.Condition || s.NotAction || s.NotResource || s.NotPrincipal) bad('Condition, NotAction, NotResource and NotPrincipal are not modelled in this simulator.');
    if (!arr(s.Action).length || arr(s.Action).some((a) => typeof a !== 'string' || (a !== '*' && !/^[\w-]+:[\w*?]+$/.test(a)))) bad('Actions/Conditions must be prefaced by a vendor, e.g., iam, sdb, ec2, etc.');
    if (kind === 'trust') { if (!s.Principal) bad('A trust policy needs a Principal.'); continue; }
    if (!arr(s.Resource).length) bad('Policy statement must contain resources.');
    for (const r of arr(s.Resource)) if (typeof r !== 'string' || (r !== '*' && !r.startsWith('arn:'))) bad(`Resource ${r} must be in ARN format or "*".`);
    if (kind === 'bucket' && !s.Principal) bad('Missing required field Principal');
    if (kind === 'identity' && s.Principal) bad('Policy document should not specify a principal.');
  }
  return d;
}

function fileArg(w, v) {
  const m = /^fileb?:\/\/(.+)$/.exec(v ?? '');
  if (!m) return v ?? '';
  try { return w.fs.read(w.path(m[1])); } catch { return usage(`Error parsing parameter: Unable to load paramfile ${v}: No such file or directory: '${m[1]}'`); }
}
const principal = (w, kind, name, op) => get(w, `${kind}/${name}`, `aws_iam_${kind}`) ?? err('NoSuchEntity', op, `The ${kind} with name ${name} cannot be found.`);
// A policy of this account, made with create-policy.
const ownPolicy = (w, arn) => { const n = new RegExp(`^arn:aws:iam::${ACCOUNT}:policy/(.+)$`).exec(arn ?? '')?.[1]; return n ? get(w, `policy/${n}`, 'aws_iam_policy') : null; };
const managedName = (w, arn, op) => { if (ownPolicy(w, arn)) return arn; const n = /^arn:aws:iam::aws:policy\/(.+)$/.exec(arn ?? '')?.[1]; if (!n || !Object.hasOwn(MANAGED, n)) err('NoSuchEntity', op, `Policy ${arn} does not exist or is not attachable. Modelled here: ${Object.keys(MANAGED).join(', ')}`); return n; };

const policyShape = (w, n) => shape.policyDoc(w, n, `arn:aws:iam::${ACCOUNT}:policy/${n}`, w.cloud[`policy/${n}`].at);

const IAM = {
  'create-user': { need: ['user-name'], run: (w, o, op) => { const n = one(o, 'user-name'); if (w.cloud[`user/${n}`]) err('EntityAlreadyExists', op, `User with name ${n} already exists.`); w.cloud[`user/${n}`] = { type: 'aws_iam_user', attrs: { name: n }, inline: {}, managed: [], at: w.tick }; return { User: shape.user(w.cloud[`user/${n}`]) }; } },
  'delete-user': { need: ['user-name'], run: (w, o, op) => { const n = one(o, 'user-name'); const u = principal(w, 'user', n, op); if (docsOf(u).length) err('DeleteConflict', op, 'Cannot delete entity, must detach all policies first.'); delete w.cloud[`user/${n}`]; } },
  'create-role': { need: ['role-name', 'assume-role-policy-document'], run: (w, o, op) => { const n = one(o, 'role-name'); if (w.cloud[`role/${n}`]) err('EntityAlreadyExists', op, `Role with name ${n} already exists.`); w.cloud[`role/${n}`] = { type: 'aws_iam_role', attrs: { name: n }, trust: document(w, one(o, 'assume-role-policy-document'), op, 'trust'), inline: {}, managed: [], at: w.tick }; return { Role: shape.role(w.cloud[`role/${n}`]) }; } },
  'get-user': { opt: ['user-name'], run: (w, o, op, ctx) => { const n = one(o, 'user-name') ?? ctx.who ?? 'drydock'; return { User: shape.user(n === 'drydock' && !w.cloud['user/drydock'] ? { attrs: { name: n }, at: 0 } : principal(w, 'user', n, op)) }; } },
  'get-role': { need: ['role-name'], run: (w, o, op) => ({ Role: { ...shape.role(principal(w, 'role', one(o, 'role-name'), op)), MaxSessionDuration: 3600, RoleLastUsed: {} } }) },
  'create-policy': { need: ['policy-name', 'policy-document'], opt: ['description'], run: (w, o, op) => {
    const n = one(o, 'policy-name');
    if (!/^[\w+=,.@-]{1,128}$/.test(n)) err('ValidationError', op, 'The specified value for policyName is invalid. It must contain only alphanumeric characters and/or the following: +=,.@_-');
    if (w.cloud[`policy/${n}`]) err('EntityAlreadyExists', op, `A policy called ${n} already exists. Duplicate names are not allowed.`);
    w.cloud[`policy/${n}`] = { type: 'aws_iam_policy', attrs: { name: n }, doc: document(w, one(o, 'policy-document'), op, 'identity'), at: w.tick };
    return { Policy: policyShape(w, n) };
  } },
  'get-policy': { need: ['policy-arn'], run: (w, o, op) => { const arn = one(o, 'policy-arn'); const own = ownPolicy(w, arn); return { Policy: own ? policyShape(w, own.attrs.name) : shape.policyDoc(w, managedName(w, arn, op), arn, 0) }; } },
  'get-policy-version': { need: ['policy-arn', 'version-id'], run: (w, o, op) => { const arn = one(o, 'policy-arn'); const own = ownPolicy(w, arn); const doc = own?.doc ?? MANAGED[managedName(w, arn, op)]; if (one(o, 'version-id') !== 'v1') err('NoSuchEntity', op, `Policy ${arn} version ${one(o, 'version-id')} does not exist or is not attachable.`); return { PolicyVersion: { Document: doc, VersionId: 'v1', IsDefaultVersion: true, CreateDate: shape.iso(own?.at ?? 0) } }; } },
  'delete-policy': { need: ['policy-arn'], run: (w, o, op) => { const arn = one(o, 'policy-arn'); const own = ownPolicy(w, arn) ?? err('NoSuchEntity', op, `Policy ${arn} was not found.`); if (policyShape(w, own.attrs.name).AttachmentCount) err('DeleteConflict', op, 'Cannot delete a policy attached to entities.'); delete w.cloud[`policy/${own.attrs.name}`]; } },
  'list-policies': { opt: ['scope', 'only-attached'], run: (w, o) => { const scope = one(o, 'scope') ?? 'All'; if (!['All', 'AWS', 'Local'].includes(scope)) usage(`argument --scope: Found invalid choice '${scope}'\n`); const all = [...(scope === 'AWS' ? [] : list(w, 'aws_iam_policy').map(([, x]) => policyShape(w, x.attrs.name))), ...(scope === 'Local' ? [] : Object.keys(MANAGED).map((n) => shape.policyDoc(w, n, `arn:aws:iam::aws:policy/${n}`, 0)))]; return { Policies: all.filter((x) => !o['only-attached'] || x.AttachmentCount) }; } },
  'list-users': { run: (w) => ({ Users: list(w, 'aws_iam_user').map(([, x]) => shape.user(x)) }) },
  'list-roles': { run: (w) => ({ Roles: list(w, 'aws_iam_role').map(([, x]) => ({ ...shape.role(x), MaxSessionDuration: 3600 })) }) },
};
for (const k of ['user', 'role']) {
  const need = [`${k}-name`];
  const who = (w, o, op) => principal(w, k, one(o, `${k}-name`), op);
  Object.assign(IAM, {
    [`put-${k}-policy`]: { need: [...need, 'policy-name', 'policy-document'], run: (w, o, op) => { const p = who(w, o, op); (p.inline ??= {})[one(o, 'policy-name')] = document(w, one(o, 'policy-document'), op, 'identity'); } },
    [`get-${k}-policy`]: { need: [...need, 'policy-name'], run: (w, o, op) => { const n = one(o, 'policy-name'); const p = who(w, o, op); return { [k === 'user' ? 'UserName' : 'RoleName']: p.attrs.name, PolicyName: n, PolicyDocument: (Object.hasOwn(p.inline ?? {}, n) && p.inline[n]) || err('NoSuchEntity', op, `The ${k} policy with name ${n} cannot be found.`) }; } },
    [`delete-${k}-policy`]: { need: [...need, 'policy-name'], run: (w, o, op) => { const n = one(o, 'policy-name'); const p = who(w, o, op); if (!Object.hasOwn(p.inline ?? {}, n)) err('NoSuchEntity', op, `The ${k} policy with name ${n} cannot be found.`); delete p.inline[n]; } },
    [`list-${k}-policies`]: { need, run: (w, o, op) => ({ PolicyNames: Object.keys(who(w, o, op).inline ?? {}) }) },
    [`attach-${k}-policy`]: { need: [...need, 'policy-arn'], run: (w, o, op) => { const p = who(w, o, op); const n = managedName(w, one(o, 'policy-arn'), op); p.managed = [...new Set([...(p.managed ?? []), n])]; const own = ownPolicy(w, n); if (own) (p.own ??= {})[n] = own.doc; } },
    [`detach-${k}-policy`]: { need: [...need, 'policy-arn'], run: (w, o, op) => { const p = who(w, o, op); const n = managedName(w, one(o, 'policy-arn'), op); if (!p.managed?.includes(n)) err('NoSuchEntity', op, `Policy ${one(o, 'policy-arn')} was not found.`); p.managed = p.managed.filter((x) => x !== n); } },
    [`list-attached-${k}-policies`]: { need, run: (w, o, op) => ({ AttachedPolicies: (who(w, o, op).managed ?? []).map((n) => ({ PolicyName: n.split('/').pop(), PolicyArn: n.startsWith('arn:') ? n : `arn:aws:iam::aws:policy/${n}` })) }) },
  });
}

// ---- S3 ---------------------------------------------------------------------------------------

const BLOCKS = ['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets'];
const bucketOf = (w, name, op) => get(w, name, 'aws_s3_bucket') ?? err('NoSuchBucket', op, `The specified bucket does not exist`);
const blocks = (b) => b.bpa ?? Object.fromEntries(BLOCKS.map((k) => [k, true]));
const versioned = (w, name) => w.cloud[name].versioning === 'Enabled' || arr(w.cloud[`${name}/versioning`]?.attrs.versioning_configuration)[0]?.status === 'Enabled';
const latest = (b, key) => { const v = Object.hasOwn(b.objects ?? {}, key) ? b.objects[key][0] : null; return v && !v.del ? v : null; };
export const s3Keys = (b) => Object.keys(b.objects ?? {}).filter((k) => latest(b, k)).sort();
export const s3Read = (w, bucket, key) => { const b = get(w, bucket, 'aws_s3_bucket'); return b ? latest(b, key)?.c ?? null : null; };
// Can anyone on the internet read this object?
export function isPublic(w, bucket, key = '') {
  const b = get(w, bucket, 'aws_s3_bucket');
  return !!b?.policy && !blocks(b).RestrictPublicBuckets && decide([b.policy], 's3:GetObject', `arn:aws:s3:::${bucket}/${key}`, everyone) === 'allow';
}
export function s3Put(w, bucket, key, c) {
  const b = w.cloud[bucket];
  const old = Object.hasOwn((b.objects ??= {}), key) ? b.objects[key] : [];
  b.objects[key] = [{ v: versioned(w, bucket) ? w.id('version', 16) : 'null', c, at: w.tick }, ...(versioned(w, bucket) ? old : old.filter((x) => x.v !== 'null'))];
}
function s3Delete(w, bucket, key) {
  const b = w.cloud[bucket];
  if (!Object.hasOwn(b.objects ?? {}, key)) return;
  if (versioned(w, bucket)) b.objects[key].unshift({ v: w.id('marker', 16), del: true, at: w.tick });
  else delete b.objects[key];
}
const uri = (s) => { const m = /^s3:\/\/([^/]*)\/?(.*)$/.exec(s ?? ''); return m ? { bucket: m[1], key: m[2] } : null; };
const s3Arn = (b, k) => `arn:aws:s3:::${b}${k == null ? '' : `/${k}`}`;
const stamp = (w, tick) => shape.iso(tick, '').replace('T', ' ');
const local = (w, p) => { const a = w.path(p); return a.startsWith(`${w.cwd}/`) ? `./${a.slice(w.cwd.length + 1)}` : a; };

function s3(w, cmd, o, ctx) {
  const [a, b] = o._;
  const A = uri(a);
  const B = uri(b);
  const read = (u) => { bucketOf(w, u.bucket, 'GetObject'); check(w, ctx, 's3:GetObject', s3Arn(u.bucket, u.key), 'GetObject'); return latest(w.cloud[u.bucket], u.key)?.c ?? err('404', 'HeadObject', `Key "${u.key}" does not exist`); };
  const put = (u, c) => { bucketOf(w, u.bucket, 'PutObject'); check(w, ctx, 's3:PutObject', s3Arn(u.bucket, u.key), 'PutObject'); s3Put(w, u.bucket, u.key, c); };
  const del = (u) => { bucketOf(w, u.bucket, 'DeleteObject'); check(w, ctx, 's3:DeleteObject', s3Arn(u.bucket, u.key), 'DeleteObject'); s3Delete(w, u.bucket, u.key); };
  const keys = (u) => { const x = bucketOf(w, u.bucket, 'ListObjectsV2'); check(w, ctx, 's3:ListBucket', s3Arn(u.bucket), 'ListObjectsV2'); return s3Keys(x).filter((k) => k.startsWith(u.key)); };
  const under = (p) => { const root = w.path(p); if (!w.fs.isDir(root)) raise(`The user-provided path ${p} does not exist.`, 255); return w.fs.walk(root).filter((f) => w.fs.get(f).t === 'f').map((f) => [f, f.slice(root === '/' ? 1 : root.length + 1)]); };
  const dirKey = (u) => (u.key && !u.key.endsWith('/') ? `${u.key}/` : u.key);
  const save = (p, c) => { w.fs.mkdirp(p.slice(0, p.lastIndexOf('/')) || '/', w.user); w.fs.write(p, c); };
  switch (cmd) {
    case 'ls': {
      if (!a) { check(w, ctx, 's3:ListAllMyBuckets', '*', 'ListBuckets'); return list(w, 'aws_s3_bucket').map(([id, x]) => `${stamp(w, x.at ?? 0)} ${id}`).join('\n'); }
      const u = A ?? { bucket: a.split('/')[0], key: a.split('/').slice(1).join('/') };
      const all = keys(u);
      const at = u.key.lastIndexOf('/') + 1;
      const rows = [];
      const pre = new Set();
      for (const k of all) {
        const rest = k.slice(at);
        if (!o.recursive && rest.includes('/')) { pre.add(rest.slice(0, rest.indexOf('/') + 1)); continue; }
        const x = latest(w.cloud[u.bucket], k);
        rows.push(`${stamp(w, x.at ?? 0)} ${String(x.c.length).padStart(10)} ${o.recursive ? k : rest}`);
      }
      if (!all.length && u.key) return { out: '', err: '', code: 1 };
      return [...[...pre].map((p) => `${' '.repeat(27)}PRE ${p}`), ...rows].join('\n');
    }
    case 'mb': {
      if (!A?.bucket) raise(a ? '<S3Uri>\nError: Invalid argument type' : awsUsage('the following arguments are required: path'), 252);
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(A.bucket)) raise(`make_bucket failed: s3://${A.bucket} Parameter validation failed: Invalid bucket name "${A.bucket}": use 3 to 63 lowercase letters, numbers, dots and hyphens`, 255);
      check(w, ctx, 's3:CreateBucket', s3Arn(A.bucket), 'CreateBucket');
      if (w.cloud[A.bucket]) raise(`make_bucket failed: s3://${A.bucket} An error occurred (BucketAlreadyOwnedByYou) when calling the CreateBucket operation: Your previous request to create the named bucket succeeded and you already own it.`, 1);
      w.cloud[A.bucket] = { type: 'aws_s3_bucket', attrs: { bucket: A.bucket }, objects: {}, at: w.tick };
      return `make_bucket: ${A.bucket}`;
    }
    case 'rb': {
      if (!A?.bucket) raise(a ? '<S3Uri>\nError: Invalid argument type' : awsUsage('the following arguments are required: path'), 252);
      const x = bucketOf(w, A.bucket, 'DeleteBucket');
      check(w, ctx, 's3:DeleteBucket', s3Arn(A.bucket), 'DeleteBucket');
      if (o.force) for (const k of s3Keys(x)) s3Delete(w, A.bucket, k);
      if (Object.keys(x.objects ?? {}).length) raise(`remove_bucket failed: s3://${A.bucket} An error occurred (BucketNotEmpty) when calling the DeleteBucket operation: The bucket you tried to delete is not empty${versioned(w, A.bucket) ? '. You must delete all versions in the bucket.' : ''}`, 1);
      delete w.cloud[A.bucket];
      return `remove_bucket: ${A.bucket}`;
    }
    case 'cp': case 'mv': {
      if (!a || !b || (!A && !B)) raise(b ? `usage: aws s3 ${cmd} <LocalPath> <S3Uri> or <S3Uri> <LocalPath> or <S3Uri> <S3Uri>\nError: Invalid argument type` : awsUsage('the following arguments are required: paths'), 252);
      if (o.recursive) {
        if (A && B) sim('copying a folder from one bucket to another is real, but this site does not simulate it.');
        if (B) return under(a).map(([f, rel]) => { put({ bucket: B.bucket, key: dirKey(B) + rel }, w.fs.read(f)); if (cmd === 'mv') w.fs.remove(f); return `upload: ${local(w, f)} to s3://${B.bucket}/${dirKey(B)}${rel}`; }).join('\n');
        return keys(A).map((k) => { const to = w.path(`${b}/${k.slice(dirKey(A).length)}`); save(to, read({ ...A, key: k })); if (cmd === 'mv') del({ ...A, key: k }); return `download: s3://${A.bucket}/${k} to ${local(w, to)}`; }).join('\n');
      }
      const text = A ? read(A) : !w.fs.exists(w.path(a)) ? raise(`\nThe user-provided path ${a} does not exist.`, 255) : w.fs.isDir(w.path(a)) ? raise(`upload failed: ${a} is a directory. Use --recursive.`, 1) : w.fs.read(w.path(a));
      const verb = A ? (B ? 'copy' : 'download') : 'upload';
      const from = A ? `s3://${A.bucket}/${A.key}` : local(w, a);
      const file = basename(A ? A.key : w.path(a));
      let to;
      if (B) { const key = !B.key || B.key.endsWith('/') ? B.key + file : B.key; put({ bucket: B.bucket, key }, text); to = `s3://${B.bucket}/${key}`; }
      else if (b === '-') return text;
      else { let p = w.path(b); if (w.fs.isDir(p)) p = w.path(`${b}/${file}`); w.fs.write(p, text); to = local(w, p); }
      if (cmd === 'mv') { if (A) del(A); else w.fs.remove(w.path(a)); }
      return `${cmd === 'mv' ? 'move' : verb}: ${from} to ${to}`;
    }
    case 'sync': {
      if (!a || !b || !A === !B) { if (A && B) sim('sync between two buckets is real, but this site does not simulate it.'); raise(b ? 'usage: aws s3 sync <LocalPath> <S3Uri> or <S3Uri> <LocalPath> or <S3Uri> <S3Uri>\nError: Invalid argument type' : awsUsage('the following arguments are required: paths'), 252); };
      if (A) return keys(A).flatMap((k) => { const to = w.path(`${b}/${k.slice(dirKey(A).length)}`); const c = read({ ...A, key: k }); if (w.fs.get(to)?.c === c) return []; save(to, c); return [`download: s3://${A.bucket}/${k} to ${local(w, to)}`]; }).join('\n');
      const have = keys({ bucket: B.bucket, key: dirKey(B) });
      const files = under(a);
      const out = files.flatMap(([f, rel]) => { const key = dirKey(B) + rel; const c = w.fs.read(f); if (latest(w.cloud[B.bucket], key)?.c === c) return []; put({ bucket: B.bucket, key }, c); return [`upload: ${local(w, f)} to s3://${B.bucket}/${key}`]; });
      if (o.delete) for (const k of have) if (!files.some(([, rel]) => dirKey(B) + rel === k)) { del({ ...B, key: k }); out.push(`delete: s3://${B.bucket}/${k}`); }
      return out.join('\n');
    }
    case 'rm': {
      if (!A?.bucket || (!A.key && !o.recursive)) raise(a ? 'usage: aws s3 rm <S3Uri>\nError: Invalid argument type' : awsUsage('the following arguments are required: paths'), 252);
      return (o.recursive ? keys(A) : [A.key]).map((k) => { del({ ...A, key: k }); return `delete: s3://${A.bucket}/${k}`; }).join('\n');
    }
    case 'presign': {
      if (!A?.key) raise(awsUsage(a ? 'argument path: must be an S3 address with a key' : 'the following arguments are required: path'), 252);
      bucketOf(w, A.bucket, 'GetObject');
      return `https://${A.bucket}.s3.${REGION}.amazonaws.com/${A.key}?X-Amz-Expires=${one(o, 'expires-in') ?? 3600}&X-Amz-Signature=${sign(A.bucket, A.key)}`;
    }
    default: return sim(`aws s3 ${cmd} is real, but this site does not simulate it.`);
  }
}
const sign = (b, k) => hash(`presigned ${b}/${k}`).slice(0, 32);

const S3API = {
  'create-bucket': { need: ['bucket'], opt: ['create-bucket-configuration', 'acl', 'object-ownership'], run: (w, o, op) => {
    const n = one(o, 'bucket');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(n)) err('InvalidBucketName', op, 'The specified bucket is not valid.');
    const where = /LocationConstraint"?\s*[=:]\s*"?([\w-]+)/.exec(one(o, 'create-bucket-configuration') ?? '')?.[1];
    if (!where) err('IllegalLocationConstraintException', op, 'The unspecified location constraint is incompatible for the region specific endpoint this request was sent to.');
    if (where !== REGION) err('IllegalLocationConstraintException', op, `The ${where} location constraint is incompatible for the region specific endpoint this request was sent to.`);
    if (w.cloud[n]) err('BucketAlreadyOwnedByYou', op, 'Your previous request to create the named bucket succeeded and you already own it.');
    w.cloud[n] = { type: 'aws_s3_bucket', attrs: { bucket: n }, objects: {}, at: w.tick };
    return { Location: `http://${n}.s3.amazonaws.com/`, BucketArn: s3Arn(n) };
  } },
  'delete-bucket': { need: ['bucket'], run: (w, o, op) => { const n = one(o, 'bucket'); const b = bucketOf(w, n, op); if (Object.keys(b.objects ?? {}).length) err('BucketNotEmpty', op, `The bucket you tried to delete is not empty${versioned(w, n) ? '. You must delete all versions in the bucket.' : ''}`); delete w.cloud[n]; } },
  'head-bucket': { need: ['bucket'], run: (w, o, op) => { const n = one(o, 'bucket'); if (!get(w, n, 'aws_s3_bucket')) err('404', op, 'Not Found'); return { BucketArn: s3Arn(n), BucketRegion: REGION, AccessPointAlias: false }; } },
  'list-buckets': { run: (w) => ({ Buckets: list(w, 'aws_s3_bucket').map(([id, x]) => ({ Name: id, CreationDate: shape.iso(x.at ?? 0), BucketArn: s3Arn(id) })), Owner: { ID: hash('owner').repeat(8).slice(0, 64) } }) },
  'put-bucket-versioning': { need: ['bucket', 'versioning-configuration'], run: (w, o, op) => { const s = /Status"?\s*[=:]\s*"?(Enabled|Suspended)/.exec(one(o, 'versioning-configuration'))?.[1]; const b = bucketOf(w, one(o, 'bucket'), op); if (!s) err('IllegalVersioningConfigurationException', op, 'The Versioning element must be specified, as in Status=Enabled'); b.versioning = s; } },
  'get-bucket-versioning': { need: ['bucket'], run: (w, o, op) => { bucketOf(w, one(o, 'bucket'), op); return versioned(w, one(o, 'bucket')) ? { Status: 'Enabled' } : ''; } },
  'list-object-versions': { need: ['bucket'], opt: ['prefix'], run: (w, o, op) => shape.versions(bucketOf(w, one(o, 'bucket'), op), one(o, 'prefix') ?? '') },
  'get-object': { need: ['bucket', 'key'], opt: ['version-id'], free: 1, run: (w, o, op, ctx) => {
    const [bucket, key] = [one(o, 'bucket'), one(o, 'key')];
    const b = bucketOf(w, bucket, op);
    check(w, ctx, 's3:GetObject', s3Arn(bucket, key), op);
    const v = o['version-id'] ? (b.objects?.[key] ?? []).find((x) => x.v === one(o, 'version-id')) ?? err('NoSuchVersion', op, 'The specified version does not exist.') : latest(b, key) ?? err('NoSuchKey', op, 'The specified key does not exist.');
    if (v.del) err('MethodNotAllowed', op, 'The specified method is not allowed against this resource.');
    w.fs.write(w.path(o._[0] ?? usage('the following arguments are required: outfile')), v.c);
    return { AcceptRanges: 'bytes', LastModified: shape.iso(v.at), ContentLength: v.c.length, ETag: shape.etag(v.c), ...(b.versioning ? { VersionId: v.v } : {}), ContentType: 'binary/octet-stream', Metadata: {} };
  } },
  'delete-object': { need: ['bucket', 'key'], opt: ['version-id'], run: (w, o, op, ctx) => {
    const [bucket, key, id] = [one(o, 'bucket'), one(o, 'key'), one(o, 'version-id')];
    const b = bucketOf(w, bucket, op);
    check(w, ctx, id ? 's3:DeleteObjectVersion' : 's3:DeleteObject', s3Arn(bucket, key), op);
    if (!id) { s3Delete(w, bucket, key); const top = b.objects?.[key]?.[0]; return versioned(w, bucket) && top ? { DeleteMarker: true, VersionId: top.v } : ''; }
    const vs = b.objects?.[key] ?? [];
    const hit = vs.find((x) => x.v === id) ?? err('NoSuchVersion', op, 'The specified version does not exist.');
    b.objects[key] = vs.filter((x) => x !== hit);
    if (!b.objects[key].length) delete b.objects[key];
    return { ...(hit.del ? { DeleteMarker: true } : {}), VersionId: id };
  } },
  'get-public-access-block': { need: ['bucket'], run: (w, o, op) => ({ PublicAccessBlockConfiguration: blocks(bucketOf(w, one(o, 'bucket'), op)) }) },
  'put-public-access-block': { need: ['bucket', 'public-access-block-configuration'], run: (w, o, op) => {
    const b = bucketOf(w, one(o, 'bucket'), op);
    const text = o['public-access-block-configuration'].join(',');
    b.bpa = Object.fromEntries(BLOCKS.map((k) => [k, new RegExp(`${k}"?\\s*[=:]\\s*true`, 'i').test(text)]));
  } },
  'put-bucket-policy': { need: ['bucket', 'policy'], run: (w, o, op) => {
    const b = bucketOf(w, one(o, 'bucket'), op);
    const d = document(w, one(o, 'policy'), op, 'bucket');
    for (const s of arr(d.Statement)) for (const r of arr(s.Resource)) if (!wild(`${s3Arn(one(o, 'bucket'))}*`, r)) err('MalformedPolicy', op, 'Policy has invalid resource');
    if (blocks(b).BlockPublicPolicy && arr(d.Statement).some((s) => s.Effect === 'Allow' && everyone(s.Principal))) err('AccessDenied', op, `User: arn:aws:iam::${ACCOUNT}:user/drydock is not authorized to perform: s3:PutBucketPolicy on resource: "${s3Arn(one(o, 'bucket'))}" because public policies are prevented by the BlockPublicPolicy setting in S3 Block Public Access.`);
    b.policy = d;
  } },
  'get-bucket-policy': { need: ['bucket'], run: (w, o, op) => ({ Policy: JSON.stringify(bucketOf(w, one(o, 'bucket'), op).policy ?? err('NoSuchBucketPolicy', op, 'The bucket policy does not exist')) }) },
  'delete-bucket-policy': { need: ['bucket'], run: (w, o, op) => { delete bucketOf(w, one(o, 'bucket'), op).policy; } },
};

// ---- EC2 and networking -----------------------------------------------------------------------

const ip = (s) => s.split('.').reduce((n, p) => n * 256 + Number(p), 0);
const isCidr = (s) => { const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)$/.exec(s ?? ''); return !!m && m.slice(1, 5).every((x) => Number(x) < 256) && Number(m[5]) <= 32; };
export const inCidr = (addr, cidr) => { if (!isCidr(cidr)) return false; const [net, bits] = cidr.split('/'); const size = 2 ** (32 - Number(bits)); return Math.floor(ip(addr) / size) === Math.floor(ip(net) / size); };
const ruleOpen = (r, port, src) => (r.protocol === '-1' || (r.protocol === 'tcp' && port >= r.from_port && port <= r.to_port)) && ((src.ip && arr(r.cidr_blocks).some((c) => inCidr(src.ip, c))) || arr(r.security_groups).some((g) => arr(src.groups).includes(g)));
export const sgAllows = (w, groups, port, src) => arr(groups).some((g) => arr(get(w, g, 'aws_security_group')?.attrs.ingress).some((r) => ruleOpen(r, port, src)));

export function routeTable(w, subnet) {
  const vpc = w.cloud[subnet]?.attrs.vpc_id;
  const all = list(w, 'aws_route_table').filter(([, t]) => t.attrs.vpc_id === vpc);
  return (all.find(([, t]) => arr(t.subnets).includes(subnet)) ?? all.find(([, t]) => t.main))?.[1] ?? null;
}
export const isPublicSubnet = (w, subnet) => !!routeTable(w, subnet)?.routes.some((r) => r.cidr === '0.0.0.0/0' && get(w, r.to, 'aws_internet_gateway')?.attrs.vpc_id === w.cloud[subnet].attrs.vpc_id);

function addVpc(w, cidr, tags = {}) {
  const id = newId(w, 'vpc');
  w.cloud[id] = { type: 'aws_vpc', attrs: { cidr_block: cidr, ...(Object.keys(tags).length ? { tags } : {}) } };
  w.cloud[newId(w, 'rtb')] = { type: 'aws_route_table', attrs: { vpc_id: id }, main: true, routes: [{ cidr, to: 'local' }], subnets: [] };
  return id;
}
// Every new account has a default VPC. It is created when something first needs it.
function defaultSubnet(w) {
  const vpc = list(w, 'aws_vpc').find(([, x]) => x.isDefault)?.[0];
  if (vpc) return list(w, 'aws_subnet').find(([, x]) => x.attrs.vpc_id === vpc)[0];
  const id = addVpc(w, '172.31.0.0/16', { Name: 'default' });
  w.cloud[id].isDefault = true;
  const igw = newId(w, 'igw');
  w.cloud[igw] = { type: 'aws_internet_gateway', attrs: { vpc_id: id } };
  list(w, 'aws_route_table').find(([, t]) => t.attrs.vpc_id === id)[1].routes.push({ cidr: '0.0.0.0/0', to: igw });
  const sub = newId(w, 'subnet');
  w.cloud[sub] = { type: 'aws_subnet', attrs: { vpc_id: id, cidr_block: '172.31.0.0/20', availability_zone: `${REGION}a`, map_public_ip_on_launch: true } };
  return sub;
}

// What a server does with its start script: nginx, with a page if the script writes one.
export function appFrom(data) {
  const html = /echo\s+["']?(.+?)["']?\s*>\s*\/usr\/share\/nginx\/html\/index\.html/.exec(data)?.[1];
  return /^#!/.test(data) && /nginx/.test(data) && /(systemctl\s+(enable --now|start)|service nginx start)/.test(data) ? { port: 80, body: `${html ?? '<h1>Welcome to nginx!</h1>'}\n` } : undefined;
}
export function launch(w, attrs, extra = {}) {
  const id = newId(w, 'i');
  const net = w.cloud[attrs.subnet_id].attrs;
  const n = (w.launched = (w.launched ?? 0) + 1);
  const pub = extra.pub ?? net.map_public_ip_on_launch;
  w.cloud[id] = { type: 'aws_instance', attrs, state: 'running', born: w.tick, priv: `${net.cidr_block.split('.').slice(0, 3).join('.')}.${10 + n}`, ...extra, pub: pub ? `203.0.113.${20 + n}` : null };
  return id;
}
const live = (x) => (x.state ?? 'running') !== 'terminated';
const instance = (w, id, op) => { const x = get(w, id, 'aws_instance'); return x && live(x) ? x : err('InvalidInstanceID.NotFound', op, `The instance ID '${id}' does not exist`); };
const need = (w, id, type, label, code, op) => get(w, id, type) ?? err(code, op, `The ${label}${label === 'security group' ? '' : ' ID'} '${id}' does not exist`);
const tagsOf = (o) => { const text = arr(o['tag-specifications']).join(',') || arr(o.tags).join(','); const t = {}; for (const m of text.matchAll(/Key=([^,}]+),Value=([^,}\]]*)/g)) t[m[1]] = m[2]; return t; };
const same = (a, b) => JSON.stringify([a.protocol, a.from_port, a.to_port, arr(a.cidr_blocks), arr(a.security_groups)]) === JSON.stringify([b.protocol, b.from_port, b.to_port, arr(b.cidr_blocks), arr(b.security_groups)]);

// The full form of a rule: --ip-permissions as JSON, or as IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0}]
function permissions(w, given) {
  const flag = '--ip-permissions';
  const text = given.length === 1 ? fileArg(w, given[0]).trim() : '';
  if (/^[[{]/.test(text)) { try { return arr(JSON.parse(text)); } catch { raise(`\nError parsing parameter '${flag}': Invalid JSON: Expecting value: line 1 column 1 (char 0)\nJSON received: ${text}`, 252); } }
  return given.map((s) => {
    let i = 0;
    const stop = (want) => raise(`\nError parsing parameter '${flag}': Expected: '${want}', received: '${s[i] ?? 'EOF'}' for input:\n ${s}\n${' '.repeat(i)}^`, 252);
    const eat = (c) => { if (s[i] !== c) stop(c); i++; };
    const value = () => {
      if (s[i] === '[') { const v = []; i++; while (s[i] !== ']') { v.push(value()); if (s[i] === ',') i++; else if (s[i] !== ']') stop(']'); } i++; return v; }
      if (s[i] === '{') { i++; const v = pairs('}'); eat('}'); return v; }
      const m = /^(?:"([^"]*)"|'([^']*)'|[^,\]}]*)/.exec(s.slice(i));
      i += m[0].length;
      return m[1] ?? m[2] ?? m[0];
    };
    const pairs = (end) => { const v = {}; while (i < s.length && s[i] !== end) { const m = /^\s*([\w-]+)/.exec(s.slice(i)); if (!m) stop('='); i += m[0].length; eat('='); v[m[1]] = value(); if (i < s.length && s[i] !== end) eat(','); } return v; };
    return pairs('');
  });
}
function rulesFrom(w, o, op) {
  if (!o['ip-permissions']?.length) { if (!one(o, 'protocol')) usage('the following arguments are required: --protocol'); return [ruleFrom(w, o, op)]; }
  return permissions(w, o['ip-permissions']).flatMap((p) => {
    for (const k of Object.keys(p)) if (!['IpProtocol', 'FromPort', 'ToPort', 'IpRanges', 'Ipv6Ranges', 'PrefixListIds', 'UserIdGroupPairs'].includes(k)) raise(`\nParameter validation failed:\nUnknown parameter in IpPermissions[0]: "${k}", must be one of: IpProtocol, FromPort, ToPort, UserIdGroupPairs, IpRanges, Ipv6Ranges, PrefixListIds`, 252);
    if (p.Ipv6Ranges?.length || p.PrefixListIds?.length) sim('Ipv6Ranges and PrefixListIds are real, but this site does not simulate them.');
    const from = [...arr(p.IpRanges).map((x) => ({ cidr: [x.CidrIp] })), ...arr(p.UserIdGroupPairs).map((x) => ({ 'source-group': [x.GroupId] }))];
    if (!p.IpProtocol) err('MissingParameter', op, 'The request must contain the parameter ipProtocol');
    if (!from.length) err('InvalidParameterValue', op, 'Invalid IP permissions: a rule needs IpRanges or UserIdGroupPairs.');
    if (String(p.IpProtocol) !== '-1' && (p.FromPort == null || p.ToPort == null)) err('InvalidParameterValue', op, `Invalid value 'Must specify both from and to ports with TCP/UDP.' for portRange.`);
    return from.map((x) => ruleFrom(w, { ...x, protocol: [String(p.IpProtocol)], port: [`${p.FromPort ?? 0}-${p.ToPort ?? 0}`] }, op));
  });
}
// A name finds only groups of the default VPC. All other groups need their ID.
function groupByName(w, name, op) {
  const vpc = list(w, 'aws_vpc').find(([, x]) => x.isDefault)?.[0];
  return list(w, 'aws_security_group').find(([, x]) => x.attrs.name === name && x.attrs.vpc_id === vpc)?.[0] ?? err('InvalidGroup.NotFound', op, `The security group '${name}' does not exist${vpc ? ` in default VPC '${vpc}'` : ''}`);
}
function groupOf(w, o, op) {
  const id = one(o, 'group-id') ?? (o['group-name'] ? groupByName(w, one(o, 'group-name'), op) : err('MissingParameter', op, 'The request must contain the parameter groupName or groupId'));
  return [id, need(w, id, 'aws_security_group', 'security group', 'InvalidGroup.NotFound', op)];
}
function ruleFrom(w, o, op) {
  const p = one(o, 'protocol');
  if (!['tcp', 'udp', 'icmp', '-1', 'all'].includes(p)) err('InvalidParameterValue', op, `Invalid value '${p}' for IP protocol. Unknown protocol.`);
  const all = p === '-1' || p === 'all';
  const m = /^(\d+)(?:-(\d+))?$/.exec(one(o, 'port') ?? '');
  if (!all && !m) usage('the following arguments are required: --port');
  const cidr = one(o, 'cidr');
  const src = one(o, 'source-group');
  if (!cidr === !src) err('InvalidParameterValue', op, 'Give exactly one source: --cidr or --source-group.');
  if (cidr && !isCidr(cidr)) err('InvalidParameterValue', op, `CIDR block ${cidr} is malformed`);
  if (src) need(w, src, 'aws_security_group', 'security group', 'InvalidGroup.NotFound', op);
  return { from_port: all ? 0 : Number(m[1]), to_port: all ? 0 : Number(m[2] ?? m[1]), protocol: all ? '-1' : p, ...(cidr ? { cidr_blocks: [cidr] } : { security_groups: [src] }) };
}
const power = (from, to, key) => ({ need: ['instance-ids'], run: (w, o, op) => ({ [key]: o['instance-ids'].map((id) => { const x = instance(w, id, op); const was = x.state ?? 'running'; if (to === 'running' && was === 'stopped' && x.pub) x.pub = `203.0.113.${20 + (w.launched = (w.launched ?? 0) + 1)}`; if (to !== was) { x.state = to; x.ended = w.tick; } return { InstanceId: id, CurrentState: shape.state(to === was ? was : from), PreviousState: shape.state(was) }; }) }) });

// --filters Name=NAME,Values=A,B or the same as JSON. A wrong form gets the errors of the real tool.
const badFilter = (m) => raise(`\nError parsing parameter '--filters': ${m}`, 252);
function shorthand(s) {
  const out = {};
  const stop = (at, want) => badFilter(`Expected: '${want}', received: '${s[at] ?? 'EOF'}' for input:\n ${s}\n${' '.repeat(at)}^`);
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j < s.length && s[j] !== '=' && s[j] !== ',') j++;
    if (s[j] !== '=') stop(j, '=');
    const key = s.slice(i, j).trim();
    i = j + 1;
    if (s[i] === '[') { const end = s.indexOf(']', i); if (end < 0) stop(s.length, ','); out[key] = s.slice(i + 1, end).split(',').map((x) => x.trim()); i = end + 2; continue; }
    const values = [];
    for (;;) { let e = s.indexOf(',', i); if (e < 0) e = s.length; values.push(s.slice(i, e)); i = e + 1; const eq = s.indexOf('=', i); const comma = s.indexOf(',', i); if (i >= s.length || (eq >= 0 && (comma < 0 || eq < comma))) break; }
    out[key] = values;
  }
  return out;
}
function filtersOf(w, o) {
  const given = o.filters ?? [];
  let list;
  const text = given.length === 1 ? fileArg(w, given[0]).trim() : '';
  if (/^[[{]/.test(text)) { try { list = arr(JSON.parse(text)); } catch { badFilter(`Invalid JSON: Expecting value: line 1 column 1 (char 0)\nJSON received: ${text}`); } } else list = given.map(shorthand);
  const wrong = (m) => raise(`\nParameter validation failed:\n${m}`, 252);
  return list.map((f, i) => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) wrong(`Invalid type for parameter Filters[${i}], value: ${JSON.stringify(f)}, valid types: <class 'dict'>`);
    for (const k of Object.keys(f)) if (!['Name', 'Values'].includes(k)) wrong(`Unknown parameter in Filters[${i}]: "${k}", must be one of: Name, Values`);
    return { name: String(arr(f.Name)[0] ?? 'null'), values: arr(f.Values).map(String) };
  });
}
// Where each filter looks in the answer. Other real names say that they are not simulated.
const LOOK = Object.fromEntries(Object.entries({
  'describe-instances': { architecture: 'Architecture', 'availability-zone': 'Placement.AvailabilityZone', 'image-id': 'ImageId', 'instance-id': 'InstanceId', 'instance-state-code': 'State.Code', 'instance-state-name': 'State.Name', 'instance-type': 'InstanceType', 'instance.group-id': 'SecurityGroups[].GroupId', 'instance.group-name': 'SecurityGroups[].GroupName', 'network-interface.group-id': 'SecurityGroups[].GroupId', 'ip-address': 'PublicIpAddress', 'private-ip-address': 'PrivateIpAddress', 'subnet-id': 'SubnetId', 'vpc-id': 'VpcId' },
  'describe-security-groups': { description: 'Description', 'group-id': 'GroupId', 'group-name': 'GroupName', 'ip-permission.cidr': 'IpPermissions[].IpRanges[].CidrIp', 'ip-permission.from-port': 'IpPermissions[].FromPort', 'ip-permission.to-port': 'IpPermissions[].ToPort', 'ip-permission.protocol': 'IpPermissions[].IpProtocol', 'ip-permission.group-id': 'IpPermissions[].UserIdGroupPairs[].GroupId', 'vpc-id': 'VpcId', 'owner-id': 'OwnerId' },
  'describe-vpcs': { cidr: 'CidrBlock', 'cidr-block-association.cidr-block': 'CidrBlock', 'is-default': 'IsDefault', state: 'State', 'vpc-id': 'VpcId', 'owner-id': 'OwnerId' },
  'describe-subnets': { 'availability-zone': 'AvailabilityZone', 'availability-zone-id': 'AvailabilityZoneId', 'cidr-block': 'CidrBlock', 'default-for-az': 'DefaultForAz', 'map-public-ip-on-launch': 'MapPublicIpOnLaunch', state: 'State', 'subnet-id': 'SubnetId', 'vpc-id': 'VpcId', 'owner-id': 'OwnerId' },
  'describe-internet-gateways': { 'attachment.state': 'Attachments[].State', 'attachment.vpc-id': 'Attachments[].VpcId', 'internet-gateway-id': 'InternetGatewayId', 'owner-id': 'OwnerId' },
  'describe-route-tables': { 'association.main': 'Associations[].Main', 'association.route-table-id': 'Associations[].RouteTableId', 'association.subnet-id': 'Associations[].SubnetId', 'route-table-id': 'RouteTableId', 'route.destination-cidr-block': 'Routes[].DestinationCidrBlock', 'route.gateway-id': 'Routes[].GatewayId', 'route.state': 'Routes[].State', 'vpc-id': 'VpcId', 'owner-id': 'OwnerId' },
  'describe-images': { architecture: 'Architecture', description: 'Description', 'image-id': 'ImageId', 'image-type': 'ImageType', 'is-public': 'Public', name: 'Name', 'owner-alias': 'ImageOwnerAlias', 'owner-id': 'OwnerId', 'root-device-type': 'RootDeviceType', state: 'State', 'virtualization-type': 'VirtualizationType' },
}).map(([cmd, names]) => [cmd, Object.fromEntries(Object.entries(names).map(([k, v]) => [k, compile(v)]))]));
const tidy = (x) => JSON.parse(JSON.stringify(x)); // drops what is not set
function filtered(w, o, cmd, op, rows) {
  const tests = filtersOf(w, o).map(({ name, values }) => {
    const tag = /^tag:(.+)$/s.exec(name)?.[1];
    const look = tag ? (x) => (x.Tags ?? []).filter((y) => y.Key === tag).map((y) => y.Value) : name === 'tag-key' ? (x) => (x.Tags ?? []).map((y) => y.Key) : Object.hasOwn(LOOK[cmd], name) ? LOOK[cmd][name] : AWS.filters[cmd].split(' ').includes(name) ? sim(`the filter ${name} is real, but this site does not simulate it.`) : err('InvalidParameterValue', op, `The filter '${name}' is invalid`);
    return (x) => arr(look(x)).some((y) => values.some((v) => wild(v, String(y))));
  });
  return rows.map(tidy).filter((x) => tests.every((t) => t(x)));
}
// One of the describe commands: which entries, by which IDs, and in what shape.
const describe = (cmd, key, type, flag, label, code, make) => ({ opt: [flag, 'filters'], run: (w, o, op) => {
  for (const id of o[flag] ?? []) need(w, id, type, label, code, op);
  return { [key]: filtered(w, o, cmd, op, list(w, type).filter(([id]) => !o[flag]?.length || o[flag].includes(id)).map(([id, x]) => make(w, id, x))) };
} });
const made = (w, id, make) => make(w, id, w.cloud[id]);

const RULE_ARGS = ['group-id', 'group-name', 'protocol', 'port', 'cidr', 'source-group', 'ip-permissions'];
const EC2 = {
  'describe-instances': { opt: ['instance-ids', 'filters'], run: (w, o, op) => {
    const ids = o['instance-ids'] ?? [];
    for (const id of ids) if (!get(w, id, 'aws_instance')) err('InvalidInstanceID.NotFound', op, `The instance ID '${id}' does not exist`);
    const rows = filtered(w, o, 'describe-instances', op, list(w, 'aws_instance').filter(([id]) => !ids.length || ids.includes(id)).map(([id, x]) => shape.instance(w, id, x)));
    const all = new Map();
    for (const x of rows) { const r = shape.reservationId(x.InstanceId, w.cloud[x.InstanceId]); all.set(r, [...(all.get(r) ?? []), x]); }
    return { Reservations: [...all].map(([r, x]) => shape.reservation(r, x)) };
  } },
  'describe-images': { opt: ['owners', 'image-ids', 'filters'], run: (w, o, op) => {
    for (const id of o['image-ids'] ?? []) if (!shape.IMAGES.some((x) => x.ImageId === id)) err('InvalidAMIID.NotFound', op, `The image id '[${id}]' does not exist`);
    return { Images: filtered(w, o, 'describe-images', op, shape.IMAGES.filter((x) => (!o['image-ids']?.length || o['image-ids'].includes(x.ImageId)) && (!o.owners?.length || o.owners.some((y) => [x.OwnerId, x.ImageOwnerAlias].includes(y))))) };
  } },
  'describe-security-groups': describe('describe-security-groups', 'SecurityGroups', 'aws_security_group', 'group-ids', 'security group', 'InvalidGroup.NotFound', shape.securityGroup),
  'describe-vpcs': describe('describe-vpcs', 'Vpcs', 'aws_vpc', 'vpc-ids', 'vpc', 'InvalidVpcID.NotFound', (w, id, x) => shape.vpc(w, id, x)),
  'describe-subnets': describe('describe-subnets', 'Subnets', 'aws_subnet', 'subnet-ids', 'subnet', 'InvalidSubnetID.NotFound', shape.subnet),
  'describe-internet-gateways': describe('describe-internet-gateways', 'InternetGateways', 'aws_internet_gateway', 'internet-gateway-ids', 'internetGateway', 'InvalidInternetGatewayID.NotFound', shape.gateway),
  'describe-route-tables': describe('describe-route-tables', 'RouteTables', 'aws_route_table', 'route-table-ids', 'routeTable', 'InvalidRouteTableID.NotFound', shape.routeTable),
  'create-vpc': { need: ['cidr-block'], opt: ['tag-specifications'], run: (w, o, op) => { const c = one(o, 'cidr-block'); if (!isCidr(c)) err('InvalidParameterValue', op, `Value (${c}) for parameter cidrBlock is invalid. This is not a valid CIDR block.`); const id = addVpc(w, c, tagsOf(o)); return { Vpc: shape.vpc(w, id, w.cloud[id], 'pending') }; } },
  'create-subnet': { need: ['vpc-id', 'cidr-block'], opt: ['availability-zone', 'tag-specifications'], run: (w, o, op) => {
    const v = need(w, one(o, 'vpc-id'), 'aws_vpc', 'vpc', 'InvalidVpcID.NotFound', op);
    const c = one(o, 'cidr-block');
    if (!isCidr(c) || !inCidr(c.split('/')[0], v.attrs.cidr_block)) err('InvalidSubnet.Range', op, `The CIDR '${c}' is invalid.`);
    if (list(w, 'aws_subnet').some(([, x]) => x.attrs.vpc_id === one(o, 'vpc-id') && (inCidr(c.split('/')[0], x.attrs.cidr_block) || inCidr(x.attrs.cidr_block.split('/')[0], c)))) err('InvalidSubnet.Conflict', op, `The CIDR '${c}' conflicts with another subnet`);
    const id = newId(w, 'subnet');
    const tags = tagsOf(o);
    w.cloud[id] = { type: 'aws_subnet', attrs: { vpc_id: one(o, 'vpc-id'), cidr_block: c, availability_zone: one(o, 'availability-zone') ?? `${REGION}a`, ...(Object.keys(tags).length ? { tags } : {}) } };
    return { Subnet: made(w, id, shape.subnet) };
  } },
  'modify-subnet-attribute': { need: ['subnet-id'], opt: ['map-public-ip-on-launch', 'no-map-public-ip-on-launch'], run: (w, o, op) => { need(w, one(o, 'subnet-id'), 'aws_subnet', 'subnet', 'InvalidSubnetID.NotFound', op).attrs.map_public_ip_on_launch = !o['no-map-public-ip-on-launch']; } },
  'create-internet-gateway': { opt: ['tag-specifications'], run: (w, o) => { const id = newId(w, 'igw'); const tags = tagsOf(o); w.cloud[id] = { type: 'aws_internet_gateway', attrs: Object.keys(tags).length ? { tags } : {} }; return { InternetGateway: made(w, id, shape.gateway) }; } },
  'attach-internet-gateway': { need: ['internet-gateway-id', 'vpc-id'], run: (w, o, op) => {
    const g = need(w, one(o, 'internet-gateway-id'), 'aws_internet_gateway', 'internetGateway', 'InvalidInternetGatewayID.NotFound', op);
    need(w, one(o, 'vpc-id'), 'aws_vpc', 'vpc', 'InvalidVpcID.NotFound', op);
    if (g.attrs.vpc_id) err('Resource.AlreadyAssociated', op, `resource ${one(o, 'internet-gateway-id')} is already attached to network ${g.attrs.vpc_id}`);
    if (list(w, 'aws_internet_gateway').some(([, x]) => x.attrs.vpc_id === one(o, 'vpc-id'))) err('InvalidParameterValue', op, `Network ${one(o, 'vpc-id')} already has an internet gateway attached`);
    g.attrs.vpc_id = one(o, 'vpc-id');
  } },
  'create-route-table': { need: ['vpc-id'], opt: ['tag-specifications'], run: (w, o, op) => { const v = need(w, one(o, 'vpc-id'), 'aws_vpc', 'vpc', 'InvalidVpcID.NotFound', op); const id = newId(w, 'rtb'); const tags = tagsOf(o); w.cloud[id] = { type: 'aws_route_table', attrs: { vpc_id: one(o, 'vpc-id'), ...(Object.keys(tags).length ? { tags } : {}) }, routes: [{ cidr: v.attrs.cidr_block, to: 'local' }], subnets: [] }; return { RouteTable: made(w, id, shape.routeTable) }; } },
  'create-route': { need: ['route-table-id', 'destination-cidr-block', 'gateway-id'], run: (w, o, op) => {
    const t = need(w, one(o, 'route-table-id'), 'aws_route_table', 'routeTable', 'InvalidRouteTableID.NotFound', op);
    const g = need(w, one(o, 'gateway-id'), 'aws_internet_gateway', 'internetGateway', 'InvalidGatewayID.NotFound', op);
    const c = one(o, 'destination-cidr-block');
    if (!isCidr(c)) err('InvalidParameterValue', op, `Value (${c}) for parameter destinationCidrBlock is invalid.`);
    if (g.attrs.vpc_id !== t.attrs.vpc_id) err('InvalidParameterValue', op, `route table ${one(o, 'route-table-id')} and network gateway ${one(o, 'gateway-id')} belong to different networks`);
    if (t.routes.some((r) => r.cidr === c)) err('RouteAlreadyExists', op, `The route identified by ${c} already exists.`);
    t.routes.push({ cidr: c, to: one(o, 'gateway-id') });
    return { Return: true };
  } },
  'delete-route': { need: ['route-table-id', 'destination-cidr-block'], run: (w, o, op) => { const t = need(w, one(o, 'route-table-id'), 'aws_route_table', 'routeTable', 'InvalidRouteTableID.NotFound', op); const c = one(o, 'destination-cidr-block'); if (!t.routes.some((r) => r.cidr === c && r.to !== 'local')) err('InvalidRoute.NotFound', op, `no route with destination-cidr-block ${c} in route table ${one(o, 'route-table-id')}`); t.routes = t.routes.filter((r) => r.cidr !== c || r.to === 'local'); } },
  'associate-route-table': { need: ['route-table-id', 'subnet-id'], run: (w, o, op) => { const t = need(w, one(o, 'route-table-id'), 'aws_route_table', 'routeTable', 'InvalidRouteTableID.NotFound', op); const s = one(o, 'subnet-id'); need(w, s, 'aws_subnet', 'subnet', 'InvalidSubnetID.NotFound', op); for (const [, x] of list(w, 'aws_route_table')) x.subnets = arr(x.subnets).filter((y) => y !== s); (t.subnets ??= []).push(s); return { AssociationId: shape.assocId(one(o, 'route-table-id'), s), AssociationState: { State: 'associated' } }; } },
  'create-security-group': { need: ['group-name', 'description'], opt: ['vpc-id', 'tag-specifications'], run: (w, o, op) => {
    const vpc = one(o, 'vpc-id') ?? w.cloud[defaultSubnet(w)].attrs.vpc_id;
    need(w, vpc, 'aws_vpc', 'vpc', 'InvalidVpcID.NotFound', op);
    const n = one(o, 'group-name');
    if (list(w, 'aws_security_group').some(([, x]) => x.attrs.name === n && x.attrs.vpc_id === vpc)) err('InvalidGroup.Duplicate', op, `The security group '${n}' already exists for VPC '${vpc}'`);
    const id = newId(w, 'sg');
    const tags = tagsOf(o);
    w.cloud[id] = { type: 'aws_security_group', attrs: { name: n, description: one(o, 'description'), vpc_id: vpc, ingress: [], ...(Object.keys(tags).length ? { tags } : {}) } };
    const { Tags, SecurityGroupArn } = made(w, id, shape.securityGroup);
    return { GroupId: id, Tags, SecurityGroupArn };
  } },
  'delete-security-group': { need: ['group-id'], run: (w, o, op) => { const id = one(o, 'group-id'); need(w, id, 'aws_security_group', 'security group', 'InvalidGroup.NotFound', op); if (Object.values(w.cloud).some((x) => live(x) && arr(x.attrs.vpc_security_group_ids).includes(id))) err('DependencyViolation', op, `resource ${id} has a dependent object`); delete w.cloud[id]; return { Return: true, GroupId: id }; } },
  'authorize-security-group-ingress': { opt: RULE_ARGS, run: (w, o, op) => { const [id, g] = groupOf(w, o, op); const rs = rulesFrom(w, o, op); for (const r of rs) if (arr(g.attrs.ingress).some((x) => same(x, r))) err('InvalidPermission.Duplicate', op, `the specified rule "peer: ${arr(r.cidr_blocks)[0] ?? r.security_groups[0]}, ${r.protocol === '-1' ? 'ALL' : `${r.protocol.toUpperCase()}, from port: ${r.from_port}, to port: ${r.to_port}`}, ALLOW" already exists`); g.attrs.ingress = [...arr(g.attrs.ingress), ...rs]; return { Return: true, SecurityGroupRules: rs.map((r) => shape.sgRule(id, r)) }; } },
  'revoke-security-group-ingress': { opt: RULE_ARGS, run: (w, o, op) => { const [id, g] = groupOf(w, o, op); const rs = rulesFrom(w, o, op); for (const r of rs) if (!arr(g.attrs.ingress).some((x) => same(x, r))) err('InvalidPermission.NotFound', op, 'The specified rule does not exist in this security group.'); g.attrs.ingress = g.attrs.ingress.filter((x) => !rs.some((r) => same(x, r))); return { Return: true, RevokedSecurityGroupRules: rs.map((r) => shape.sgRule(id, r, true)) }; } },
  'run-instances': { need: ['image-id', 'instance-type'], opt: ['subnet-id', 'security-group-ids', 'security-groups', 'user-data', 'tag-specifications', 'count', 'key-name', 'associate-public-ip-address', 'no-associate-public-ip-address', 'iam-instance-profile'], run: (w, o, op) => {
    if (!/^ami-[0-9a-f]{8,17}$/.test(one(o, 'image-id') ?? '')) err('InvalidAMIID.Malformed', op, `Invalid id: "${one(o, 'image-id')}"`);
    const type = one(o, 'instance-type');
    if (!/^[a-z]+\d[a-z]*\.(nano|micro|small|medium|large|\d*xlarge)$/.test(type)) err('InvalidParameterValue', op, `Invalid value '${type}' for InstanceType.`);
    const count = Number(one(o, 'count') ?? 1);
    if (!Number.isInteger(count) || count < 1 || count > 10) err('InvalidParameterValue', op, 'This simulator starts 1 to 10 instances at a time.');
    if (o['security-groups'] && o['subnet-id']) err('InvalidParameterCombination', op, 'The parameter groupName cannot be used with the parameter subnet');
    const subnet = one(o, 'subnet-id') ?? defaultSubnet(w);
    if (o['security-groups']) o['security-group-ids'] = [...arr(o['security-group-ids']), ...o['security-groups'].map((n) => groupByName(w, n, op))];
    const net = need(w, subnet, 'aws_subnet', 'subnet', 'InvalidSubnetID.NotFound', op);
    for (const g of arr(o['security-group-ids'])) if (need(w, g, 'aws_security_group', 'security group', 'InvalidGroup.NotFound', op).attrs.vpc_id !== net.attrs.vpc_id) err('InvalidParameter', op, `Security group ${g} and subnet ${subnet} belong to different networks.`);
    const tags = tagsOf(o);
    const data = o['user-data'] ? fileArg(w, one(o, 'user-data')) : '';
    const app = appFrom(data);
    const pub = o['associate-public-ip-address'] ? true : o['no-associate-public-ip-address'] ? false : undefined;
    const res = newId(w, 'r');
    const ids = Array.from({ length: count }, (_, index) => launch(w, { ami: one(o, 'image-id'), instance_type: type, subnet_id: subnet, vpc_security_group_ids: arr(o['security-group-ids']), ...(Object.keys(tags).length ? { tags } : {}) }, { ...(app ? { app } : {}), ...(pub === undefined ? {} : { pub }), res, index }));
    return shape.reservation(res, ids.map((id) => shape.instance(w, id, w.cloud[id], 'pending')));
  } },
  'start-instances': power('pending', 'running', 'StartingInstances'),
  'stop-instances': power('stopping', 'stopped', 'StoppingInstances'),
  'terminate-instances': power('shutting-down', 'terminated', 'TerminatingInstances'),
  'create-tags': { need: ['resources', 'tags'], run: (w, o, op) => { const t = tagsOf(o); if (!Object.keys(t).length) usage('Tags look like this: --tags Key=Name,Value=web'); for (const id of o.resources) { const x = Object.hasOwn(w.cloud, id) ? w.cloud[id] : err('InvalidID', op, `The ID '${id}' is not valid`); x.attrs.tags = { ...x.attrs.tags, ...t }; } } },
};

// ---- load balancer and auto scaling -----------------------------------------------------------

const members = (w, name) => list(w, 'aws_instance').filter(([, x]) => x.asg === name && live(x));
const byArn = (w, arn, op) => list(w, 'aws_lb_target_group').find(([, x]) => lbArn('targetgroup', x.attrs.name) === arn) ?? err('TargetGroupNotFound', op, `One or more target groups not found`);
export function targets(w, tg) {
  const path = w.cloud[tg].attrs.health_check_path ?? '/';
  return list(w, 'aws_autoscaling_group').filter(([, g]) => g.attrs.target_group === tg).flatMap(([, g]) => members(w, g.attrs.name)).map(([id, x]) => {
    const up = (x.state ?? 'running') === 'running' && x.app;
    const ok = up && arr(x.app.paths ?? ['/']).includes(path);
    return { id, zone: w.cloud[x.attrs.subnet_id]?.attrs.availability_zone ?? '-', state: x.born === w.tick ? 'initial' : ok ? 'healthy' : 'unhealthy', why: ok ? '' : up ? `Health checks failed with these codes: [404]` : 'Request timed out', body: x.app?.body };
  });
}
const asgOf = (w, n, op) => list(w, 'aws_autoscaling_group').find(([, x]) => x.attrs.name === n)?.[1] ?? err('ValidationError', op, `AutoScalingGroup name not found - AutoScalingGroup '${n}' not found`);
const named = (w, type, names, code, what) => (op) => { const all = list(w, type); for (const n of names ?? []) if (!all.some(([, x]) => x.attrs.name === n)) err(code, op, what(n)); return all.filter(([, x]) => !names?.length || names.includes(x.attrs.name)); };
const ELB = {
  'describe-load-balancers': { opt: ['names'], run: (w, o, op) => ({ LoadBalancers: named(w, 'aws_lb', o.names, 'LoadBalancerNotFound', (n) => `Load balancers '[${n}]' not found`)(op).map(([, x]) => shape.loadBalancer(w, x)) }) },
  'describe-target-groups': { opt: ['names'], run: (w, o, op) => ({ TargetGroups: named(w, 'aws_lb_target_group', o.names, 'TargetGroupNotFound', () => 'One or more target groups not found')(op).map(([id, x]) => shape.targetGroup(w, id, x)) }) },
  'describe-target-health': { need: ['target-group-arn'], run: (w, o, op) => { const [id, x] = byArn(w, one(o, 'target-group-arn'), op); return { TargetHealthDescriptions: targets(w, id).map((t) => shape.targetHealth(t, x.attrs.port)) }; } },
  'modify-target-group': { need: ['target-group-arn', 'health-check-path'], run: (w, o, op) => { const [id, x] = byArn(w, one(o, 'target-group-arn'), op); x.attrs.health_check_path = one(o, 'health-check-path'); return { TargetGroups: [shape.targetGroup(w, id, x)] }; } },
};
const whole = (o, k, op) => { const n = Number(one(o, k)); if (!Number.isInteger(n) || n < 0 || n > 20) err('ValidationError', op, `--${k} must be a whole number from 0 to 20 in this simulator`); return n; };
const ASG = {
  'describe-auto-scaling-groups': { opt: ['auto-scaling-group-names'], run: (w, o) => ({ AutoScalingGroups: list(w, 'aws_autoscaling_group').filter(([, x]) => !o['auto-scaling-group-names']?.length || o['auto-scaling-group-names'].includes(x.attrs.name)).map(([, x]) => shape.scalingGroup(w, x, members(w, x.attrs.name))) }) },
  'describe-scaling-activities': { opt: ['auto-scaling-group-name'], run: (w, o) => ({ Activities: list(w, 'aws_autoscaling_group').filter(([, x]) => !o['auto-scaling-group-name'] || x.attrs.name === one(o, 'auto-scaling-group-name')).flatMap(([, x]) => (x.log ?? []).map((l, i) => shape.activity(w, x.attrs.name, l, i)).reverse()) }) },
  'describe-policies': { opt: ['auto-scaling-group-name', 'policy-names'], run: (w, o) => ({ ScalingPolicies: list(w, 'aws_autoscaling_group').filter(([, x]) => x.policy && (!o['auto-scaling-group-name'] || x.attrs.name === one(o, 'auto-scaling-group-name')) && (!o['policy-names']?.length || o['policy-names'].includes(x.policyName))).map(([, x]) => shape.policy(x)) }) },
  'set-desired-capacity': { need: ['auto-scaling-group-name', 'desired-capacity'], run: (w, o, op) => { const group = asgOf(w, one(o, 'auto-scaling-group-name'), op); const g = group.attrs; const n = whole(o, 'desired-capacity', op); if (n < g.min || n > g.max) err('ValidationError', op, `New SetDesiredCapacity value ${n} is ${n > g.max ? `above max value ${g.max}` : `below min value ${g.min}`} for the AutoScalingGroup.`); if (n !== g.desired) group.because = `a user request explicitly set group desired capacity changing the desired capacity from ${g.desired} to ${n}.`; g.desired = n; } },
  'terminate-instance-in-auto-scaling-group': { need: ['instance-id'], opt: ['should-decrement-desired-capacity', 'no-should-decrement-desired-capacity'], run: (w, o, op) => {
    const less = !!o['should-decrement-desired-capacity'];
    if (less === !!o['no-should-decrement-desired-capacity']) usage(less ? 'argument --no-should-decrement-desired-capacity: not allowed with argument --should-decrement-desired-capacity' : 'one of the arguments --should-decrement-desired-capacity --no-should-decrement-desired-capacity is required');
    const id = one(o, 'instance-id');
    const x = get(w, id, 'aws_instance');
    if (!x?.asg || !live(x)) err('ValidationError', op, `Instance Id not found - No managed instance found for instance ID: ${id}`);
    const [, g] = list(w, 'aws_autoscaling_group').find(([, y]) => y.attrs.name === x.asg);
    if (less && g.attrs.desired <= g.attrs.min) err('ValidationError', op, `Currently, desiredSize equals minSize (${g.attrs.min}). Terminating instance without replacement will violate group's min size constraint. Either set shouldDecrementDesiredCapacity flag to false or lower group's min size.`);
    const was = g.attrs.desired;
    if (less) g.attrs.desired--;
    Object.assign(x, { state: 'terminated', ended: w.tick, noted: true });
    const l = { what: `Terminating EC2 instance: ${id}`, cause: `At ${shape.iso(w.tick, 'Z')} instance ${id} was taken out of service in response to a user request${less ? `, shrinking the capacity from ${was} to ${was - 1}` : ''}.`, at: w.tick, subnet: x.attrs.subnet_id };
    (g.log ??= []).push(l);
    const { EndTime, ...a } = shape.activity(w, x.asg, l, g.log.length - 1);
    return { Activity: { ...a, StatusCode: 'InProgress', Progress: 0 } };
  } },
  'update-auto-scaling-group': { need: ['auto-scaling-group-name'], opt: ['min-size', 'max-size', 'desired-capacity'], run: (w, o, op) => {
    const group = asgOf(w, one(o, 'auto-scaling-group-name'), op);
    const g = group.attrs;
    const min = o['min-size'] ? whole(o, 'min-size', op) : g.min;
    const max = o['max-size'] ? whole(o, 'max-size', op) : g.max;
    const want = o['desired-capacity'] ? whole(o, 'desired-capacity', op) : Math.min(max, Math.max(min, g.desired));
    if (min > max) err('ValidationError', op, `Max bound, ${max}, must be greater than or equal to min bound, ${min}`);
    if (want < min || want > max) err('ValidationError', op, `Desired capacity:${want} must be between the specified min size:${min} and max size:${max}`);
    if (want !== g.desired) group.because = `a user request update of AutoScalingGroup constraints to min: ${min}, max: ${max}, desired: ${want} changing the desired capacity from ${g.desired} to ${want}.`;
    Object.assign(g, { min, max, desired: want });
  } },
  'put-scaling-policy': { need: ['auto-scaling-group-name', 'policy-name', 'policy-type', 'target-tracking-configuration'], run: (w, o, op) => {
    const g = asgOf(w, one(o, 'auto-scaling-group-name'), op);
    if (one(o, 'policy-type') !== 'TargetTrackingScaling') err('ValidationError', op, 'Only --policy-type TargetTrackingScaling is modelled here.');
    let c;
    try { c = JSON.parse(fileArg(w, one(o, 'target-tracking-configuration'))); } catch (e) { if (e instanceof CmdError) throw e; usage('Error parsing parameter --target-tracking-configuration: Invalid JSON'); }
    if (c?.PredefinedMetricSpecification?.PredefinedMetricType !== 'ASGAverageCPUUtilization') err('ValidationError', op, 'Only the metric ASGAverageCPUUtilization is modelled here.');
    if (!(c.TargetValue >= 10 && c.TargetValue <= 90)) err('ValidationError', op, 'TargetValue must be a number from 10 to 90 here.');
    g.policy = c.TargetValue;
    g.policyName = one(o, 'policy-name');
    const { PolicyARN, Alarms } = shape.policy(g);
    return { PolicyARN, Alarms };
  } },
};
const cpu = (g, n) => (n ? Math.min(100, Math.round((g.load ?? 20) / n)) : 0);

// CloudWatch keeps the CPU of every group. g.cpu holds [tick, percent] whenever it changed.
const STATS = ['SampleCount', 'Average', 'Sum', 'Minimum', 'Maximum'];
const when = (o, k, name) => { const v = one(o, k); const t = /^\d+$/.test(v) ? Number(v) * 1000 : Date.parse(/T.*(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : /T/.test(v) ? `${v}Z` : v); if (!Number.isFinite(t)) raise(`\nParameter validation failed:\nInvalid type for parameter ${name}, value: ${v}, type: <class 'str'>, valid types: <class 'datetime.datetime'>, timestamp-string`, 252); return t; };
const CLOUDWATCH = { 'get-metric-statistics': { need: ['namespace', 'metric-name', 'start-time', 'end-time', 'period'], opt: ['statistics', 'dimensions', 'unit'], run: (w, o, op) => {
  const [from, to] = [when(o, 'start-time', 'StartTime'), when(o, 'end-time', 'EndTime')];
  const period = Number(one(o, 'period'));
  if (!Number.isInteger(period)) raise(`\nError parsing parameter '--period': invalid literal for int() with base 10: '${one(o, 'period')}'`, 252);
  if (period < 1 || period % 60) err('InvalidParameterValue', op, 'The parameter Period must be a multiple of 60.');
  if (!o.statistics?.length) err('InvalidParameterCombination', op, 'At least one of the parameters Statistics and ExtendedStatistics must be specified.');
  for (const s of o.statistics) if (!STATS.includes(s)) err('InvalidParameterValue', op, `The value ${s} for parameter Statistics is not supported.`);
  if (from >= to) err('InvalidParameterCombination', op, 'The parameter StartTime must be less than the parameter EndTime.');
  const count = Math.ceil((to - from) / 1000 / period);
  if (count > 1440) err('InvalidParameterCombination', op, `You have requested up to ${count} datapoints, which exceeds the limit of 1,440. You may reduce the datapoints requested by increasing Period, or decreasing the time range.`);
  const dim = Object.fromEntries(arr(o.dimensions).map((x) => { const f = /^Name=([^,]+),Value=(.*)$/.exec(x); return f ? [f[1], f[2]] : raise(`\nParameter validation failed:\nMissing required parameter in Dimensions[0]: "Name"`, 252); }));
  const name = one(o, 'metric-name');
  const inst = dim.InstanceId && get(w, dim.InstanceId, 'aws_instance');
  const group = list(w, 'aws_autoscaling_group').find(([, x]) => x.attrs.name === (inst ? inst.asg : dim.AutoScalingGroupName))?.[1];
  const known = one(o, 'namespace') === 'AWS/EC2' && name === 'CPUUtilization' && (group || inst);
  const at = (t) => { const seen = group?.cpu ?? [[0, 1]]; return (seen.filter(([tick]) => shape.time(tick) <= t).at(-1) ?? seen[0])[1]; };
  const now = shape.time(w.tick);
  const points = [];
  for (let t = Math.floor(from / 60000) * 60000; known && t < Math.min(to, now); t += period * 1000) { const v = at(Math.min(now, t + period * 1000 - 1)); points.push({ Timestamp: new Date(t).toISOString().slice(0, 19) + '+00:00', ...Object.fromEntries(STATS.filter((s) => o.statistics.includes(s)).map((s) => [s, s === 'SampleCount' ? 1 : v])), Unit: 'Percent' }); }
  return { Label: name, Datapoints: points };
} } };

// Keeps every Auto Scaling group at the size that is wanted. Runs after each command.
export function cloudTick(w) {
  const T = shape.iso(w.tick, 'Z');
  for (const [, g] of list(w, 'aws_autoscaling_group')) {
    const a = g.attrs;
    const first = !g.log;
    const note = (way, id, x, cause) => { (g.log ??= []).push({ what: `${way} EC2 instance: ${id}`, cause, at: w.tick, subnet: x.attrs.subnet_id }); };
    if (first) g.because = `a user request created an AutoScalingGroup changing the desired capacity from 0 to ${a.desired}.`;
    if (g.policy) { const want = Math.min(a.max, Math.max(a.min, Math.ceil((g.load ?? 20) / g.policy))); if (want !== a.desired) { g.because = `a monitor alarm ${shape.alarmName(a.name, want > a.desired ? 'High' : 'Low')} in state ALARM triggered policy ${g.policyName} changing the desired capacity from ${a.desired} to ${want}.`; a.desired = want; } }
    const why = g.because ? `At ${T} ${g.because}  ` : '';
    for (const [id, x] of list(w, 'aws_instance').filter(([, y]) => y.asg === a.name && !y.noted)) if (['stopped', 'terminated'].includes(x.state)) { x.state = 'terminated'; x.noted = true; note('Terminating', id, x, `At ${T} an instance was taken out of service in response to an EC2 health check indicating it has been terminated or stopped.`); }
    const mine = members(w, a.name);
    for (let n = mine.length; n < a.desired; n++) {
      const zones = a.subnets.map((s) => [members(w, a.name).filter(([, x]) => x.attrs.subnet_id === s).length, s]).sort((p, q) => p[0] - q[0]);
      const id = launch(w, { ami: g.template.ami, instance_type: g.template.instance_type, subnet_id: zones[0][1], vpc_security_group_ids: arr(g.template.groups), tags: { Name: a.name } }, { asg: a.name, app: structuredClone(g.template.app), pub: false });
      note('Launching a new', id, w.cloud[id], `${why}At ${T} an instance was started in response to a difference between desired and actual capacity, increasing the capacity from ${mine.length} to ${a.desired}.`);
    }
    for (const [id, x] of mine.slice(0, Math.max(0, mine.length - a.desired))) { x.state = 'terminated'; x.noted = true; note('Terminating', id, x, `${why}At ${T} an instance was taken out of service in response to a difference between desired and actual capacity, shrinking the capacity from ${mine.length} to ${a.desired}.  At ${T} instance ${id} was selected for termination.`); }
    delete g.because;
    const load = cpu(g, members(w, a.name).length);
    if (g.cpu?.at(-1)[1] !== load) (g.cpu ??= []).push([w.tick, load]);
  }
  // Ended instances stay visible for a while, as in a real account.
  for (const [id, x] of list(w, 'aws_instance')) if (x.state === 'terminated' && w.tick - (x.ended ??= w.tick) > 3) delete w.cloud[id];
}

// ---- Lambda and logs --------------------------------------------------------------------------

const fnOf = (w, n, op) => list(w, 'aws_lambda_function').find(([, x]) => x.attrs.function_name === n)?.[1] ?? err('ResourceNotFoundException', op, `Function not found: arn:aws:lambda:${REGION}:${ACCOUNT}:function:${n}`);
const zipOf = (w, v, op) => { if (!/^fileb:\/\//.test(v ?? '')) usage('--zip-file must be a zip file with the fileb:// prefix.\nExample usage: --zip-file fileb://path/to/file.zip'); fileArg(w, v); return w.fs.get(w.path(v.slice(8))).z ?? err('InvalidParameterValueException', op, 'Could not unzip uploaded file. Please check your file, then try to upload again.'); };
const num = (o, k, lo, hi, op) => { const n = Number(one(o, k)); if (!Number.isInteger(n) || n < lo || n > hi) err('ValidationException', op, `Value '${one(o, k)}' at '${k}' failed to satisfy constraint: it must be from ${lo} to ${hi}`); return n; };
const envOf = (v) => { if (/^\s*\{/.test(v)) { try { return JSON.parse(v).Variables ?? {}; } catch { usage('Error parsing parameter --environment: Invalid JSON'); } } const m = /^Variables=\{(.*)\}$/.exec(v); if (!m) usage('--environment looks like this: "Variables={NAME=value}"'); return Object.fromEntries(m[1].split(',').filter(Boolean).map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)])); };
const READY = { State: 'Active', LastUpdateStatus: 'Successful' };
const UPDATING = { State: 'Active', LastUpdateStatus: 'InProgress', LastUpdateStatusReason: 'The function is being created.', LastUpdateStatusReasonCode: 'Creating' };
const settings = (w, x, o, op) => { if (o.timeout) x.attrs.timeout = num(o, 'timeout', 1, 900, op); if (o['memory-size']) x.attrs.memory_size = num(o, 'memory-size', 128, 10240, op); if (o.environment) x.attrs.environment = envOf(o.environment.join('')); if (o.handler) x.attrs.handler = one(o, 'handler'); if (o.role) x.attrs.role = role(w, one(o, 'role'), op); };
function role(w, arn, op) {
  const id = /^arn:aws:iam::\d{12}:(role\/[\w+=,.@-]+)$/.exec(arn ?? '')?.[1];
  const r = id && get(w, id, 'aws_iam_role');
  if (!r || !arr(r.trust?.Statement).some((s) => s.Effect === 'Allow' && arr(s.Principal?.Service).includes('lambda.amazonaws.com'))) err('InvalidParameterValueException', op, 'The role defined for the function cannot be assumed by Lambda.');
  return arn;
}
const LAMBDA = {
  'create-function': { need: ['function-name', 'runtime', 'role', 'handler', 'zip-file'], opt: ['timeout', 'memory-size', 'environment'], run: (w, o, op) => {
    const n = one(o, 'function-name');
    if (list(w, 'aws_lambda_function').some(([, x]) => x.attrs.function_name === n)) err('ResourceConflictException', op, `Function already exist: ${n}`);
    if (!/^nodejs\d+\.x$/.test(one(o, 'runtime'))) err('InvalidParameterValueException', op, `Only Node.js functions are modelled here, for example --runtime nodejs22.x`);
    const x = { type: 'aws_lambda_function', attrs: { function_name: n, runtime: one(o, 'runtime'), role: role(w, one(o, 'role'), op), handler: one(o, 'handler'), timeout: 3, memory_size: 128 }, code: zipOf(w, one(o, 'zip-file'), op), log: [], at: w.tick };
    settings(w, x, { ...o, role: null }, op);
    w.cloud[`function/${n}`] = x;
    return shape.fn(x, { State: 'Pending', StateReason: 'The function is being created.', StateReasonCode: 'Creating' });
  } },
  'update-function-code': { need: ['function-name', 'zip-file'], run: (w, o, op) => { const x = fnOf(w, one(o, 'function-name'), op); x.code = zipOf(w, one(o, 'zip-file'), op); x.at = w.tick; return shape.fn(x, UPDATING); } },
  'update-function-configuration': { need: ['function-name'], opt: ['timeout', 'memory-size', 'environment', 'handler', 'role'], run: (w, o, op) => { const x = fnOf(w, one(o, 'function-name'), op); settings(w, x, o, op); x.at = w.tick; return shape.fn(x, UPDATING); } },
  'get-function-configuration': { need: ['function-name'], run: (w, o, op) => shape.fn(fnOf(w, one(o, 'function-name'), op), READY) },
  'list-functions': { run: (w) => ({ Functions: list(w, 'aws_lambda_function').map(([, x]) => shape.fn(x)) }) },
  'delete-function': { need: ['function-name'], run: (w, o, op) => { fnOf(w, one(o, 'function-name'), op); delete w.cloud[`function/${one(o, 'function-name')}`]; } },
  invoke: { need: ['function-name'], opt: ['payload', 'cli-binary-format'], free: 1, run: (w, o, op) => {
    const x = fnOf(w, one(o, 'function-name'), op);
    const out = o._[0] ?? usage('the following arguments are required: outfile');
    let event = {};
    if (o.payload) {
      const text = fileArg(w, one(o, 'payload'));
      if (one(o, 'cli-binary-format') !== 'raw-in-base64-out') raise(`Invalid base64: "${text}"\nAdd --cli-binary-format raw-in-base64-out to pass plain JSON.`, 255);
      try { event = JSON.parse(text); } catch { err('InvalidRequestContentException', op, 'Could not parse request body into json'); }
    }
    const who = `role/${x.attrs.role.split('/').pop()}`;
    const r = runHandler(x, event, { read: (b, k) => s3Read(w, b, k), put: (b, k, c) => s3Put(w, b, k, c), has: (b) => !!get(w, b, 'aws_s3_bucket'), can: (action, res) => can(w, who, action, res) });
    const id = w.id('request', 8);
    x.runs = (x.runs ?? 0) + 1;
    if (can(w, who, 'logs:PutLogEvents')) (x.log ??= []).push(`START RequestId: ${id} Version: $LATEST`, ...r.log, `END RequestId: ${id}`, `REPORT RequestId: ${id}  Duration: ${r.ms}.00 ms  Billed Duration: ${r.ms} ms  Memory Size: ${x.attrs.memory_size} MB${r.timedOut ? '  Status: timeout' : ''}`);
    x.last = r.error ? 'error' : 'ok';
    w.fs.write(w.path(out), JSON.stringify(r.error ?? r.value ?? null));
    return { StatusCode: 200, ...(r.error ? { FunctionError: 'Unhandled' } : {}), ExecutedVersion: '$LATEST' };
  } },
};
const LOGS = { tail: { free: 1, opt: ['since', 'follow'], run: (w, o, op) => {
  const n = /^\/aws\/lambda\/(.+)$/.exec(o._[0] ?? '')?.[1];
  const x = n && list(w, 'aws_lambda_function').find(([, f]) => f.attrs.function_name === n)?.[1];
  if (!x?.log?.length) err('ResourceNotFoundException', 'FilterLogEvents', 'The specified log group does not exist.');
  return x.log.slice(-60).join('\n');
} } };

// ---- command line -----------------------------------------------------------------------------

const RDS = { 'describe-db-instances': { opt: ['db-instance-identifier'], run: (w, o, op) => { const n = one(o, 'db-instance-identifier'); if (n && !get(w, n, 'aws_db_instance')) err('DBInstanceNotFound', op, `DBInstance ${n} not found.`); return { DBInstances: list(w, 'aws_db_instance').filter(([id]) => !n || id === n).map(([id, x]) => shape.database(w, id, x)) }; } } };
const SERVICES = { iam: IAM, s3api: S3API, ec2: EC2, elbv2: ELB, autoscaling: ASG, cloudwatch: CLOUDWATCH, lambda: LAMBDA, logs: LOGS, rds: RDS, sts: { 'get-caller-identity': { run: (w, o, op, ctx) => shape.identity(ctx.who ?? 'drydock') } } };
export const AWS_WORDS = Object.fromEntries([['s3', ['ls', 'mb', 'rb', 'cp', 'mv', 'sync', 'rm', 'presign']], ...Object.entries(SERVICES).map(([k, v]) => [k, Object.keys(v)])]);
const S3_FLAGS = ['recursive', 'delete', 'force', 'expires-in'];

function parseArgs(args) {
  const o = { _: [] };
  let cur = null;
  for (const a of args) {
    if (/^--[a-z]/.test(a)) { const eq = a.indexOf('='); cur = a.slice(2, eq < 0 ? undefined : eq); o[cur] = eq < 0 ? [] : [a.slice(eq + 1)]; if (['recursive', 'delete', 'force', 'follow', 'only-attached', 'should-decrement-desired-capacity'].includes(cur) || /public-ip|^no-/.test(cur)) cur = null; } else if (cur && (!o[cur].length || MANY.has(cur))) o[cur].push(a);
    else o._.push(a);
  }
  return o;
}
const MANY = new Set(['ip-permissions', 'security-groups', 'instance-ids', 'group-ids', 'security-group-ids', 'resources', 'tags', 'tag-specifications', 'environment', 'public-access-block-configuration', 'subnet-ids', 'vpc-ids', 'auto-scaling-group-names', 'owners', 'image-ids', 'route-table-ids', 'internet-gateway-ids', 'filters', 'statistics', 'dimensions', 'names', 'policy-names']);

const ABOUT = { sts: 'who am I', iam: 'users, roles and access policies', s3: 'files: copy, list, delete', s3api: 'files: every detail', ec2: 'servers and networks', elbv2: 'load balancers', autoscaling: 'groups of servers', cloudwatch: 'measurements, such as CPU', lambda: 'functions', logs: 'logs', rds: 'databases' };
function help([svc, cmd]) {
  const list = (a) => a.map((x) => `  ${x}`).join('\n');
  if (!svc) return `aws <service> <action> [options]\n\nSERVICES\n${list(Object.keys(AWS_WORDS).map((k) => `${k.padEnd(13)}${ABOUT[k] ?? ''}`))}\n\nNext: aws ec2 help`;
  if (!Object.hasOwn(AWS_WORDS, svc)) mustExist(svc);
  if (!cmd) return `aws ${svc} <action> [options]\n\nACTIONS\n${list(AWS_WORDS[svc])}\n\nNext: aws ${svc} ${AWS_WORDS[svc][0]} help`;
  mustExist(svc, cmd);
  if (svc === 's3') return `aws s3 ${cmd} ${{ cp: '<from> <to>', mv: '<from> <to>', sync: '<from> <to>', ls: '[s3://bucket/folder]' }[cmd] ?? '<s3://bucket/file>'}\n\nAn address in S3 looks like s3://bucket/file. Everything else is a file on this computer.\n\nOPTIONS\n${list(S3_FLAGS.map((x) => `--${x}`))}`;
  const known = SERVICES[svc][cmd];
  return `aws ${svc} ${cmd}${(known.need ?? []).map((x) => ` --${x} <value>`).join('')}\n\nREQUIRED\n${known.need?.length ? list(known.need.map((x) => `--${x}`)) : '  nothing'}\n\nOPTIONAL\n${known.opt?.length ? list(known.opt.map((x) => `--${x}`)) : '  nothing'}\n\nWITH EVERY COMMAND\n${list(['--query    pick parts of the answer', '--output   json, text, table or yaml', '--profile  run it as another user', '--region   look in another region'])}`;
}

export const aws = {
  aws({ w, args }) {
    if (args[0] === '--version') return 'aws-cli/2.32.28 (simulated)';
    const all = parseArgs(args);
    const [svc, cmd, ...rest] = all._;
    const o = { ...all, _: rest };
    const ctx = { who: one(o, 'profile') ?? w.env.AWS_PROFILE ?? null };
    if (ctx.who === 'default' || ctx.who === 'drydock') ctx.who = null;
    if (ctx.who && !w.cloud[`user/${ctx.who}`]) raise(`The config profile (${ctx.who}) could not be found`, 255);
    const region = one(o, 'region') ?? w.env.AWS_REGION ?? w.env.AWS_DEFAULT_REGION ?? REGION;
    if (all._.at(-1) === 'help') return help(all._.slice(0, -1));
    const kind = one(o, 'output') ?? (FORMATS.includes(w.env.AWS_DEFAULT_OUTPUT) ? w.env.AWS_DEFAULT_OUTPUT : 'json');
    const query = one(o, 'query');
    for (const k of ['profile', 'region', 'output', 'query']) if (o[k] && !o[k].length) usage(`argument --${k}: expected one argument`);
    if (!FORMATS.includes(kind)) usage(`argument --output: Found invalid choice '${kind}'\n`);
    for (const k of ['profile', 'region', 'output', 'query', 'no-cli-pager', 'no-paginate']) delete o[k];
    mustExist(svc, cmd);
    const takes = svc === 's3' ? { opt: S3_FLAGS, free: 2 } : SERVICES[svc][cmd];
    const strange = Object.keys(o).filter((k) => k !== '_' && ![...(takes.need ?? []), ...(takes.opt ?? [])].includes(k));
    if (strange.length || o._.length > (takes.free ?? 0)) raise(`${svc === 's3' ? '' : awsUsage('').split('\n').slice(3).join('\n')}\nUnknown options: ${[...strange.flatMap((k) => [`--${k}`, ...(Array.isArray(o[k]) ? o[k] : [])]), ...o._.slice(takes.free ?? 0)].join(', ')}\n`, 252);
    const missing = (takes.need ?? []).filter((k) => !o[k]?.length || o[k][0] === '');
    const lacks = [...missing.map((k) => `--${k}`), ...(takes.free && !o._.length && svc !== 's3' ? ['outfile'] : [])];
    if (lacks.length) usage(`the following arguments are required: ${lacks.join(', ')}`);
    if (svc === 's3') return s3(w, cmd, o, ctx);
    let pick = null;
    if (query !== undefined) try { pick = compile(query); } catch (e) { if (!e.when) throw e; raise(`\nBad value for --query ${query}: ${e.message}`, 252); }
    const op = pascal(cmd);
    const print = (answer) => {
      if (answer == null || typeof answer === 'string') return answer;
      const data = tidy(answer);
      try { return format(kind, op, pick ? pick(data) : data); } catch (e) { if (e instanceof CmdError) throw e; return raise(`\n${e.message}`, 255); }
    };
    if (region !== REGION && !['iam', 'sts', 's3api'].includes(svc)) {
      // Every region starts empty.
      if (/^(describe|list)-/.test(cmd)) return print(takes.run(Object.create(w, { cloud: { value: {} } }), o, op, ctx));
      err('OptInRequired', op, `This simulated account only works in ${REGION}.`);
    }
    if (ctx.who && !['sts', 's3api'].includes(svc)) check(w, ctx, `${svc === 'elbv2' ? 'elasticloadbalancing' : svc}:${op}`, '*', op);
    if (ctx.who && svc === 's3api' && !['get-object', 'delete-object'].includes(cmd)) check(w, ctx, { 'head-bucket': 's3:ListBucket', 'list-buckets': 's3:ListAllMyBuckets' }[cmd] ?? `s3:${op}`, cmd === 'list-buckets' ? '*' : s3Arn(one(o, 'bucket')), op);
    return print(takes.run(w, o, op, ctx));
  },
  zip({ w, args }) {
    const [to, ...given] = args.filter((a) => !a.startsWith('-'));
    const deep = args.some((a) => /^-[a-z]*r/.test(a) || a === '--recurse-paths');
    const archive = to && w.path(to.endsWith('.zip') ? to : `${to}.zip`);
    const files = given.flatMap((g) => { const at = w.path(g); return w.fs.isDir(at) ? (deep ? w.fs.walk(at).filter((p) => w.fs.get(p).t === 'f' && p !== archive).map((p) => (g.replace(/\/$/, '') === '.' ? p.slice(at === '/' ? 1 : at.length + 1) : `${g.replace(/\/$/, '')}${p.slice(at.length)}`)) : []) : [g]; });
    if (!to || !files.length) raise('zip error: Nothing to do! (usage: zip function.zip index.mjs)', 12);
    const z = Object.fromEntries(files.map((f) => [f.replace(/^\.\//, ''), w.fs.read(w.path(f))]));
    const p = archive;
    w.fs.write(p, `PK (zip archive with ${Object.keys(z).join(', ')})\n`);
    w.fs.get(p).z = z;
    return Object.keys(z).map((f) => `  adding: ${f} (deflated 42%)`).join('\n');
  },
};

// ---- requests from the internet ---------------------------------------------------------------

const timeout = (req) => ({ err: `Failed to connect to ${req.host} port ${req.port} after 10001 ms: Timeout was reached`, exit: 28 });
export function awsHttp(w, req) {
  if (req.host === 'checkip.amazonaws.com') return { code: 200, body: `${MY_IP}\n` };
  const m = /^([a-z0-9][a-z0-9.-]+)\.s3\.[\w-]+\.amazonaws\.com$/.exec(req.host);
  if (m) {
    const key = req.path.slice(1);
    const c = s3Read(w, m[1], key);
    if (!get(w, m[1], 'aws_s3_bucket')) return { code: 404, body: '<Error><Code>NoSuchBucket</Code></Error>\n' };
    const signed = new RegExp(`X-Amz-Signature=${sign(m[1], key)}(&|$)`).test(req.query);
    if (!signed && !isPublic(w, m[1], key)) return { code: 403, body: '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>\n' };
    return c == null ? { code: 404, body: '<Error><Code>NoSuchKey</Code></Error>\n' } : { code: 200, body: c };
  }
  const lb = list(w, 'aws_lb').find(([, x]) => x.dns === req.host)?.[1];
  if (lb) {
    const ready = targets(w, lb.target).filter((t) => t.state === 'healthy');
    if (!ready.length) return { code: 503, body: '<h1>503 Service Temporarily Unavailable</h1>\n' };
    const t = ready[(w.turn = (w.turn ?? 0) + 1) % ready.length];
    return { code: 200, body: `${t.body.trim()} (served by ${t.id} in ${t.zone})\n` };
  }
  const inst = list(w, 'aws_instance').find(([, x]) => live(x) && x.pub && x.pub === req.host)?.[1];
  if (!inst) return /^(203\.0\.113|10\.|172\.31\.)/.test(req.host) ? timeout(req) : null;
  if (inst.state === 'stopped' || !isPublicSubnet(w, inst.attrs.subnet_id) || !sgAllows(w, inst.attrs.vpc_security_group_ids, req.port, { ip: MY_IP })) return timeout(req);
  if (inst.app?.port !== req.port) return { err: `Failed to connect to ${req.host} port ${req.port}: Connection refused`, exit: 7 };
  if (inst.app.db) {
    const db = w.cloud[inst.app.db];
    if (!db || !sgAllows(w, db.attrs.vpc_security_group_ids, 5432, { ip: inst.priv, groups: arr(inst.attrs.vpc_security_group_ids) })) return { code: 500, body: `The shop is up, but the database ${inst.app.db} does not answer on port 5432 (timed out)\n` };
  }
  return { code: 200, body: inst.app.body };
}
