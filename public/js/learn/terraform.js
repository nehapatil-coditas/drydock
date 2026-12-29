// Lessons about writing Terraform code. files is what already lies in the folder when the lesson starts.
import { t } from './foundations.js';
const quiz = (q, a, right, why) => ({ q, a, right, why });

const DIR = '/home/dev/infra';
const PROVIDER = 'provider "aws" {\n  region = "eu-west-1"\n}\n';
const bucket = (name, line = `bucket = "${name}"`) => `${PROVIDER}\nresource "aws_s3_bucket" "books" {\n  ${line}\n}\n`;

export const writing = [
  {
    id: 'tf-write', title: 'How to write a Terraform file', minutes: 9, view: 'terraform', before: ['cd ~/infra'], files: { [`${DIR}/main.tf`]: bucket('city-library-books') },
    goal: 'Know the parts of a .tf file, and how to find out what you may write in it.',
    parts: [
      { h: 'Everything is a block', p: ['A Terraform file is a list of **blocks**. A block starts with a word that says what it is, then has names in quotes, and then its content in curly brackets. Inside are **arguments**: a name, an equals sign, a value.'], tries: [t('cat main.tf', 'Two blocks: one `provider`, one `resource`.', /resource "aws_s3_bucket" "books"/)], table: [['resource', 'the kind of block: a thing that should exist'], ['"aws_s3_bucket"', 'the type, from the list of the provider'], ['"books"', 'your own name for it, only used in the code'], ['bucket = "city-library-books"', 'an argument: the name it gets in AWS']] },
      { h: 'How to write values', p: ['Text needs double quotes. Numbers and `true` or `false` do not. Square brackets make a list, and curly brackets make a map. A name of something else in the code is **never** in quotes.'], table: [['"eu-west-1"', 'text'], ['80', 'a number'], ['true', 'yes or no'], ['["a", "b"]', 'a list'], ['{ Team = "web" }', 'a map: names with values'], ['aws_vpc.main.id', 'a value of another block. No quotes!'], ['# a comment', 'for people, Terraform skips it']] },
      { h: 'Where do I find the names?', p: ['Nobody knows them by heart. Open **registry.terraform.io**, choose the provider and search for the type. Each page starts with an example you can copy, followed by **Argument Reference**, which is what you may write, and **Attribute Reference**, which is what you can read from it afterwards.', 'Most arguments are optional. The page says which are required.'] },
      { h: 'Four commands while you write', p: ['Write a little, check it, then write some more. Do not write fifty lines before the first check.'], tries: [t('terraform init', 'Gets the provider. Once per folder, and again when you add another provider.', /successfully initialized/), t('terraform validate', 'Are all words correct? This works without an account.', /The configuration is valid/), t('sed -i "s/  bucket = /bucket=/" main.tf', 'Now make it ugly on purpose: this removes the spaces.', null), t('terraform fmt', 'Puts the spaces back and prints the names of the files it has changed.', /main\.tf/), t('terraform plan', 'What would happen? `+ create`, and `1 to add`.', /1 to add/)] },
      { h: 'What a change does', p: ['Some values can be changed while the thing exists. Others cannot: a bucket has its name for life. The plan tells you which case it is.'], tries: [t('terraform apply -auto-approve', 'Creates the bucket.', /1 added/), t('sed -i "s/city-library-books/town-library-books/" main.tf', 'Gives it another name in the code.', null), t('terraform plan', '`must be replaced`: delete the old one, with everything in it, and create another one.', /must be replaced/)], table: [['+', 'create'], ['~', 'change it, it stays the same object'], ['-/+', 'delete it and make a new one'], ['-', 'delete']] },
    ],
    slip: 'Putting a reference in quotes. `"aws_vpc.main.id"` is just a text. Without quotes it is the ID of the network.',
    quiz: [quiz('What is `books` in `resource "aws_s3_bucket" "books"`?', ['The name of the bucket in AWS', 'Your name for it inside the code', 'The type'], 1, 'The name in AWS is the argument `bucket`.'), quiz('Which line is correct?', ['vpc_id = "aws_vpc.main.id"', 'vpc_id = aws_vpc.main.id', 'vpc_id: aws_vpc.main.id'], 1, 'An equals sign, and no quotes around a reference.')],
  },
  {
    id: 'tf-variables', title: 'Variables, locals and outputs', minutes: 9, view: 'terraform', before: ['cd ~/infra', 'terraform init'],
    files: { [`${DIR}/main.tf`]: bucket('', 'bucket = "library-${var.city}"\n  tags   = local.tags').replace('\nresource', '\nlocals {\n  tags = {\n    City = var.city\n    App  = "library"\n  }\n}\n\nresource'), [`${DIR}/variables.tf`]: 'variable "city" {\n  type    = string\n  default = "oslo"\n\n  validation {\n    condition     = length(var.city) >= 3\n    error_message = "Write the full name of the city."\n  }\n}\n', [`${DIR}/outputs.tf`]: 'output "bucket" {\n  value = aws_s3_bucket.books.bucket\n}\n' },
    goal: 'Write code once, and use it for several environments.',
    parts: [
      { h: 'In, between, out', p: ['Think of a machine. Values go in at the front, something is worked out inside, and a result comes out at the back.'], flow: [['variable', 'goes in: var.city'], ['locals', 'worked out: local.tags'], ['resource', 'uses both'], ['output', 'comes out']] },
      { h: 'A value that can change', p: ['A **variable** is a value that somebody gives from outside. In the code you write `var.` and its name. Inside a text you need `${ }` around it.'], tries: [t('cat variables.tf', 'A type, a default, and a rule. We come to the rule later.', /variable "city"/), t('cat main.tf', 'Here it is used: `"library-${var.city}"`.', /var\.city/), t('terraform plan', 'Nobody gave a value, so the default `oslo` is used.', /library-oslo/), t('terraform plan -var city=bergen', 'The same code, another bucket.', /library-bergen/)] },
      { h: 'Where the value comes from', p: ['Terraform looks in several places. The later ones in this list win.'], table: [['default', 'in the variable block'], ['TF_VAR_city', 'an environment variable, typical in pipelines'], ['terraform.tfvars', 'a file, loaded by itself'], ['-var-file=prod.tfvars', 'another file, that you name'], ['-var city=bergen', 'directly in the command']], tries: [t('echo \'city = "tromso"\' > terraform.tfvars', 'A file with the value.', null), t('terraform plan', 'It is used without any option.', /library-tromso/)] },
      { h: 'A name for something you repeat', p: ['**Locals** are values that you work out inside the code. The block is called `locals`, with an s. You use one as `local.tags`, without it.'], code: 'locals {\n  tags = {\n    City = var.city\n    App  = "library"\n  }\n}\n\nresource "aws_s3_bucket" "books" {\n  bucket = "library-${var.city}"\n  tags   = local.tags\n}' },
      { h: 'What others need to know', p: ['An **output** prints a value after the apply: an address, a name, an ID. `-raw` prints it without quotes, so that a script can use it.'], tries: [t('terraform apply -auto-approve', 'Look at the last lines.', /Outputs:/), t('terraform output -raw bucket', 'Only the value.', /library-tromso/)] },
      { h: 'Stop mistakes early', p: ['A `validation` block has a condition and a message. If the condition is not true, nothing is planned.'], tries: [t('terraform plan -var city=xx', 'Two letters are not a city. The message is the one from the code.', /Write the full name of the city/, true)] },
    ],
    slip: 'Forgetting `${ }` inside quotes. `"library-var.city"` creates something that is really called that.',
    quiz: [quiz('How do you use the variable `city` inside a text?', ['"library-var.city"', '"library-${var.city}"', '"library-$city"'], 1, 'Terraform replaces what is inside `${ }`.'), quiz('A value is in `terraform.tfvars` and you also pass `-var`. Which one wins?', ['The file', 'The option in the command', 'Terraform asks you'], 1, 'The command line comes last, and the last one wins.')],
  },
  {
    id: 'tf-fix', title: 'How to read a Terraform error', minutes: 7, view: 'terraform', before: ['cd ~/infra', 'terraform init'],
    files: { [`${DIR}/main.tf`]: bucket('x') },
    goal: 'Find the mistake from the message, instead of guessing.',
    parts: [
      { h: 'The four parts of a message', p: ['Every error is built the same way. Read it slowly, from top to bottom.'], table: [['Error: ...', 'what kind of problem it is'], ['on main.tf line 6', 'the file and the line'], ['6:   buket = "x"', 'the line itself'], ['the text below', 'the reason, often with a suggestion']] },
      { h: 'First moment: reading', p: ['A missing bracket or quote means Terraform cannot understand the file at all. Then even `init` fails.'], tries: [t('sed -i "s/bucket = \\"x\\"/bucket = \\"x/" main.tf', 'Removes a closing quote.', null), t('terraform validate', 'It names the line. For a missing `}` the real mistake is often a few lines **above** the one in the message.', /Invalid multi-line string/, true), t('sed -i "s/bucket = \\"x/bucket = \\"x\\"/" main.tf', 'Puts it back.', null)] },
      { h: 'Second moment: names', p: ['The text can be read, but a word does not exist. `validate` finds all of these at once, and you need no account for it.'], tries: [t('sed -i "s/bucket =/buket =/" main.tf', 'A typing mistake.', null), t('terraform validate', 'Look for **Did you mean**.', /Did you mean\s+"bucket"/, true)] },
      { h: 'Third moment: the cloud says no', p: ['All words are right, but the value is not. Only AWS knows that, so you see it during `apply`. What was created before the error **stays**, and the next apply continues from there.'], tries: [t('sed -i "s/buket = \\"x\\"/bucket = \\"My Books\\"/" main.tf', 'A bucket name may not have capitals or spaces.', null), t('terraform validate', 'Terraform sees nothing wrong.', /The configuration is valid/), t('terraform apply -auto-approve', 'But this fails.', /only lowercase/, true)] },
    ],
    slip: 'Changing three things at once. Fix the first error, run it again, and see which ones are left.',
    quiz: [quiz('`terraform validate` says `Success!`. Will the apply work?', ['Yes, always', 'Not always: AWS can still refuse a value', 'Only for buckets'], 1, 'Validate checks the words, not what the cloud allows.'), quiz('An apply fails halfway. What happened to what it had already created?', ['It is deleted', 'It stays, and Terraform remembers it', 'It is created twice next time'], 1, 'It is in the state. Fix the mistake and apply again.')],
  },
  {
    id: 'tf-network', title: 'A network in code', minutes: 10, view: 'terraform', before: ['cd ~/infra', 'terraform init'],
    files: { [`${DIR}/main.tf`]: `${PROVIDER}
resource "aws_vpc" "town" {
  cidr_block = "10.5.0.0/16"
}

resource "aws_subnet" "street" {
  vpc_id                  = aws_vpc.town.id
  cidr_block              = "10.5.1.0/24"
  map_public_ip_on_launch = true
}
` },
    goal: 'See how references connect many small resources into one system.',
    parts: [
      { h: 'Seven pieces for one web page', p: ['On the AWS website a wizard does this for you. In code you write each piece. That is more work once, and none the second time.'], table: [['aws_vpc', 'the network: a town with a wall'], ['aws_subnet', 'a street in it'], ['aws_internet_gateway', 'the gate in the wall'], ['aws_route_table', 'the road signs: everything else goes to the gate'], ['aws_route_table_association', 'puts the signs up in this street'], ['aws_security_group', 'the guard at the door of the house'], ['aws_instance', 'the house: your server']] },
      { h: 'A reference is a line between two pieces', p: ['`vpc_id = aws_vpc.town.id` means: the ID of that network, whatever it will be. You cannot know it, because AWS makes it up. Terraform waits for the network, and then fills it in.'], tries: [t('cat main.tf', 'The subnet points to the network.', /aws_vpc\.town\.id/), t('terraform plan', '`vpc_id` is `(known after apply)`.', /vpc_id\s+= \(known after apply\)/), t('terraform apply -auto-approve', 'Look at the order: first `town`, then `street`.', /aws_vpc\.town: Creation complete[\s\S]*aws_subnet\.street: Creating/)] },
      { h: 'Ranges', p: ['`10.5.0.0/16` means: the first two numbers are fixed, the rest is yours. That is 65,536 addresses. `/24` fixes three numbers, which leaves 256. A subnet must lie inside its network.'], table: [['10.5.0.0/16', '10.5.anything.anything'], ['10.5.1.0/24', '10.5.1.anything'], ['0.0.0.0/0', 'every address in the world'], ['203.0.113.7/32', 'exactly one address']] },
      { h: 'Blocks inside blocks', p: ['A firewall has rules. Each rule is a block inside the resource, and you can write several. `ingress` is for what comes in.'], code: 'resource "aws_security_group" "door" {\n  name   = "door"\n  vpc_id = aws_vpc.town.id\n\n  ingress {\n    from_port   = 443\n    to_port     = 443\n    protocol    = "tcp"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n}' },
      { h: 'A script for the first start', p: ['A new server is empty. `user_data` is a script that runs once, when it starts for the first time. `file("install.sh")` reads the script from a file next to your code, so that you do not have to put it in the middle of it.'], tries: [t('terraform state list', 'What Terraform looks after now. In the lab this list grows to seven.', /aws_subnet\.street/)] },
    ],
    slip: 'Forgetting the association. The route table exists, everything looks right, and the server still cannot be reached.',
    quiz: [quiz('How does Terraform know that the network must be created before the subnet?', ['From the order in the file', 'From the reference in the subnet', 'You number them'], 1, 'The order in the file does not matter at all.'), quiz('Which range is inside `10.5.0.0/16`?', ['10.6.1.0/24', '10.5.20.0/24', '0.0.0.0/0'], 1, 'It must start with 10.5.')],
  },
  {
    id: 'tf-loops', title: 'Loops and conditions', minutes: 9, view: 'terraform', before: ['cd ~/infra', 'terraform init'],
    files: { [`${DIR}/main.tf`]: `${PROVIDER}
variable "rooms" {
  type = map(string)
  default = {
    kitchen = "red"
    garden  = "green"
  }
}

variable "attic" {
  type    = bool
  default = false
}

resource "aws_s3_bucket" "room" {
  for_each = var.rooms
  bucket   = "house-\${each.key}"

  tags = {
    Color = each.value
  }
}

resource "aws_s3_bucket" "attic" {
  count  = var.attic ? 1 : 0
  bucket = "house-attic"
}

output "rooms" {
  value = [for key, r in aws_s3_bucket.room : upper(key)]
}
` },
    goal: 'Make several resources from one block, and switch one on or off.',
    parts: [
      { h: 'for_each goes through a map', p: ['With `for_each`, Terraform repeats the block for each entry. `each.key` is the name of the current entry, and `each.value` is what stands behind it.'], tries: [t('cat main.tf', 'Look at the block `room`.', /each\.key/), t('terraform apply -auto-approve', 'One block, two buckets.', /2 added/), t('terraform state list', 'The key is part of the address.', /room\["garden"\]/)], flow: [['kitchen = "red"', 'entry 1'], ['room["kitchen"]', 'bucket 1'], ['garden = "green"', 'entry 2'], ['room["garden"]', 'bucket 2']] },
      { h: 'A list is not enough', p: ['`for_each` needs names that never repeat. A map has them. If you only have a list, make a set of it: `for_each = toset(["a", "b"])`. Then `each.key` and `each.value` are the same.'] },
      { h: 'A condition', p: ['`CONDITION ? A : B` means: if it is true take A, otherwise B. With `count` this turns a whole resource on or off, because `count = 0` means none.'], tries: [t('terraform plan', '`attic` is `false`, so nothing is missing.', /No changes/), t('terraform plan -var attic=true', 'Now one more is wanted. With `count`, the address has a number.', /attic\[0\] will be created/)] },
      { h: 'A loop inside a value', p: ['A `for` expression makes a new list or map from an old one. Square brackets give a list, curly brackets give a map.'], code: '[for key, r in aws_s3_bucket.room : upper(key)]\n\n{ for key, r in aws_s3_bucket.room : key => r.bucket }', tries: [t('terraform output rooms', 'The result of the first one.', /"GARDEN"/)] },
    ],
    slip: 'Using `count` for a list of names. Remove the first one, and all others move up a number and are replaced. Take `for_each`.',
    quiz: [quiz('`for_each = { a = "x", b = "y" }`. What is `each.value` for the second one?', ['b', 'y', '2'], 1, '`b` is the key, `y` is the value.'), quiz('How many are created with `count = var.on ? 1 : 0` if `on` is false?', ['None', 'One', 'Terraform reports an error'], 0, 'The part after the colon is used, which is 0.')],
  },
];
