// AWS labs, and the ready-made networks that labs, incidents and lessons share.
import { can, isPublicSubnet, isPublic, sgAllows, s3Read, targets, MY_IP } from '../sim/aws.js';

const H = '/home/dev';
const all = (w, type) => Object.entries(w.cloud).filter(([, x]) => x.type === type);
const obj = (c) => [{ v: 'null', c, at: 0 }];
const ANY = '203.0.113.250';
const allowDoc = (Action, Resource) => ({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action, Resource }] });
const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] };
const policyFile = (Action, Resource, more = {}) => `${JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', ...more, Action, Resource }] }, null, 2)}\n`;

export const DEFAULT_NET = {
  'vpc-0d1f': { type: 'aws_vpc', attrs: { cidr_block: '172.31.0.0/16', tags: { Name: 'default' } }, isDefault: true },
  'igw-0d1f': { type: 'aws_internet_gateway', attrs: { vpc_id: 'vpc-0d1f' } },
  'rtb-0d1f': { type: 'aws_route_table', attrs: { vpc_id: 'vpc-0d1f' }, main: true, routes: [{ cidr: '172.31.0.0/16', to: 'local' }, { cidr: '0.0.0.0/0', to: 'igw-0d1f' }], subnets: [] },
  'subnet-0d1a': { type: 'aws_subnet', attrs: { vpc_id: 'vpc-0d1f', cidr_block: '172.31.0.0/20', availability_zone: 'eu-west-1a', map_public_ip_on_launch: true, tags: { Name: 'default-a' } } },
};
const rule = (port, from) => ({ from_port: port, to_port: port, protocol: 'tcp', ...(from.startsWith('sg-') ? { security_groups: [from] } : { cidr_blocks: [from] }) });
// A shop in its own network: a web server in a public subnet and a database in a private one.
export const shopNet = ({ online = true, web = [rule(80, '0.0.0.0/0')], db = [rule(5432, 'sg-0aeb')] } = {}) => ({
  'vpc-0c4a': { type: 'aws_vpc', attrs: { cidr_block: '10.0.0.0/16', tags: { Name: 'shop' } } },
  'subnet-0a11': { type: 'aws_subnet', attrs: { vpc_id: 'vpc-0c4a', cidr_block: '10.0.1.0/24', availability_zone: 'eu-west-1a', map_public_ip_on_launch: true, tags: { Name: 'public' } } },
  'subnet-0b22': { type: 'aws_subnet', attrs: { vpc_id: 'vpc-0c4a', cidr_block: '10.0.2.0/24', availability_zone: 'eu-west-1a', tags: { Name: 'private' } } },
  ...(online ? { 'igw-0e55': { type: 'aws_internet_gateway', attrs: { vpc_id: 'vpc-0c4a' } } } : {}),
  'rtb-0a11': { type: 'aws_route_table', attrs: { vpc_id: 'vpc-0c4a', tags: { Name: 'public' } }, routes: [{ cidr: '10.0.0.0/16', to: 'local' }, ...(online ? [{ cidr: '0.0.0.0/0', to: 'igw-0e55' }] : [])], subnets: ['subnet-0a11'] },
  'rtb-0b22': { type: 'aws_route_table', attrs: { vpc_id: 'vpc-0c4a', tags: { Name: 'private' } }, main: true, routes: [{ cidr: '10.0.0.0/16', to: 'local' }], subnets: ['subnet-0b22'] },
  'sg-0aeb': { type: 'aws_security_group', attrs: { name: 'web', description: 'Web servers', vpc_id: 'vpc-0c4a', ingress: web } },
  'sg-0db5': { type: 'aws_security_group', attrs: { name: 'database', description: 'Databases', vpc_id: 'vpc-0c4a', ingress: db } },
  'i-0a7e': { type: 'aws_instance', attrs: { ami: 'ami-0f1e2d3c', instance_type: 't3.small', subnet_id: 'subnet-0a11', vpc_security_group_ids: ['sg-0aeb'], tags: { Name: 'shop-web' } }, state: 'running', born: -1, pub: '203.0.113.10', priv: '10.0.1.10', app: { port: 80, body: '<h1>Drydock Shop</h1> 42 products from the database\n', db: 'shop-db' } },
  'shop-db': { type: 'aws_db_instance', attrs: { identifier: 'shop-db', engine: 'postgres', instance_class: 'db.t4g.micro', vpc_security_group_ids: ['sg-0db5'] }, subnet: 'subnet-0b22' },
});
export const dbSafe = (w) => sgAllows(w, ['sg-0db5'], 5432, { groups: ['sg-0aeb'] }) && !sgAllows(w, ['sg-0db5'], 5432, { ip: ANY });
export const shopUp = (w) => { const r = w.http('http://203.0.113.10'); return r.code === 200 && /42 products/.test(r.body); };
// Two web servers behind a load balancer, in two availability zones.
export const fleet = ({ load = 60, max = 2 } = {}) => ({
  'vpc-0f1e': { type: 'aws_vpc', attrs: { cidr_block: '10.1.0.0/16', tags: { Name: 'fleet' } } },
  'subnet-0fa1': { type: 'aws_subnet', attrs: { vpc_id: 'vpc-0f1e', cidr_block: '10.1.1.0/24', availability_zone: 'eu-west-1a', tags: { Name: 'zone-a' } } },
  'subnet-0fb2': { type: 'aws_subnet', attrs: { vpc_id: 'vpc-0f1e', cidr_block: '10.1.2.0/24', availability_zone: 'eu-west-1b', tags: { Name: 'zone-b' } } },
  'rtb-0f1e': { type: 'aws_route_table', attrs: { vpc_id: 'vpc-0f1e' }, main: true, routes: [{ cidr: '10.1.0.0/16', to: 'local' }], subnets: [] },
  'lb/web': { type: 'aws_lb', attrs: { name: 'web' }, dns: 'web-1234.eu-west-1.elb.amazonaws.com', target: 'tg/web' },
  'tg/web': { type: 'aws_lb_target_group', attrs: { name: 'web', port: 80, health_check_path: '/' } },
  'asg/web': { type: 'aws_autoscaling_group', attrs: { name: 'web', min: 2, max, desired: 2, subnets: ['subnet-0fa1', 'subnet-0fb2'], target_group: 'tg/web' }, load, template: { ami: 'ami-0f1e2d3c', instance_type: 't3.small', groups: [], app: { port: 80, body: '<h1>Drydock Shop</h1>', paths: ['/'] } } },
});
export const USER_DATA = '#!/bin/bash\ndnf install -y nginx\necho "<h1>Hello from the cloud</h1>" > /usr/share/nginx/html/index.html\nsystemctl enable --now nginx\n';

