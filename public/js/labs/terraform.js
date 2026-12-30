// Terraform labs in which the learner writes the code, most of them from an empty file.
// shape: the pattern to follow, shown under the task. It never is the solution itself.
import { plan } from '../sim/terraform.js';

const D = '/home/dev/infra';
const main = `${D}/main.tf`;
const file = (w, name = 'main.tf') => w.fs.get(`${D}/${name}`)?.c ?? '';
const all = (w) => Object.keys(w.fs.nodes).filter((f) => f.startsWith(`${D}/`) && f.endsWith('.tf')).map((f) => w.fs.get(f).c).join('\n');
const tf = (w) => w.tf[D] ?? { state: [] };
const made = (w, type) => tf(w).state.filter((x) => x.type === type);
const settled = (w) => { try { return tf(w).state.length > 0 && plan(w, D).actions.length === 0; } catch { return false; } };
// The last plan or apply said there is nothing to do. Other commands may have followed it.
export const emptyPlan = (w) => /No changes\./.test(w.seen.findLast((s) => /No changes\.|^Plan: \d/m.test(s)) ?? '');
// Terraform has read the code without an error. A plan checks at least as much as validate does.
const CORRECT = /The configuration is valid|^Plan: \d/m;
const outs = (w) => tf(w).outputs ?? {};

const HEAD = `terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "eu-west-1"
}
`;
const PROVIDER = 'provider "aws" {\n  region = "eu-west-1"\n}\n';

// ---- tf-write ---------------------------------------------------------------------------------

const photos = (name, tags) => `${HEAD}
resource "aws_s3_bucket" "photos" {
  bucket = "${name}"${tags ? `

  tags = {
    Team = "web"
  }` : ''}
}
`;

// ---- tf-variables -----------------------------------------------------------------------------

const VAR = 'variable "env" {\n  type        = string\n  description = "Which environment this is"\n}\n';
const VAR_DEFAULT = VAR.replace('is"\n', 'is"\n  default     = "dev"\n');
const RULED = `variable "env" {
  type        = string
  description = "Which environment this is"

  validation {
    condition     = contains(["dev", "test", "prod"], var.env)
    error_message = "Use dev, test or prod."
  }
}
`;
const files = (tags) => `resource "aws_s3_bucket" "files" {
  bucket = "shop-files-\${var.env}"${tags ? '\n  tags   = local.tags' : ''}
}
`;

// ---- tf-fix -----------------------------------------------------------------------------------

const broken = (a, b, c, d, e, close) => `resource "aws_vpc" "main" {
  ${a} = "10.0.0.0/16"
}

resource "aws_subnet" "app" {
  vpc_id     = aws_vpc.${b}.id
  cidr_block = "${c}"
${close}
resource "aws_security_group" "web" {
  name   = "web"
  ${d}
}

output "network" {
  value = ${e}
}
`;
const BROKEN = [
  broken('cidr_blok', 'mian', '10.1.1.0/24', 'vpc_id = main', 'aws_vpc.main.id', ''),
  broken('cidr_blok', 'mian', '10.1.1.0/24', 'vpc_id = main', 'aws_vpc.main.id', '}\n'),
  broken('cidr_block', 'main', '10.1.1.0/24', 'vpc_id = aws_vpc.main.id', 'aws_vpc.main.id', '}\n'),
  broken('cidr_block', 'main', '10.0.1.0/24', 'vpc_id = aws_vpc.main.id', 'aws_vpc.main.id', '}\n'),
];

// ---- tf-network -------------------------------------------------------------------------------

