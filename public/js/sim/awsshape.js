// What the AWS CLI answers: the field names, their nesting and their order come from the real tool.
// Fields that this small account knows nothing about are left out.
import { hash } from './util.js';

export const REGION = 'eu-west-1';
export const ACCOUNT = '000000000000';
export const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const START = Date.UTC(2027, 0, 4, 9, 0, 0);
export const time = (tick = 0) => START + tick * 20000;
export const iso = (tick, end = '+00:00') => new Date(time(tick)).toISOString().slice(0, 19) + end;
const id16 = (s) => `0${hash(s).slice(0, 16)}`;
export const uuid = (s) => { const h = hash(s); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
export const tagList = (x) => Object.entries(x.attrs.tags ?? {}).map(([Key, Value]) => ({ Key, Value: String(Value) }));
const someTags = (x) => (tagList(x).length ? tagList(x) : undefined);
const arn = (service, rest) => `arn:aws:${service}:${REGION}:${ACCOUNT}:${rest}`;
const zoneId = (z) => `euw1-az${(z.codePointAt(z.length - 1) - 96) || 1}`;

// ---- IAM

const longId = (prefix, s) => prefix + BigInt(`0x${hash(s)}`).toString(36).toUpperCase().slice(0, 17).padEnd(17, 'A');
export const user = (x) => ({ Path: '/', UserName: x.attrs.name, UserId: longId('AIDA', `user/${x.attrs.name}`), Arn: `arn:aws:iam::${ACCOUNT}:user/${x.attrs.name}`, CreateDate: iso(x.at) });
export const role = (x) => ({ Path: '/', RoleName: x.attrs.name, RoleId: longId('AROA', `role/${x.attrs.name}`), Arn: `arn:aws:iam::${ACCOUNT}:role/${x.attrs.name}`, CreateDate: iso(x.at), AssumeRolePolicyDocument: x.trust });
export const policyDoc = (w, name, arn, at, id) => ({ PolicyName: name.split('/').pop(), PolicyId: longId('ANPA', id ?? arn), Arn: arn, Path: name.includes('/') ? `/${name.slice(0, name.lastIndexOf('/') + 1)}` : '/', DefaultVersionId: 'v1', AttachmentCount: Object.values(w.cloud).filter((x) => x.managed?.includes(arn.startsWith(`arn:aws:iam::${ACCOUNT}:`) ? arn : name)).length, PermissionsBoundaryUsageCount: 0, IsAttachable: true, CreateDate: iso(at), UpdateDate: iso(at) });
export const identity = (name) => ({ UserId: longId('AIDA', `user/${name}`), Account: ACCOUNT, Arn: `arn:aws:iam::${ACCOUNT}:user/${name}` });

// ---- S3

export const etag = (c) => `"${hash(c).slice(0, 32)}"`;
export function versions(b, prefix) {
  const all = Object.entries(b.objects ?? {}).filter(([k]) => k.startsWith(prefix)).sort(([a], [c]) => (a < c ? -1 : 1)).flatMap(([Key, vs]) => vs.map((v, i) => ({ Key, v, IsLatest: i === 0 })));
  const some = (list) => (list.length ? list : undefined);
  return {
    Versions: some(all.filter((x) => !x.v.del).map(({ Key, v, IsLatest }) => ({ ETag: etag(v.c), Size: v.c.length, StorageClass: 'STANDARD', Key, VersionId: v.v, IsLatest, LastModified: iso(v.at) }))),
    DeleteMarkers: some(all.filter((x) => x.v.del).map(({ Key, v, IsLatest }) => ({ Key, VersionId: v.v, IsLatest, LastModified: iso(v.at) }))),
    RequestCharged: null,
    Prefix: prefix,
  };
}

// ---- EC2

export const CODE = { pending: 0, running: 16, 'shutting-down': 32, terminated: 48, stopping: 64, stopped: 80 };
export const state = (Name) => ({ Code: CODE[Name], Name });
const groups = (w, x) => arr(x.attrs.vpc_security_group_ids).map((g) => ({ GroupId: g, GroupName: w.cloud[g]?.attrs.name }));
export function instance(w, id, x, now = x.state ?? 'running') {
  const net = w.cloud[x.attrs.subnet_id]?.attrs;
  const gone = now === 'terminated';
  const host = (ip, pre, end) => `${pre}-${ip.replaceAll('.', '-')}.${REGION}.compute.${end}`;
  const pub = x.pub && now === 'running' ? x.pub : null;
  const priv = gone ? null : x.priv;
  return {
    Architecture: 'x86_64', ...(gone ? { BlockDeviceMappings: [] } : { BlockDeviceMappings: [{ DeviceName: '/dev/xvda', Ebs: { AttachTime: iso(x.born), DeleteOnTermination: true, Status: 'attached', VolumeId: `vol-${id16(id)}` } }] }),
    EbsOptimized: false, EnaSupport: true, Hypervisor: 'xen', RootDeviceName: '/dev/xvda', RootDeviceType: 'ebs',
    SecurityGroups: gone ? [] : groups(w, x),
    ...(gone || now === 'stopped' ? { StateReason: { Code: 'Client.UserInitiatedShutdown', Message: 'Client.UserInitiatedShutdown: User initiated shutdown' } } : {}),
    Tags: someTags(x), VirtualizationType: 'hvm',
    InstanceId: id, ImageId: x.attrs.ami, State: state(now),
    PrivateDnsName: priv ? host(priv, 'ip', 'internal') : '', PublicDnsName: pub ? host(pub, 'ec2', 'amazonaws.com') : '',
    StateTransitionReason: gone || now === 'stopped' ? `User initiated (${iso(x.ended ?? 0, ' GMT').replace('T', ' ')})` : '',
    AmiLaunchIndex: x.index ?? 0, InstanceType: x.attrs.instance_type, LaunchTime: iso(x.born),
    Placement: { GroupName: '', Tenancy: 'default', AvailabilityZone: net?.availability_zone ?? `${REGION}a` }, Monitoring: { State: 'disabled' },
    ...(gone ? {} : { SubnetId: x.attrs.subnet_id, VpcId: net?.vpc_id, PrivateIpAddress: priv ?? undefined, PublicIpAddress: pub ?? undefined }),
  };
}
export const reservationId = (id, x) => x.res ?? `r-${id16(`r${id}`)}`;
export const reservation = (id, Instances) => ({ ReservationId: id, OwnerId: ACCOUNT, Groups: [], Instances });

const image = (ImageId, Name, Description, OwnerId, more) => ({ PlatformDetails: 'Linux/UNIX', UsageOperation: 'RunInstances', BlockDeviceMappings: [{ Ebs: { DeleteOnTermination: true, VolumeSize: 8, VolumeType: 'gp3', Encrypted: false }, DeviceName: more.disk }], Description, EnaSupport: true, Hypervisor: 'xen', ImageOwnerAlias: more.alias, Name, RootDeviceName: more.disk, RootDeviceType: 'ebs', SriovNetSupport: 'simple', VirtualizationType: 'hvm', ImageId, ImageLocation: `amazon/${Name}`, State: 'available', OwnerId, CreationDate: '2026-12-01T00:00:00.000Z', Public: true, Architecture: 'x86_64', ImageType: 'machine' });
export const IMAGES = [
  image('ami-0f1e2d3c', 'al2023-ami-2023.9.20261201.0-kernel-6.1-x86_64', 'Amazon Linux 2023 AMI 2023.9.20261201.0 x86_64 HVM kernel-6.1', '137112412989', { alias: 'amazon', disk: '/dev/xvda' }),
  image('ami-0a1b2c3d', 'ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261201', 'Canonical, Ubuntu, 24.04, amd64 noble image', '099720109477', { alias: 'amazon', disk: '/dev/sda1' }),
];

// Rules for the same ports are one entry with several sources.
function permissions(list) {
  const out = new Map();
  for (const r of arr(list)) {
    const all = r.protocol === '-1';
    const key = all ? '-1' : `${r.protocol} ${r.from_port} ${r.to_port}`;
    if (!out.has(key)) out.set(key, { IpProtocol: r.protocol, ...(all ? {} : { FromPort: r.from_port, ToPort: r.to_port }), UserIdGroupPairs: [], IpRanges: [], Ipv6Ranges: [], PrefixListIds: [] });
    const p = out.get(key);
    const Description = r.description || undefined;
    for (const GroupId of arr(r.security_groups)) p.UserIdGroupPairs.push({ Description, UserId: ACCOUNT, GroupId });
    for (const CidrIp of arr(r.cidr_blocks)) p.IpRanges.push({ Description, CidrIp });
  }
  return [...out.values()];
}
const OUT = [{ protocol: '-1', cidr_blocks: ['0.0.0.0/0'] }];
export const securityGroup = (w, id, x) => ({ GroupId: id, IpPermissionsEgress: permissions(x.attrs.egress ?? OUT), Tags: someTags(x), VpcId: x.attrs.vpc_id, SecurityGroupArn: arn('ec2', `security-group/${id}`), OwnerId: ACCOUNT, GroupName: x.attrs.name, Description: x.attrs.description ?? 'Managed by Terraform', IpPermissions: permissions(x.attrs.ingress) });
export function sgRule(id, r, removed) {
  const from = arr(r.security_groups)[0];
  const ports = r.protocol === '-1' ? { FromPort: -1, ToPort: -1 } : { FromPort: r.from_port, ToPort: r.to_port };
  const ruleId = `sgr-${id16(`${id}${JSON.stringify(r)}`)}`;
  return { SecurityGroupRuleId: ruleId, GroupId: id, ...(removed ? {} : { GroupOwnerId: ACCOUNT }), IsEgress: false, IpProtocol: r.protocol, ...ports, ...(from ? (removed ? { ReferencedGroupId: from } : { ReferencedGroupInfo: { GroupId: from, UserId: ACCOUNT } }) : { CidrIpv4: arr(r.cidr_blocks)[0] }), ...(removed ? {} : { SecurityGroupRuleArn: arn('ec2', `security-group-rule/${ruleId}`) }) };
}
export const vpc = (w, id, x, State = 'available') => ({ OwnerId: ACCOUNT, InstanceTenancy: 'default', CidrBlockAssociationSet: [{ AssociationId: `vpc-cidr-assoc-${id16(id)}`, CidrBlock: x.attrs.cidr_block, CidrBlockState: { State: 'associated' } }], IsDefault: !!x.isDefault, Tags: someTags(x), VpcId: id, State, CidrBlock: x.attrs.cidr_block, DhcpOptionsId: `dopt-${id16('dhcp')}` });
export function subnet(w, id, x) {
  const zone = x.attrs.availability_zone ?? `${REGION}a`;
  const used = Object.values(w.cloud).filter((y) => y.type === 'aws_instance' && y.attrs.subnet_id === id && y.state !== 'terminated').length;
  const home = !!w.cloud[x.attrs.vpc_id]?.isDefault;
  return { AvailabilityZoneId: zoneId(zone), MapCustomerOwnedIpOnLaunch: false, OwnerId: ACCOUNT, AssignIpv6AddressOnCreation: false, Ipv6CidrBlockAssociationSet: [], Tags: someTags(x), SubnetArn: arn('ec2', `subnet/${id}`), EnableDns64: false, Ipv6Native: false, SubnetId: id, State: 'available', VpcId: x.attrs.vpc_id, CidrBlock: x.attrs.cidr_block, AvailableIpAddressCount: Math.max(0, 2 ** (32 - Number(String(x.attrs.cidr_block).split('/')[1])) - 5 - used), AvailabilityZone: zone, DefaultForAz: home, MapPublicIpOnLaunch: !!x.attrs.map_public_ip_on_launch };
}
export const gateway = (w, id, x) => ({ Attachments: x.attrs.vpc_id ? [{ State: 'available', VpcId: x.attrs.vpc_id }] : [], InternetGatewayId: id, OwnerId: ACCOUNT, Tags: tagList(x) });
export const assocId = (rtb, sub = 'main') => `rtbassoc-${id16(rtb + sub)}`;
export function routeTable(w, id, x) {
  const link = (SubnetId) => ({ Main: !SubnetId, RouteTableAssociationId: assocId(id, SubnetId), RouteTableId: id, SubnetId, AssociationState: { State: 'associated' } });
  return { Associations: [...(x.main ? [link()] : []), ...arr(x.subnets).map(link)], PropagatingVgws: [], RouteTableId: id, Routes: x.routes.map((r) => ({ DestinationCidrBlock: r.cidr, GatewayId: r.to, Origin: r.to === 'local' ? 'CreateRouteTable' : 'CreateRoute', State: r.to === 'local' || w.cloud[r.to] ? 'active' : 'blackhole' })), Tags: tagList(x), VpcId: x.attrs.vpc_id, OwnerId: ACCOUNT };
}

// ---- load balancer, auto scaling and metrics

export const lbArn = (kind, name) => arn('elasticloadbalancing', `${kind}/${name}/${hash(kind + name).slice(0, 16)}`);
const groupsOf = (w, tg) => Object.values(w.cloud).filter((g) => g.type === 'aws_autoscaling_group' && g.attrs.target_group === tg);
const zones = (w, subnets) => subnets.map((s) => ({ ZoneName: w.cloud[s]?.attrs.availability_zone, SubnetId: s, LoadBalancerAddresses: [] }));
export function loadBalancer(w, x) {
  const subnets = [...new Set(groupsOf(w, x.target).flatMap((g) => g.attrs.subnets))];
  return { LoadBalancerArn: lbArn('loadbalancer', `app/${x.attrs.name}`), DNSName: x.dns, CanonicalHostedZoneId: 'Z32O12XQLNTSW2', CreatedTime: iso(0), LoadBalancerName: x.attrs.name, Scheme: 'internet-facing', VpcId: w.cloud[subnets[0]]?.attrs.vpc_id, State: { Code: 'active' }, Type: 'application', AvailabilityZones: zones(w, subnets), IpAddressType: 'ipv4' };
}
export function targetGroup(w, id, x) {
  const lbs = Object.values(w.cloud).filter((y) => y.type === 'aws_lb' && y.target === id);
  return { TargetGroupArn: lbArn('targetgroup', x.attrs.name), TargetGroupName: x.attrs.name, Protocol: 'HTTP', Port: x.attrs.port, VpcId: w.cloud[groupsOf(w, id)[0]?.attrs.subnets[0]]?.attrs.vpc_id, HealthCheckProtocol: 'HTTP', HealthCheckPort: 'traffic-port', HealthCheckEnabled: true, HealthCheckIntervalSeconds: 30, HealthCheckTimeoutSeconds: 5, HealthyThresholdCount: 5, UnhealthyThresholdCount: 2, HealthCheckPath: x.attrs.health_check_path ?? '/', Matcher: { HttpCode: '200' }, LoadBalancerArns: lbs.map((y) => lbArn('loadbalancer', `app/${y.attrs.name}`)), TargetType: 'instance', ProtocolVersion: 'HTTP1', IpAddressType: 'ipv4' };
}
export const targetHealth = (t, port) => ({ Target: { Id: t.id, Port: port }, HealthCheckPort: String(port), TargetHealth: { State: t.state, ...(t.state === 'initial' ? { Reason: 'Elb.RegistrationInProgress', Description: 'Target registration is in progress' } : t.why ? { Reason: /codes/.test(t.why) ? 'Target.ResponseCodeMismatch' : 'Target.Timeout', Description: t.why } : {}) } });

const groupArn = (n) => arn('autoscaling', `autoScalingGroup:${uuid(`asg${n}`)}:autoScalingGroupName/${n}`);
const template = (n) => ({ LaunchTemplateId: `lt-${id16(n)}`, LaunchTemplateName: n, Version: '1' });
export function scalingGroup(w, x, members) {
  const n = x.attrs.name;
  const zone = (s) => w.cloud[s]?.attrs.availability_zone;
  return { AutoScalingGroupName: n, AutoScalingGroupARN: groupArn(n), LaunchTemplate: template(n), MinSize: x.attrs.min, MaxSize: x.attrs.max, DesiredCapacity: x.attrs.desired, DefaultCooldown: 300, AvailabilityZones: x.attrs.subnets.map(zone), LoadBalancerNames: [], TargetGroupARNs: x.attrs.target_group ? [lbArn('targetgroup', w.cloud[x.attrs.target_group].attrs.name)] : [], HealthCheckType: 'ELB', HealthCheckGracePeriod: 300, Instances: members.map(([id, i]) => ({ InstanceId: id, InstanceType: i.attrs.instance_type, AvailabilityZone: zone(i.attrs.subnet_id), LifecycleState: 'InService', HealthStatus: 'Healthy', LaunchTemplate: template(n), ProtectedFromScaleIn: false })), CreatedTime: iso(0), SuspendedProcesses: [], VPCZoneIdentifier: x.attrs.subnets.join(','), EnabledMetrics: [], Tags: [], TerminationPolicies: ['Default'], NewInstancesProtectedFromScaleIn: false };
}
export const activity = (w, name, l, n) => ({ ActivityId: uuid(`${name}${n}${l.what}`), AutoScalingGroupName: name, Description: l.what, Cause: l.cause, StartTime: iso(l.at), EndTime: iso(l.at), StatusCode: 'Successful', Progress: 100, Details: JSON.stringify({ 'Subnet ID': l.subnet, 'Availability Zone': w.cloud[l.subnet]?.attrs.availability_zone }), AutoScalingGroupARN: groupArn(name) });
export const alarmName = (group, way) => `TargetTracking-${group}-Alarm${way}-${uuid(group + way)}`;
export function policy(x) {
  const n = x.attrs.name;
  const Alarms = ['High', 'Low'].map((way) => ({ AlarmName: alarmName(n, way), AlarmARN: arn('cloudwatch', `alarm:${alarmName(n, way)}`) }));
  return { AutoScalingGroupName: n, PolicyName: x.policyName, PolicyARN: arn('autoscaling', `scalingPolicy:${uuid(n + x.policyName)}:autoScalingGroupName/${n}:policyName/${x.policyName}`), PolicyType: 'TargetTrackingScaling', StepAdjustments: [], Alarms, TargetTrackingConfiguration: { PredefinedMetricSpecification: { PredefinedMetricType: 'ASGAverageCPUUtilization' }, TargetValue: x.policy, DisableScaleIn: false }, Enabled: true };
}

// ---- Lambda and RDS

export function fn(x, more = {}) {
  const a = x.attrs;
  const code = JSON.stringify(x.code ?? '');
  return { FunctionName: a.function_name, FunctionArn: arn('lambda', `function:${a.function_name}`), Runtime: a.runtime, Role: a.role, Handler: a.handler, CodeSize: code.length, Description: '', Timeout: a.timeout, MemorySize: a.memory_size, LastModified: iso(x.at, '.000+0000'), CodeSha256: `${btoa(hash(code).slice(0, 32))}`, Version: '$LATEST', ...(a.environment ? { Environment: { Variables: a.environment } } : {}), TracingConfig: { Mode: 'PassThrough' }, RevisionId: uuid(JSON.stringify(a) + code), ...more, PackageType: 'Zip', Architectures: ['x86_64'], EphemeralStorage: { Size: 512 }, LoggingConfig: { LogFormat: 'Text', LogGroup: `/aws/lambda/${a.function_name}` } };
}
export function database(w, id, x) {
  const a = x.attrs;
  const net = w.cloud[x.subnet]?.attrs;
  const admin = a.username ?? 'dbadmin';
  return { DBInstanceIdentifier: id, DBInstanceClass: a.instance_class, Engine: a.engine, DBInstanceStatus: 'available', MasterUsername: admin, Endpoint: { Address: `${id}.db.${REGION}.rds.example`, Port: 5432 }, AllocatedStorage: Number(a.allocated_storage ?? 20), InstanceCreateTime: iso(x.at), BackupRetentionPeriod: Number(a.backup_retention_period ?? 1), DBSecurityGroups: [], VpcSecurityGroups: arr(a.vpc_security_group_ids).map((g) => ({ VpcSecurityGroupId: g, Status: 'active' })), AvailabilityZone: net?.availability_zone ?? `${REGION}a`, ...(net ? { DBSubnetGroup: { DBSubnetGroupName: `${id}-subnets`, VpcId: net.vpc_id, SubnetGroupStatus: 'Complete', Subnets: [{ SubnetIdentifier: x.subnet, SubnetAvailabilityZone: { Name: net.availability_zone }, SubnetStatus: 'Active' }] } } : {}), MultiAZ: false, PubliclyAccessible: false, StorageType: 'gp3', StorageEncrypted: !!a.storage_encrypted, DBInstanceArn: arn('rds', `db:${id}`), DeletionProtection: false, TagList: tagList(x) };
}