export const RECEIPT = `import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client();

export const handler = async (event) => {
  console.log(\`Order \${event.id} received\`);

  // The tax service needs four seconds to answer.
  await new Promise((done) => setTimeout(done, 4000));

  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET,
    Key: \`receipts/\${event.id}.txt\`,
    Body: \`Receipt for order \${event.id}: \${event.total} EUR\`,
  }));
  return { ok: true, order: event.id };
};
`;

const REPORTS = 'arn:aws:s3:::drydock-reports';
const site = (w) => all(w, 'aws_s3_bucket').find(([, b]) => Object.hasOwn(b.objects ?? {}, 'index.html'));
const web = (w) => all(w, 'aws_instance').filter(([, x]) => x.state !== 'terminated' && x.app && x.attrs.instance_type !== 'm5.4xlarge');
const grp = (w) => w.cloud['asg/web'];
const receipts = (w) => w.cloud['function/receipts'];
const GROUP_ID = "$(aws ec2 describe-security-groups --filters Name=group-name,Values=web --query 'SecurityGroups[0].GroupId' --output text)";

export const awsLabs = [
  {
    id: 'aws-iam', title: 'Give a robot exactly the access it needs', level: 'beginner', minutes: 12,
    intro: ['A small program called `report-bot` downloads the monthly report from S3. It has no permissions yet. A former contractor, on the other hand, still has far too many.', 'You are signed in as an administrator. Add `--profile report-bot` to a command to run it as the robot.'],
    world: () => ({ cwd: `${H}/cloud`, files: { [`${H}/cloud`]: null }, cloud: {
      'user/report-bot': { type: 'aws_iam_user', attrs: { name: 'report-bot' }, inline: {}, managed: [] },
      'user/old-contractor': { type: 'aws_iam_user', attrs: { name: 'old-contractor' }, inline: {}, managed: ['AdministratorAccess'] },
      'drydock-reports': { type: 'aws_s3_bucket', attrs: { bucket: 'drydock-reports' }, objects: { 'january.csv': obj('region,total\nnorth,1200\nsouth,900\n') } },
      'drydock-payroll': { type: 'aws_s3_bucket', attrs: { bucket: 'drydock-payroll' }, objects: { 'salaries.csv': obj('name,salary\n') } },
    } }),
    steps: [
      { do: 'Find out who you are, then list the users in this account.', hint: '`aws sts get-caller-identity` and `aws iam list-users`', solve: ['aws sts get-caller-identity', 'aws iam list-users'], check: (w) => w.saw(/user\/drydock/) && w.saw(/report-bot/), note: 'Always check which identity you are using before you change anything.' },
      { do: 'Try to print `s3://drydock-reports/january.csv` as `report-bot`. It will be refused. Read which action is missing.', hint: '`aws s3 cp s3://drydock-reports/january.csv - --profile report-bot`. The `-` prints the file instead of saving it.', solve: ['aws s3 cp s3://drydock-reports/january.csv - --profile report-bot'], check: (w) => w.saw(/report-bot is not authorized to perform: s3:GetObject/) || can(w, 'user/report-bot', 's3:GetObject', `${REPORTS}/january.csv`), note: 'The message names the user, the action and the resource. Those are the three things a policy needs.' },
      { do: 'Write a policy that allows only `s3:GetObject`, only in the bucket `drydock-reports`. Give it to `report-bot`, and print the report again.', hint: 'Run `edit policy.json`. `Resource` is `arn:aws:s3:::drydock-reports/*`, where `/*` means the files in it. Then `aws iam put-user-policy --user-name report-bot --policy-name read-reports --policy-document file://policy.json`.', solve: [{ edit: `${H}/cloud/policy.json`, content: policyFile('s3:GetObject', `${REPORTS}/*`) }, 'aws iam put-user-policy --user-name report-bot --policy-name read-reports --policy-document file://policy.json', 'aws s3 cp s3://drydock-reports/january.csv - --profile report-bot'], check: (w) => can(w, 'user/report-bot', 's3:GetObject', `${REPORTS}/january.csv`) && !can(w, 'user/report-bot', 's3:GetObject', 'arn:aws:s3:::drydock-payroll/salaries.csv') && !can(w, 'user/report-bot', 's3:DeleteObject', `${REPORTS}/january.csv`) && w.saw(/north,1200/), note: 'If someone steals this robot\'s key, they get the reports and nothing else. That is least privilege.' },
      { do: 'Look at what `old-contractor` may do. Replace it with read-only access.', hint: '`aws iam list-attached-user-policies --user-name old-contractor`, then `attach-user-policy` with `arn:aws:iam::aws:policy/ReadOnlyAccess` and `detach-user-policy` with `arn:aws:iam::aws:policy/AdministratorAccess`.', solve: ['aws iam list-attached-user-policies --user-name old-contractor', 'aws iam attach-user-policy --user-name old-contractor --policy-arn arn:aws:iam::aws:policy/ReadOnlyAccess', 'aws iam detach-user-policy --user-name old-contractor --policy-arn arn:aws:iam::aws:policy/AdministratorAccess'], check: (w) => !can(w, 'user/old-contractor', 'iam:CreateUser') && can(w, 'user/old-contractor', 'ec2:DescribeInstances'), note: 'Forgotten administrators are one of the most common ways into a cloud account. In a real company you would remove this user.' },
    ],
  },
  {
    id: 'aws-s3', title: 'Store files, and get them back after a mistake', level: 'beginner', minutes: 14,
    intro: ['The folder `~/site` contains a small website and a private report. You will store it in S3, protect it from accidents, and share one file safely.'],
    world: () => ({ cwd: `${H}/site`, files: { [`${H}/site/index.html`]: '<h1>Drydock, version 1</h1>\n', [`${H}/site/css/main.css`]: 'body { color: navy }\n', [`${H}/site/reports/q1.txt`]: 'Confidential: revenue rose 12 percent\n' } }),
    steps: [
      { do: 'Create a bucket and copy everything in `~/site` into it. Choose any name, for example `drydock-site-42`.', hint: '`aws s3 mb s3://drydock-site-42`, then `aws s3 sync . s3://drydock-site-42`', solve: ['aws s3 mb s3://drydock-site-42', 'aws s3 sync . s3://drydock-site-42', 'aws s3 ls s3://drydock-site-42 --recursive'], check: (w) => { const b = site(w); return !!b && s3Read(w, b[0], 'css/main.css') != null; }, note: 'In real life the name must be unique in the whole world, because it becomes part of a web address.' },
      { do: 'Turn on versioning. Then change `index.html` to version 2 and sync again.', hint: '`aws s3api put-bucket-versioning --bucket NAME --versioning-configuration Status=Enabled`, then `sed -i "s/version 1/version 2/" index.html`, then sync.', solve: ['aws s3api put-bucket-versioning --bucket drydock-site-42 --versioning-configuration Status=Enabled', 'sed -i "s/version 1/version 2/" index.html', 'aws s3 sync . s3://drydock-site-42'], check: (w) => { const b = site(w)?.[1]; return b?.versioning === 'Enabled' && b.objects['index.html'].length > 1; }, note: 'Sync uploaded only the changed file. The first version is still in the bucket, below the new one.' },
      { do: 'Now the accident: delete `index.html` from the bucket. Then find its delete marker, and remove the marker to get the file back.', hint: '`aws s3 rm s3://NAME/index.html`, then `aws s3api list-object-versions --bucket NAME`. Look under `DeleteMarkers`, not under `Versions`. Then `aws s3api delete-object --bucket NAME --key index.html --version-id ID` with the ID of the delete marker.', solve: ['aws s3 rm s3://drydock-site-42/index.html', 'aws s3api list-object-versions --bucket drydock-site-42', "aws s3api delete-object --bucket drydock-site-42 --key index.html --version-id $(aws s3api list-object-versions --bucket drydock-site-42 --query 'DeleteMarkers[0].VersionId' --output text)", 'aws s3 cp s3://drydock-site-42/index.html -'], check: (w) => w.saw(/delete: s3:.*index\.html|"DeleteMarker": true/) && w.saw(/DeleteMarkers|VersionId/) && s3Read(w, site(w)?.[0], 'index.html') != null, note: 'With versioning, a delete only adds a marker on top. Without it, the file would be gone for good.' },
      { do: 'Send `reports/q1.txt` to a partner who has no AWS account, without making the bucket public. Create a link that works for one hour, and open it with `curl`.', hint: '`aws s3 presign s3://NAME/reports/q1.txt --expires-in 3600`. Put the address in quotes, because it contains `&`.', solve: ['curl https://drydock-site-42.s3.eu-west-1.amazonaws.com/reports/q1.txt', 'curl "$(aws s3 presign s3://drydock-site-42/reports/q1.txt --expires-in 3600)"'], check: (w) => w.saw(/X-Amz-Signature|rose 12 percent/) && w.saw(/^Confidential: revenue rose 12 percent/m) && !isPublic(w, site(w)?.[0], 'reports/q1.txt'), note: 'The normal address answers "Access Denied". The signed one works until it expires, and only for this file.' },
    ],
  },
  {
    id: 'aws-ec2', title: 'Launch a web server in the cloud', level: 'beginner', minutes: 14,
    intro: ['You will rent a server, let it install its own web server, and open exactly the doors it needs.', 'The file `~/web/setup.sh` is ready. AWS runs it once, when the server starts for the first time.'],
    world: () => ({ cwd: `${H}/web`, files: { [`${H}/web/setup.sh`]: USER_DATA }, cloud: { ...DEFAULT_NET, 'i-0dead': { type: 'aws_instance', attrs: { ami: 'ami-0a1b2c3d', instance_type: 'm5.4xlarge', subnet_id: 'subnet-0d1a', vpc_security_group_ids: [], tags: { Name: 'load-test-2025' } }, state: 'running', born: -1, pub: '203.0.113.9', priv: '172.31.0.9' } } }),
    steps: [
      { do: 'Create a security group named `web`, and allow port 80 from everywhere.', hint: '`aws ec2 create-security-group --group-name web --description "Web servers"`. It prints a `GroupId`. Then `aws ec2 authorize-security-group-ingress --group-id sg-... --protocol tcp --port 80 --cidr 0.0.0.0/0`.', solve: ['aws ec2 create-security-group --group-name web --description "Web servers"', `aws ec2 authorize-security-group-ingress --group-id ${GROUP_ID} --protocol tcp --port 80 --cidr 0.0.0.0/0`, 'aws ec2 describe-security-groups'], check: (w) => all(w, 'aws_security_group').some(([id, x]) => x.attrs.name === 'web' && sgAllows(w, [id], 80, { ip: ANY })), note: 'A security group is a firewall around a server. Everything that is not allowed is dropped.' },
      { do: 'Launch one `t3.micro` server from the image `ami-0f1e2d3c`, with your security group and `setup.sh` as its user data. Name it `web`.', hint: '`aws ec2 run-instances --image-id ami-0f1e2d3c --instance-type t3.micro --security-group-ids sg-... --user-data file://setup.sh --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=web}]"`', solve: [`aws ec2 run-instances --image-id ami-0f1e2d3c --instance-type t3.micro --security-group-ids ${GROUP_ID} --user-data file://setup.sh --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=web}]"`], check: (w) => web(w).some(([, x]) => sgAllows(w, x.attrs.vpc_security_group_ids, 80, { ip: ANY })), note: 'From now on you pay for every second it runs.' },
      { do: 'Find its public IP address and open the page with `curl`.', hint: '`aws ec2 describe-instances` prints everything about every server. Look for `PublicIpAddress` of the server named `web`, or ask only for that: `aws ec2 describe-instances --filters Name=tag:Name,Values=web --query "Reservations[].Instances[].PublicIpAddress" --output text`. Then `curl http://ADDRESS`', solve: ['aws ec2 describe-instances', "curl http://$(aws ec2 describe-instances --filters Name=tag:Name,Values=web --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)"], check: (w) => w.saw(/^<h1>Hello from the cloud/), note: 'If this had timed out, you would check the security group first.' },
      { do: 'You also want to reach it with SSH, on port 22, but only from your own address. Find your address and allow exactly that one.', hint: '`curl https://checkip.amazonaws.com` shows your address. Use it with `/32`, which means this single address: `--port 22 --cidr ADDRESS/32`.', solve: ['curl https://checkip.amazonaws.com', `aws ec2 authorize-security-group-ingress --group-id ${GROUP_ID} --protocol tcp --port 22 --cidr ${MY_IP}/32`], check: (w) => web(w).some(([, x]) => sgAllows(w, x.attrs.vpc_security_group_ids, 22, { ip: MY_IP }) && !sgAllows(w, x.attrs.vpc_security_group_ids, 22, { ip: ANY })), note: 'An SSH port that is open to the world is attacked within minutes. Many teams do not open it at all, and use Session Manager instead.' },
      { do: 'There is a large forgotten server in this account. Find it and terminate it.', hint: 'Make a short list: `aws ec2 describe-instances --query "Reservations[].Instances[].[InstanceId,InstanceType,Tags[0].Value]" --output table`. Then `aws ec2 terminate-instances --instance-ids i-...`', solve: ['aws ec2 describe-instances --query "Reservations[].Instances[].[InstanceId,InstanceType,Tags[0].Value]" --output table', 'aws ec2 terminate-instances --instance-ids i-0dead'], check: (w) => (!w.cloud['i-0dead'] || w.cloud['i-0dead'].state === 'terminated') && web(w).some(([, x]) => x.state === 'running'), note: 'Forgotten servers are the classic surprise on a cloud bill. A `stopped` server still costs money for its disk. A terminated one is gone.' },
    ],
  },
  {
    id: 'aws-vpc', title: 'Connect a private network the right way', level: 'intermediate', minutes: 16,
    intro: ['The shop has its own network with a public and a private subnet. The web server `shop-web` has the public address 203.0.113.10, and still nobody can reach it. The database must never be reachable from the internet.'],
    world: () => ({ cloud: shopNet({ online: false, db: [] }) }),
    steps: [
      { do: 'Try to open the shop. Then look at the security groups and the route tables, and find out what is missing.', hint: '`curl http://203.0.113.10`, `aws ec2 describe-security-groups`, `aws ec2 describe-route-tables`', solve: ['curl http://203.0.113.10', 'aws ec2 describe-security-groups', 'aws ec2 describe-route-tables'], check: (w) => w.saw(/Timeout was reached/) && w.saw(/RouteTableId|rtb-0a11|GatewayId/), note: 'Port 80 is open, but the only route has the `GatewayId` `local`. Nothing leads from this network to the internet.' },
      { do: 'Create an internet gateway and attach it to the VPC `vpc-0c4a`.', hint: '`aws ec2 create-internet-gateway` prints an ID. Then `aws ec2 attach-internet-gateway --internet-gateway-id igw-... --vpc-id vpc-0c4a`', solve: ['aws ec2 create-internet-gateway', "aws ec2 attach-internet-gateway --vpc-id vpc-0c4a --internet-gateway-id $(aws ec2 describe-internet-gateways --query 'InternetGateways[0].InternetGatewayId' --output text)"], check: (w) => all(w, 'aws_internet_gateway').some(([, x]) => x.attrs.vpc_id === 'vpc-0c4a'), note: 'This is the gate. No road leads to it yet.' },
      { do: 'Send all other traffic of the public subnet to the gateway. Leave the private one as it is.', hint: 'The route table of the public subnet is `rtb-0a11`. `aws ec2 create-route --route-table-id rtb-0a11 --destination-cidr-block 0.0.0.0/0 --gateway-id igw-...`', solve: ["aws ec2 create-route --route-table-id rtb-0a11 --destination-cidr-block 0.0.0.0/0 --gateway-id $(aws ec2 describe-internet-gateways --filters Name=attachment.vpc-id,Values=vpc-0c4a --query 'InternetGateways[0].InternetGatewayId' --output text)", 'curl http://203.0.113.10'], check: (w) => isPublicSubnet(w, 'subnet-0a11') && !isPublicSubnet(w, 'subnet-0b22'), note: 'This route is the only thing that makes a subnet public. The name does not matter.' },
      { do: 'The shop answers now, but it cannot reach its database. Allow port 5432 in the group `database`, only for servers in the group `web`.', hint: 'Use the group as the source, not an address: `aws ec2 authorize-security-group-ingress --group-id sg-0db5 --protocol tcp --port 5432 --source-group sg-0aeb`', solve: ['aws ec2 authorize-security-group-ingress --group-id sg-0db5 --protocol tcp --port 5432 --source-group sg-0aeb', 'curl http://203.0.113.10'], check: (w) => dbSafe(w) && w.saw(/42 products/), note: 'With a group as the source, new web servers get access by themselves, and nobody else does.' },
    ],
  },
  {
    id: 'aws-scale', title: 'Survive a dead server and a busy day', level: 'intermediate', minutes: 14,
    intro: ['The shop runs on two servers behind a load balancer. An Auto Scaling group keeps them alive. Today there are many more visitors than usual.'],
    world: () => ({ cwd: `${H}/fleet`, files: { [`${H}/fleet`]: null }, cloud: fleet({ load: 240 }) }),
    steps: [
      { do: 'Find the address of the load balancer and open it twice with `curl`. Then check the health of its targets.', hint: 'The address is the `DNSName` in `aws elbv2 describe-load-balancers`. Then `curl http://ADDRESS`. The ARN is in `aws elbv2 describe-target-groups`. Then `aws elbv2 describe-target-health --target-group-arn ARN`', solve: ['aws elbv2 describe-load-balancers', 'curl http://web-1234.eu-west-1.elb.amazonaws.com', 'curl http://web-1234.eu-west-1.elb.amazonaws.com', "aws elbv2 describe-target-health --target-group-arn $(aws elbv2 describe-target-groups --query 'TargetGroups[0].TargetGroupArn' --output text)"], check: (w) => w.saw(/served by i-/) && w.saw(/\bhealthy\b/), note: 'The two answers came from different servers, in different buildings.' },
      { do: 'Terminate one of the two servers, as if it had died. Then see what the Auto Scaling group did.', hint: 'The health check listed the ID of each server. `aws ec2 terminate-instances --instance-ids i-...`, then `aws autoscaling describe-scaling-activities`, and read `Cause`.', solve: ["aws ec2 terminate-instances --instance-ids $(aws ec2 describe-instances --filters Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)", 'aws autoscaling describe-scaling-activities'], check: (w) => (grp(w).log ?? []).filter((a) => /^Launching/.test(a.what)).length > 2 && w.saw(/Launching a new EC2 instance/) && targets(w, 'tg/web').length >= 2, note: 'Nobody was woken up. The group saw one server too few and started another.' },
      { do: 'Look at the limits of the group, and at its CPU in CloudWatch. The CPU is at 100 percent, and the group is not allowed to grow. Raise its maximum to 6.', hint: '`MinSize`, `MaxSize` and `DesiredCapacity` are in `aws autoscaling describe-auto-scaling-groups`. The CPU: `aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUUtilization --dimensions Name=AutoScalingGroupName,Value=web --statistics Average --period 300 --start-time 2027-01-04T08:30:00Z --end-time 2027-01-04T12:00:00Z`. The clock here starts at 09:00 on 4 January 2027, see `date`. Then `aws autoscaling update-auto-scaling-group --auto-scaling-group-name web --max-size 6`', solve: ['aws autoscaling describe-auto-scaling-groups', 'aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUUtilization --dimensions Name=AutoScalingGroupName,Value=web --statistics Average --period 300 --start-time 2027-01-04T08:30:00Z --end-time 2027-01-04T12:00:00Z --output table', 'aws autoscaling update-auto-scaling-group --auto-scaling-group-name web --max-size 6'], check: (w) => grp(w).attrs.max === 6, note: 'The maximum protects your budget. It does not add servers by itself.' },
      { do: 'Let the group decide how many servers it needs: add a policy that keeps the average CPU at 50 percent.', hint: 'Run `edit target.json` and write `{ "TargetValue": 50, "PredefinedMetricSpecification": { "PredefinedMetricType": "ASGAverageCPUUtilization" } }`. Then `aws autoscaling put-scaling-policy --auto-scaling-group-name web --policy-name cpu --policy-type TargetTrackingScaling --target-tracking-configuration file://target.json`', solve: [{ edit: `${H}/fleet/target.json`, content: '{\n  "TargetValue": 50,\n  "PredefinedMetricSpecification": { "PredefinedMetricType": "ASGAverageCPUUtilization" }\n}\n' }, 'aws autoscaling put-scaling-policy --auto-scaling-group-name web --policy-name cpu --policy-type TargetTrackingScaling --target-tracking-configuration file://target.json', 'aws autoscaling describe-auto-scaling-groups --query "AutoScalingGroups[].[MinSize,DesiredCapacity,MaxSize]" --output text'], check: (w) => grp(w).policy === 50 && targets(w, 'tg/web').length === 5, note: 'It works like a thermostat. When the visitors leave, the group shrinks again and you stop paying.' },
    ],
  },
  {
    id: 'aws-lambda', title: 'Run code without a server', level: 'advanced', minutes: 18,
    intro: ['`~/receipts/index.mjs` writes a receipt to S3 for each order. Run it on Lambda. It will fail in two very common ways first.', 'The role `receipts-role` already exists. It may write logs, and nothing else.'],
    world: () => ({ cwd: `${H}/receipts`, files: { [`${H}/receipts/index.mjs`]: RECEIPT }, cloud: { 'drydock-receipts': { type: 'aws_s3_bucket', attrs: { bucket: 'drydock-receipts' }, objects: {} }, 'role/receipts-role': { type: 'aws_iam_role', attrs: { name: 'receipts-role' }, trust, inline: {}, managed: ['service-role/AWSLambdaBasicExecutionRole'] } } }),
    steps: [
      { do: 'Read the code. Pack it into `function.zip`, and create a function named `receipts` with the runtime `nodejs22.x`. Set the variable `BUCKET` to `drydock-receipts`.', hint: '`zip function.zip index.mjs`, then `aws lambda create-function --function-name receipts --runtime nodejs22.x --handler index.handler --role arn:aws:iam::000000000000:role/receipts-role --zip-file fileb://function.zip --environment "Variables={BUCKET=drydock-receipts}"`', solve: ['cat index.mjs', 'zip function.zip index.mjs', 'aws lambda create-function --function-name receipts --runtime nodejs22.x --handler index.handler --role arn:aws:iam::000000000000:role/receipts-role --zip-file fileb://function.zip --environment "Variables={BUCKET=drydock-receipts}"'], check: (w) => receipts(w)?.attrs.environment?.BUCKET === 'drydock-receipts', note: '`index.handler` means: the file `index`, and in it the function `handler`.' },
      { do: 'Call it with the order `{"id": 7, "total": 30}`. Then read its log to see why it failed.', hint: '`aws lambda invoke --function-name receipts --cli-binary-format raw-in-base64-out --payload \'{"id": 7, "total": 30}\' out.json`, then `aws logs tail /aws/lambda/receipts`', solve: ['aws lambda invoke --function-name receipts --cli-binary-format raw-in-base64-out --payload \'{"id": 7, "total": 30}\' out.json', 'aws logs tail /aws/lambda/receipts'], check: (w) => w.saw(/START RequestId[\s\S]*Task timed out after/) || receipts(w)?.attrs.timeout > 4, note: 'The default limit is 3 seconds, and the tax service needs 4.' },
      { do: 'Raise the time limit to 10 seconds and call it again. Read the log: now something else is wrong.', hint: '`aws lambda update-function-configuration --function-name receipts --timeout 10`', solve: ['aws lambda update-function-configuration --function-name receipts --timeout 10', 'aws lambda invoke --function-name receipts --cli-binary-format raw-in-base64-out --payload \'{"id": 7, "total": 30}\' out.json', 'aws logs tail /aws/lambda/receipts'], check: (w) => receipts(w)?.attrs.timeout > 4 && (w.saw(/AccessDenied[\s\S]*s3:PutObject/) || s3Read(w, 'drydock-receipts', 'receipts/7.txt') != null), note: 'A function has no rights of its own. It works with the rights of its role.' },
      { do: 'Allow the role to put files into `drydock-receipts`, and nothing more. Call the function again and look at the receipt.', hint: 'A policy with `s3:PutObject` on `arn:aws:s3:::drydock-receipts/*`, then `aws iam put-role-policy --role-name receipts-role --policy-name write-receipts --policy-document file://policy.json`', solve: [{ edit: `${H}/receipts/policy.json`, content: policyFile('s3:PutObject', 'arn:aws:s3:::drydock-receipts/*') }, 'aws iam put-role-policy --role-name receipts-role --policy-name write-receipts --policy-document file://policy.json', 'aws lambda invoke --function-name receipts --cli-binary-format raw-in-base64-out --payload \'{"id": 7, "total": 30}\' out.json', 'aws s3 cp s3://drydock-receipts/receipts/7.txt -'], check: (w) => /30 EUR/.test(s3Read(w, 'drydock-receipts', 'receipts/7.txt') ?? '') && !can(w, 'role/receipts-role', 's3:DeleteObject', 'arn:aws:s3:::drydock-receipts/receipts/7.txt'), note: 'It costs nothing while nobody orders, and it handles a thousand orders at once without any change.' },
    ],
  },
];