const NET = [
  `resource "aws_vpc" "shop" {
  cidr_block = "10.0.0.0/16"
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.shop.id
  cidr_block              = "10.0.1.0/24"
  map_public_ip_on_launch = true
}
`,
  `resource "aws_internet_gateway" "gate" {
  vpc_id = aws_vpc.shop.id
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.shop.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.gate.id
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}
`,
  `resource "aws_security_group" "web" {
  name   = "web"
  vpc_id = aws_vpc.shop.id

  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
`,
  `resource "aws_instance" "web" {
  ami                    = "ami-0f1e2d3c"
  instance_type          = "t3.micro"
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.web.id]
  user_data              = file("install.sh")

  tags = {
    Name = "web"
  }
}

output "address" {
  value = aws_instance.web.public_ip
}
`,
];
const INSTALL = '#!/bin/bash\ndnf install -y nginx\necho "<h1>The shop is open</h1>" > /usr/share/nginx/html/index.html\nsystemctl enable --now nginx\n';
const net = (n) => [PROVIDER, ...NET.slice(0, n)].join('\n');
const open = (w) => { const ip = outs(w).address; return typeof ip === 'string' && w.http(`http://${ip}`).code === 200; };

// ---- tf-loops ---------------------------------------------------------------------------------

const LOOP = (staging, extra = '') => `${PROVIDER}
variable "buckets" {
  type = map(string)
  default = {
    images  = "web"
    reports = "finance"${staging ? '\n    backups = "platform"' : ''}
  }
}

resource "aws_s3_bucket" "shop" {
  for_each = var.buckets
  bucket   = "shop-\${each.key}"

  tags = {
    Team = each.value
  }
}
${extra}`;
const AUDIT = `
variable "audit" {
  type    = bool
  default = false
}

resource "aws_s3_bucket" "audit" {
  count  = var.audit ? 1 : 0
  bucket = "shop-audit"
}
`;
const OUT = `
output "names" {
  value = { for key, b in aws_s3_bucket.shop : key => b.bucket }
}
`;