const FILES = 'arn:aws:s3:::drydock-shop-files';
export const awsIncidents = [
  {
    id: 'inc-aws-bucket', title: 'Invoices on the open internet', level: 'intermediate', minutes: 12, topic: 'AWS',
    pager: 'SEV-1. A customer opened another customer\'s invoice by changing a number in the address. The files are in the bucket `drydock-shop-files`. Close the leak. The logo of the shop is in the same bucket and has to stay visible.',
    world: () => ({ cwd: `${H}/cloud`, files: { [`${H}/cloud`]: null }, cloud: {
      'drydock-shop-files': { type: 'aws_s3_bucket', attrs: { bucket: 'drydock-shop-files' }, bpa: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: false, RestrictPublicBuckets: false }, policy: { Version: '2012-10-17', Statement: [{ Sid: 'Website', Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: `${FILES}/*` }] }, objects: { 'public/logo.svg': obj('<svg>shop</svg>\n'), 'invoices/1001.txt': obj('Invoice 1001: A. Rao, 240 EUR\n'), 'invoices/1002.txt': obj('Invoice 1002: J. Smith, 90 EUR\n') } },
      'role/shop-app': { type: 'aws_iam_role', attrs: { name: 'shop-app' }, trust, managed: [], inline: { files: allowDoc(['s3:GetObject', 's3:PutObject'], `${FILES}/*`) } },
    } }),
    goals: [
      { text: 'Invoices cannot be opened without permission', check: (w) => !isPublic(w, 'drydock-shop-files', 'invoices/1001.txt') },
      { text: 'The logo is still visible to everyone', check: (w) => w.http('https://drydock-shop-files.s3.eu-west-1.amazonaws.com/public/logo.svg').code === 200 },
      { text: 'The shop can still read and write invoices, and no invoice was lost', check: (w) => can(w, 'role/shop-app', 's3:GetObject', `${FILES}/invoices/1001.txt`) && can(w, 'role/shop-app', 's3:PutObject', `${FILES}/invoices/1003.txt`) && ['1001', '1002'].every((n) => s3Read(w, 'drydock-shop-files', `invoices/${n}.txt`) != null) },
    ],
    hints: ['Reproduce it as a stranger: `curl https://drydock-shop-files.s3.eu-west-1.amazonaws.com/invoices/1001.txt`', 'Something allows this for everyone: `aws s3api get-bucket-policy --bucket drydock-shop-files`. The policy is a text inside the JSON. `--query Policy --output text` prints it without the backslashes. Look at `Principal` and `Resource`.', 'The policy is right in one thing and too wide in another. Limit `Resource` to the folder `public/`.'],
    solve: ['curl https://drydock-shop-files.s3.eu-west-1.amazonaws.com/invoices/1001.txt', 'aws s3api get-bucket-policy --bucket drydock-shop-files --query Policy --output text', { edit: `${H}/cloud/policy.json`, content: policyFile('s3:GetObject', `${FILES}/public/*`, { Principal: '*' }) }, 'aws s3api put-bucket-policy --bucket drydock-shop-files --policy file://policy.json', 'curl https://drydock-shop-files.s3.eu-west-1.amazonaws.com/invoices/1001.txt'],
    debrief: 'Someone needed a public logo and opened the whole bucket. Keep public and private files in different buckets, so that Block Public Access can stay on for the private one. A real leak of personal data also has to be reported, often within 72 hours.',
  },
  {
    id: 'inc-aws-network', title: 'The shop vanished after a cleanup', level: 'advanced', minutes: 15, topic: 'AWS',
    pager: 'SEV-1. shop-web at 203.0.113.10 has been unreachable since a "network cleanup" at 08:30. The server itself is healthy. Someone has already tried to help by changing security groups. Bring the shop back, and leave nothing open that should be closed.',
    world: () => { const cloud = shopNet({ web: [rule(80, '10.0.0.0/16'), rule(22, '0.0.0.0/0')], db: [rule(5432, '0.0.0.0/0')] }); cloud['rtb-0a11'].routes.pop(); return { cloud }; },
    goals: [
      { text: 'The shop answers at http://203.0.113.10 with products from its database', check: shopUp },
      { text: 'Only the web servers can reach the database', check: dbSafe },
      { text: 'SSH is not open to the whole internet', check: (w) => !sgAllows(w, ['sg-0aeb'], 22, { ip: ANY }) },
      { text: 'The private subnet is still private', check: (w) => !isPublicSubnet(w, 'subnet-0b22') },
    ],
    hints: ['A timeout means that something drops the traffic. Follow the way of a request: gateway, route table, security group.', 'The public route table `rtb-0a11` lost its route to `igw-0e55`. Port 80 is now open only for addresses inside the network.', 'Then close what the helper opened: port 22 in `sg-0aeb`, and port 5432 in `sg-0db5`, which should accept only `sg-0aeb`.'],
    solve: ['curl http://203.0.113.10', 'aws ec2 describe-route-tables --route-table-ids rtb-0a11', 'aws ec2 describe-security-groups --group-ids sg-0aeb sg-0db5', 'aws ec2 create-route --route-table-id rtb-0a11 --destination-cidr-block 0.0.0.0/0 --gateway-id igw-0e55', 'aws ec2 authorize-security-group-ingress --group-id sg-0aeb --protocol tcp --port 80 --cidr 0.0.0.0/0', 'aws ec2 revoke-security-group-ingress --group-id sg-0aeb --protocol tcp --port 22 --cidr 0.0.0.0/0', 'aws ec2 authorize-security-group-ingress --group-id sg-0db5 --protocol tcp --port 5432 --source-group sg-0aeb', 'aws ec2 revoke-security-group-ingress --group-id sg-0db5 --protocol tcp --port 5432 --cidr 0.0.0.0/0', 'curl http://203.0.113.10'],
    debrief: 'The cleanup removed a route that looked unused. The panic afterwards opened two doors to the world. If this network were described in Terraform, one plan would have shown both changes, and one apply would have undone them.',
  },
];