export const writeLabs = [
  {
    id: 'tf-write', title: 'Write your first Terraform file', level: 'beginner', minutes: 18,
    intro: ['You start with an empty folder and end with a storage bucket that exists because you wrote it down. Every step shows the pattern to follow. You fill in the names.', 'Type `edit main.tf` in the terminal to open the file. **Save** brings you back to the terminal.'],
    world: () => ({ cwd: D, files: { [D]: null } }),
    steps: [
      { do: 'Create `main.tf`. Say which provider you need, `hashicorp/aws`, and which region to use, `eu-west-1`. Then run `terraform init`.', shape: 'terraform {\n  required_providers {\n    NAME = {\n      source  = "OWNER/NAME"\n      version = "~> 6.0"\n    }\n  }\n}\n\nprovider "NAME" {\n  region = "REGION"\n}', hint: 'NAME is `aws` in both places, OWNER is `hashicorp`, and REGION is `eu-west-1`. Copy the pattern into `edit main.tf` and replace the capitals.', solve: [{ edit: main, content: HEAD }, 'terraform init'], check: (w) => !!tf(w).init && /required_providers/.test(all(w)) && /provider\s+"aws"/.test(all(w)), note: 'Every `{` has a `}`. `init` has downloaded the plugin that knows how to talk to AWS.' },
      { do: 'Below that, add a bucket. Its type is `aws_s3_bucket`, call it `photos`, and give it the `bucket` name `ana-holiday-photos`. Then ask Terraform whether the file is correct.', shape: 'resource "TYPE" "NAME" {\n  ARGUMENT = "VALUE"\n}', hint: 'The argument is called `bucket`. Then run `terraform validate`. If it complains, it names the file and the line.', solve: [{ edit: main, content: photos('ana-holiday-photos') }, 'terraform validate'], check: (w) => /resource\s+"aws_s3_bucket"\s+"photos"/.test(all(w)) && w.saw(CORRECT), note: '`photos` is only a name inside your code. `ana-holiday-photos` is the name in AWS.' },
      { do: 'Create it: read the plan, and answer `yes`.', hint: '`terraform apply`, then type `yes`', solve: ['terraform apply', 'yes'], check: (w) => made(w, 'aws_s3_bucket').length === 1, note: 'The plan is long because it lists every setting of a bucket. You wrote one of them. `(known after apply)` means AWS decides it.' },
      { do: 'Add a tag `Team` with the value `web` to the bucket, and apply again.', shape: '  tags = {\n    KEY = "VALUE"\n  }', hint: 'The `tags` block goes inside the bucket, before its last `}`. Then `terraform apply`.', solve: [{ edit: main, content: photos('ana-holiday-photos', true) }, 'terraform apply -auto-approve'], check: (w) => made(w, 'aws_s3_bucket')[0]?.attrs.tags?.Team === 'web', note: 'This time the plan said `~ update in-place`. The bucket was changed, not made again.' },
      { do: 'Change the bucket name in the file to `ana-photos`, and only run a plan. What would happen to the bucket?', hint: 'Edit the line `bucket = ...`, save, and run `terraform plan`. Do not apply.', solve: [{ edit: main, content: photos('ana-photos', true) }, 'terraform plan'], check: (w) => w.saw(/aws_s3_bucket\.photos must be replaced/), note: '`must be replaced` means the old bucket is deleted, with everything in it. A bucket cannot be renamed. This is why you always read the plan.' },
      { do: 'You do not want that. Put the old name back, and check that the plan is empty.', hint: 'Write `ana-holiday-photos` again, then `terraform plan` must say `No changes`.', solve: [{ edit: main, content: photos('ana-holiday-photos', true) }, 'terraform plan'], check: (w) => settled(w) && made(w, 'aws_s3_bucket')[0]?.id === 'ana-holiday-photos' && emptyPlan(w), note: 'Nothing had happened yet, because a plan changes nothing.' },
      { do: 'Clean up: let Terraform delete everything it made.', hint: '`terraform destroy`, then `yes`', solve: ['terraform destroy', 'yes'], check: (w) => w.saw(/Destroy complete! Resources: 1 destroyed/) && !tf(w).state.length, note: 'You still have the file. One `terraform apply` brings the bucket back, exactly as it was.' },
    ],
  },
  {
    id: 'tf-variables', title: 'Variables, locals and outputs', level: 'beginner', minutes: 18,
    intro: ['The same code should work for a test environment and for the real one. What differs goes into **variables**. What repeats goes into **locals**. What others need to know goes into **outputs**.', 'Terraform reads every `.tf` file in the folder as one. The names `variables.tf` and `outputs.tf` are only a habit.'],
    world: () => ({ cwd: D, files: { [`${D}/provider.tf`]: PROVIDER, [main]: 'resource "aws_s3_bucket" "files" {\n  bucket = "shop-files-dev"\n}\n' } }),
    setup: (w) => { w.exec('terraform init'); w.seen = []; },
    steps: [
      { do: 'Create `variables.tf` with a variable `env`. It is a `string` and its default is `dev`.', shape: 'variable "NAME" {\n  type        = TYPE\n  description = "WHAT IT IS FOR"\n  default     = "VALUE"\n}', hint: '`edit variables.tf`. The type is written without quotes: `type = string`. Check it with `terraform validate`.', solve: [{ edit: `${D}/variables.tf`, content: VAR_DEFAULT }, 'terraform validate'], check: (w) => /variable\s+"env"/.test(all(w)) && /default\s*=\s*"dev"/.test(all(w)) && w.saw(CORRECT), note: 'A variable alone does nothing. Something has to use it.' },
      { do: 'Use it in `main.tf`, so that the bucket is called `shop-files-` and then the environment. Apply it.', shape: 'bucket = "TEXT-${var.NAME}"', hint: '`bucket = "shop-files-${var.env}"`. Inside quotes, `${ }` is replaced by the value.', solve: [{ edit: main, content: files() }, 'terraform apply -auto-approve'], check: (w) => /\bvar\.env\b/.test(all(w)) && made(w, 'aws_s3_bucket')[0]?.id === 'shop-files-dev', note: 'The bucket is `shop-files-dev`, because nobody gave another value.' },
      { do: 'See what would happen for `prod`, without changing a file. Only a plan.', hint: '`terraform plan -var env=prod`', solve: ['terraform plan -var env=prod'], check: (w) => w.saw(/"shop-files-dev" -> "shop-files-prod"/), note: 'In real projects each environment has its own state, so that prod is created next to dev instead of replacing it.' },
      { do: 'Values belong in a file. Remove the `default` line from the variable, and create `terraform.tfvars` with the value `dev`. The plan must be empty.', shape: 'NAME = "VALUE"', hint: '`terraform.tfvars` has one line: `env = "dev"`. Terraform loads this file by itself. Without it, it would ask you for the value.', solve: [{ edit: `${D}/variables.tf`, content: VAR }, { edit: `${D}/terraform.tfvars`, content: 'env = "dev"\n' }, 'terraform plan'], check: (w) => !/^\s*default\s*=/m.test(all(w)) && /env\s*=\s*"dev"/.test(file(w, 'terraform.tfvars')) && settled(w) && emptyPlan(w), note: 'Never put passwords in a `.tfvars` file that goes into Git.' },
      { do: 'Add a local value `tags` with `App` = `shop` and `Env` = the variable. Give it to the bucket, and apply.', shape: 'locals {\n  NAME = {\n    KEY = "VALUE"\n    KEY = var.NAME\n  }\n}', hint: 'Then write `tags = local.tags` in the bucket. The block is called `locals`, but you use it as `local.tags`.', solve: [{ edit: main, content: `locals {\n  tags = {\n    App = "shop"\n    Env = var.env\n  }\n}\n\n${files(true)}` }, 'terraform apply -auto-approve'], check: (w) => { const t = made(w, 'aws_s3_bucket')[0]?.attrs.tags; return t?.App === 'shop' && t.Env === 'dev' && /local\.tags/.test(all(w)); }, note: 'The next ten resources can all say `tags = local.tags`. You change it in one place.' },
      { do: 'Create `outputs.tf` with an output `bucket_name`, apply, and then print only that value.', shape: 'output "NAME" {\n  value = TYPE.NAME.ARGUMENT\n}', hint: '`value = aws_s3_bucket.files.bucket`, without quotes. After the apply: `terraform output -raw bucket_name`.', solve: [{ edit: `${D}/outputs.tf`, content: 'output "bucket_name" {\n  value = aws_s3_bucket.files.bucket\n}\n' }, 'terraform apply -auto-approve', 'terraform output -raw bucket_name'], check: (w) => outs(w).bucket_name === 'shop-files-dev' && w.saw(/^"?shop-files-dev"?\s*$/m), note: 'Scripts and pipelines read outputs, for example to know where to upload.' },
      { do: 'Somebody will type `prd`. Add a `validation` block to the variable that accepts only `dev`, `test` and `prod`. Prove it with `terraform plan -var env=prd`.', shape: '  validation {\n    condition     = contains(["ONE", "TWO"], var.NAME)\n    error_message = "WHAT TO DO INSTEAD."\n  }', hint: 'The block goes inside `variable "env" { }`. The plan must then fail with your own message.', solve: [{ edit: `${D}/variables.tf`, content: RULED }, 'terraform plan -var env=prd'], check: (w) => /validation\s*\{/.test(all(w)) && w.saw(/Invalid value for variable/) && settled(w), note: 'The mistake is caught before anything is created.' },
    ],
  },
  {
    id: 'tf-fix', title: 'Read the error, fix the file', level: 'beginner', minutes: 14,
    intro: ['A colleague left this code before a holiday, and it does not work. Errors are normal. The skill is to read them: **what** is wrong, in **which file and line**, and what Terraform suggests.', 'Terraform finds mistakes at three moments. First it reads the text, then it checks the names, and only at the end AWS checks the values. You will meet all three.'],
    world: () => ({ cwd: D, files: { [`${D}/provider.tf`]: PROVIDER, [main]: BROKEN[0] } }),
    steps: [
      { do: 'Run `terraform init`. It cannot even read the file. Find the missing character, fix only that, and run it again until it works.', hint: 'Count the brackets. The subnet block has a `{`, but its `}` is missing before the next `resource` line.', solve: ['terraform init', { edit: main, content: BROKEN[1] }, 'terraform init'], check: (w) => !!tf(w).init, note: 'The line in the error is where Terraform gave up. The mistake itself is often a little higher.' },
      { do: 'Now run `terraform validate`. It lists all wrong names at once. Fix them until it says `Success!`', hint: 'There are three: `cidr_blok`, `mian`, and `vpc_id = main`, which has to be a full reference: `aws_vpc.main.id`.', solve: ['terraform validate', { edit: main, content: BROKEN[2] }, 'terraform validate'], check: (w) => { try { plan(w, D); return w.saw(CORRECT); } catch { return false; } }, note: 'Look for `Did you mean`. For a reference, there are three parts: type, name, and what you want from it.' },
      { do: 'Apply it. The code is valid, but AWS still refuses one thing. Read why, fix the value, and apply again.', hint: 'The network is `10.0.0.0/16`, so everything inside it starts with `10.0.` The subnet says `10.1.1.0/24`.', solve: ['terraform apply -auto-approve', { edit: main, content: BROKEN[3] }, 'terraform apply -auto-approve'], check: (w) => made(w, 'aws_subnet').length === 1 && made(w, 'aws_security_group').length === 1 && settled(w), note: 'What was already created stayed in the state. The second apply only did the rest.' },
    ],
  },
  {
    id: 'tf-network', title: 'A network and a web server, from nothing', level: 'intermediate', minutes: 28,
    intro: ['This is what most cloud projects start with: a private network, a way out to the internet, a firewall, and a server in it. You write all of it, piece by piece, until a web page answers.', 'Each piece points to the one before with a **reference** such as `aws_vpc.shop.id`. That is how Terraform knows the order.'],
    world: () => ({ cwd: D, files: { [main]: PROVIDER, [`${D}/install.sh`]: INSTALL } }),
    setup: (w) => { w.exec('terraform init'); w.seen = []; },
    steps: [
      { do: 'Add a network `aws_vpc` named `shop` with the range `10.0.0.0/16`, and in it an `aws_subnet` named `public` with `10.0.1.0/24`. Servers in it should get a public address. Apply.', shape: 'resource "aws_vpc" "NAME" {\n  cidr_block = "RANGE"\n}\n\nresource "aws_subnet" "NAME" {\n  vpc_id                  = aws_vpc.NAME.id\n  cidr_block              = "SMALLER RANGE"\n  map_public_ip_on_launch = true\n}', hint: 'Keep the provider block at the top and add both below it. `vpc_id = aws_vpc.shop.id`, without quotes.', solve: [{ edit: main, content: net(1) }, 'terraform apply -auto-approve'], check: (w) => made(w, 'aws_vpc').length === 1 && made(w, 'aws_subnet')[0]?.attrs.vpc_id === made(w, 'aws_vpc')[0].id && made(w, 'aws_subnet')[0].attrs.map_public_ip_on_launch === true, note: 'The network was created first, because the subnet refers to it.' },
      { do: 'A network has no door by itself. Add an `aws_internet_gateway` named `gate`, a route table named `public` that sends `0.0.0.0/0` to it, and connect the table to the subnet. Apply.', shape: 'resource "aws_internet_gateway" "NAME" {\n  vpc_id = aws_vpc.NAME.id\n}\n\nresource "aws_route_table" "NAME" {\n  vpc_id = aws_vpc.NAME.id\n\n  route {\n    cidr_block = "WHERE TO"\n    gateway_id = aws_internet_gateway.NAME.id\n  }\n}\n\nresource "aws_route_table_association" "NAME" {\n  subnet_id      = aws_subnet.NAME.id\n  route_table_id = aws_route_table.NAME.id\n}', hint: 'Replace every NAME: `shop`, `gate`, and `public`. `0.0.0.0/0` means every address in the world.', solve: [{ edit: main, content: net(2) }, 'terraform apply -auto-approve'], check: (w) => made(w, 'aws_route_table_association').length === 1 && made(w, 'aws_route_table').some((t) => w.cloud[t.id]?.routes.some((r) => r.cidr === '0.0.0.0/0' && r.to === made(w, 'aws_internet_gateway')[0]?.id)), note: 'The third one is the piece that everybody forgets. Without it the subnet does not use your route table.' },
      { do: 'Add a firewall: an `aws_security_group` named `web` that lets everybody in on port 80, and lets everything out. Apply.', shape: 'resource "aws_security_group" "NAME" {\n  name   = "NAME"\n  vpc_id = aws_vpc.NAME.id\n\n  ingress {\n    from_port   = PORT\n    to_port     = PORT\n    protocol    = "tcp"\n    cidr_blocks = ["FROM WHERE"]\n  }\n\n  egress {\n    from_port   = 0\n    to_port     = 0\n    protocol    = "-1"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n}', hint: '`ingress` is what comes in, `egress` what goes out. The port is `80`, and `cidr_blocks` is a list, so it has square brackets: `["0.0.0.0/0"]`.', solve: [{ edit: main, content: net(3) }, 'terraform apply -auto-approve'], check: (w) => !!made(w, 'aws_security_group')[0]?.attrs.ingress?.some((r) => Number(r.from_port) <= 80 && Number(r.to_port) >= 80 && r.cidr_blocks?.includes('0.0.0.0/0')), note: 'Protocol `-1` means every protocol. Port 22 stays closed, because nobody needs it here.' },
      { do: 'Now the server: an `aws_instance` named `web` with the image `ami-0f1e2d3c` and the type `t3.micro`, in your subnet and behind your firewall. Give it `install.sh` as `user_data`. Add an output `address` with its public IP. Apply.', shape: 'resource "aws_instance" "NAME" {\n  ami                    = "IMAGE"\n  instance_type          = "TYPE"\n  subnet_id              = aws_subnet.NAME.id\n  vpc_security_group_ids = [aws_security_group.NAME.id]\n  user_data              = file("SCRIPT")\n}\n\noutput "NAME" {\n  value = aws_instance.NAME.public_ip\n}', hint: 'Read `install.sh` first with `cat install.sh`. It runs once, when the server starts for the first time. `file("install.sh")` puts its text there.', solve: ['cat install.sh', { edit: main, content: net(4) }, 'terraform apply -auto-approve'], check: (w) => made(w, 'aws_instance').length === 1 && typeof outs(w).address === 'string' && open(w), note: 'Read the order in the output: network, subnet, firewall, server. You never told Terraform the order. The references did.' },
      { do: 'Open the page: ask for the address, then send a request to it.', hint: '`curl http://$(terraform output -raw address)`', solve: ['terraform output', 'curl http://$(terraform output -raw address)'], check: (w) => open(w) && w.saw(/^<h1>The shop is open/m), note: 'If a page like this does not answer in real life, check the pieces in this order: gateway, route, association, firewall, server.' },
      { do: 'Servers cost money while they run. Remove everything.', hint: '`terraform destroy`, and answer `yes`', solve: ['terraform destroy', 'yes'], check: (w) => w.saw(/Destroy complete! Resources: 7 destroyed/) || (w.saw(/Destroy complete!/) && !tf(w).state.length), note: 'It went backwards, the server first and the network last.' },
    ],
  },
  {
    id: 'tf-loops', title: 'One block, many resources', level: 'intermediate', minutes: 18,
    intro: ['Three buckets do not need three blocks. With `for_each` one block makes one object for each entry of a map, and `each.key` and `each.value` are the current entry.', 'You will also switch a resource on and off with a condition, and build an output with a `for` expression.'],
    world: () => ({ cwd: D, files: { [main]: `${PROVIDER}\nresource "aws_s3_bucket" "images" {\n  bucket = "shop-images"\n\n  tags = {\n    Team = "web"\n  }\n}\n\nresource "aws_s3_bucket" "reports" {\n  bucket = "shop-reports"\n\n  tags = {\n    Team = "finance"\n  }\n}\n` } }),
    setup: (w) => { w.exec('terraform init'); w.seen = []; },
    steps: [
      { do: 'The two bucket blocks in `main.tf` are almost the same. Replace them with a variable `buckets`, a map from the name to the team, and one block `shop` that loops over it. Apply.', shape: 'variable "NAME" {\n  type = map(string)\n  default = {\n    KEY = "VALUE"\n    KEY = "VALUE"\n  }\n}\n\nresource "TYPE" "NAME" {\n  for_each = var.NAME\n  bucket   = "TEXT-${each.key}"\n\n  tags = {\n    Team = each.value\n  }\n}', hint: 'The map has `images = "web"` and `reports = "finance"`. The bucket is `"shop-${each.key}"`.', solve: ['cat main.tf', { edit: main, content: LOOP(false) }, 'terraform apply -auto-approve'], check: (w) => ['images', 'reports'].every((k) => tf(w).state.some((x) => x.addr === `aws_s3_bucket.shop["${k}"]` && x.id === `shop-${k}`)) && !!made(w, 'aws_s3_bucket').find((x) => x.id === 'shop-reports')?.attrs.tags?.Team, note: 'Nothing had been applied before, so nothing was replaced. With buckets that already exist, you would need `moved` blocks. That is another lab.' },
      { do: 'The platform team needs a bucket `backups`. Add one line, and look at the plan before you apply it.', hint: 'One more entry in the map: `backups = "platform"`. The plan should say `1 to add`.', solve: [{ edit: main, content: LOOP(true) }, 'terraform plan', 'terraform apply -auto-approve'], check: (w) => w.saw(/Plan: 1 to add, 0 to change, 0 to destroy/) && tf(w).state.some((x) => x.addr === 'aws_s3_bucket.shop["backups"]'), note: 'One line, one new bucket, and the other two were not touched.' },
      { do: 'Only some environments need a bucket for audit logs. Add a variable `audit` of type `bool`, `false` by default, and a bucket `shop-audit` that only exists when it is `true`. Prove both cases with a plan.', shape: 'resource "TYPE" "NAME" {\n  count = var.NAME ? 1 : 0\n  ...\n}', hint: '`CONDITION ? 1 : 0` means one if it is true, none if not. Check with `terraform plan`, then `terraform plan -var audit=true`.', solve: [{ edit: main, content: LOOP(true, AUDIT) }, 'terraform plan', 'terraform plan -var audit=true'], check: (w) => /\bvar\.audit\b/.test(all(w)) && settled(w) && w.seen.some((s) => /will be created/.test(s) && /"shop-audit"/.test(s)), note: 'This is the usual way to make something optional.' },
      { do: 'Add an output `names` that shows, for each key of the map, the full name of the bucket. Apply, and print it.', shape: 'output "NAME" {\n  value = { for KEY, ITEM in TYPE.NAME : KEY => ITEM.ARGUMENT }\n}', hint: '`value = { for key, b in aws_s3_bucket.shop : key => b.bucket }`. Then `terraform output names`.', solve: [{ edit: main, content: LOOP(true, AUDIT + OUT) }, 'terraform apply -auto-approve', 'terraform output names'], check: (w) => outs(w).names?.images === 'shop-images' && outs(w).names?.backups === 'shop-backups' && w.saw(/"images"\s*[=:]\s*"shop-images"/), note: 'Read it like a sentence: for each key and bucket, give me the key and the name of the bucket.' },
    ],
  },
];
