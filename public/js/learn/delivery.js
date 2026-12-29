import { t } from './foundations.js';
const quiz = (q, a, right, why) => ({ q, a, right, why });

export const cicd = [
  {
    id: 'ci-first', title: 'What a pipeline is', minutes: 8, view: 'cicd', before: ['cd ~/app'],
    goal: 'Read a workflow file and follow a run from push to result.',
    parts: [
      { h: 'A machine that never forgets', p: ['Before a change goes live, someone should install it from scratch, run the tests and check the style. People forget, especially on a Friday. **Continuous integration**, or CI, lets a machine do it on every push. The list of steps is called a **pipeline**.'], flow: [['git push', 'you'], ['Fresh machine', 'starts empty'], ['Get the code', 'checkout'], ['Install', 'npm ci'], ['Test', 'npm test']] },
      { h: 'The tests come first', p: ['A pipeline only runs commands you could run yourself. A **test** is a small program that checks another: "do two items of 5 cost 10?" If the answer is wrong, it fails.'], tries: [t('npm ci', 'Installs exactly the libraries that `package-lock.json` lists.', /added|audited/), t('npm test', 'All tests pass.', /pass/)] },
      { h: 'The workflow file', p: ['GitHub Actions reads files from `.github/workflows/`. A **workflow** has **jobs**, and a job has **steps**. `on` says when it starts.'], table: [['on: push', 'run when someone pushes'], ['runs-on', 'which kind of machine'], ['uses', 'a ready-made step from someone else'], ['run', 'an ordinary command']], tries: [t('cat .github/workflows/ci.yml', 'Read it from top to bottom. The first step, `actions/checkout`, fetches your code.', /checkout/)] },
      { h: 'Watch it run', p: ['Each job gets a new, empty machine. It does not even have your code until a step fetches it.'], tries: [t('git commit --allow-empty -m "Start the pipeline"', 'A commit without changes, only to have something to push.', /Start the pipeline/), t('git push', 'The push starts the workflow. Look at the diagram.', /main/), t('gh run list', '`gh` is GitHub’s command line tool. The run is listed with its result.', /success/), t('gh run view', 'Every job and step of the latest run.', /npm test/)] },
    ],
    slip: 'Reading only "failed". Open the log of the failed step: `gh run view --log-failed` shows just that part.',
    quiz: [quiz('Why does a job need a checkout step?', ['The machine starts empty, without your code', 'To delete old code', 'To log in'], 0, 'Every job starts on a clean machine.'), quiz('What starts a workflow with `on: push`?', ['A person clicks a button', 'Any push to the repository', 'The clock'], 1, 'Other triggers exist, such as `pull_request` and `schedule`.')],
  },
  {
    id: 'ci-gate', title: 'Pull requests and gates', minutes: 7, view: 'cicd', before: ['cd ~/app', "sed -i 's/on: .*/on: [push, pull_request]/' .github/workflows/ci.yml", 'git commit -am "Check pull requests"', 'git push'],
    goal: 'Understand how a team keeps broken code out of `main`.',
    parts: [
      { h: 'Do not push to main', p: ['`main` is what gets released, so it should always work. Instead of pushing to it, you push a branch and open a **pull request**: "please take in these changes". Others can read and comment on them, and the pipeline checks them.'], flow: [['Branch', 'your work'], ['Pull request', 'review and checks'], ['Green', 'all checks pass'], ['Merge', 'into main']] },
      { h: 'A gate, not a report', p: ['If people may merge although the checks failed, sooner or later they will. **Branch protection** makes the checks a gate: no green run, no merge. It applies to everyone, also to the boss on a Friday.'] },
      { h: 'Go through it once', p: ['Here is the whole way with a harmless change.'], tries: [t('git switch -c add-note', 'A branch for the work.', /add-note/), t('echo "A note" > NOTE.md', 'The change.', null), t('git add NOTE.md', 'Staged.', null), t('git commit -m "Add a note"', 'Recorded.', /Add a note/), t('npm ci && npm run lint', 'Before you push, run the same checks on your own computer. This one looks at the style of the code.', /./), t('git push -u origin add-note', '`-u` connects your branch with the one on the remote. You need it only the first time.', /add-note/), t('gh pr create --title "Add a note"', 'Opens the pull request.', /pull/), t('gh pr checks', 'What the pipeline says about it.', /pass|success/), t('gh pr merge', 'Green, so the merge is allowed.', /[Mm]erged/)] },
      { h: 'When it is red', p: ['Fix the problem on the **same branch** and push again. The pull request updates itself and the checks start again. Run the same commands locally first, such as `npm run lint` and `npm test`. That is faster than waiting for the pipeline.'], table: [['lint', 'checks the style and finds likely mistakes, without running the program'], ['test', 'runs the program and compares results']] },
    ],
    slip: 'Changing the test so that it passes. First ask whether the test is right. It often is.',
    quiz: [quiz('The checks on your pull request fail. What do you do?', ['Open a new pull request', 'Fix it on the same branch and push', 'Merge anyway'], 1, 'The pull request follows its branch.'), quiz('What does branch protection do?', ['It refuses a merge until the checks pass', 'It encrypts the branch', 'It makes backups'], 0, 'A rule the machine enforces does not depend on good intentions.')],
  },
  {
    id: 'cd-deploy', title: 'From a tested commit to a running app', minutes: 8, view: 'cicd', before: ['cd ~/app'],
    goal: 'Understand build once, tag by commit, and deploy automatically.',
    parts: [
      { h: 'The second half', p: ['CI answers "is this change good?" **Continuous delivery**, or CD, takes the good change to the users, with the same steps each time.'], flow: [['test', 'is it good?'], ['build', 'make one image'], ['registry', 'store it'], ['deploy', 'tell Kubernetes']] },
      { h: 'Jobs that wait for each other', p: ['Jobs run at the same time unless you say otherwise. `needs` makes a job wait, and it is skipped if the earlier one failed. So nothing is deployed that did not pass its tests.'], code: 'jobs:\n  test: ...\n  build:\n    needs: test\n  deploy:\n    needs: build' },
      { h: 'Name images by commit', p: ['An image is stored in a **registry**, a library of images. If you call each one `latest`, nobody knows what is running. Use the ID of the commit as the tag. Then the running image leads you straight to the code.'], tries: [t('git rev-parse --short HEAD', 'The short ID of the current commit.', /^[0-9a-f]{7}/), t('docker build -t shop:$(git rev-parse --short HEAD) .', '`$( )` runs a command and puts its output here. So the tag is the commit ID.', /shop:[0-9a-f]{7}/), t('docker images', 'This tag answers "what is running right now?"', /shop/)] },
      { h: 'Secrets in a pipeline', p: ['To push an image, the pipeline needs a password for the registry. It must not be in the workflow file, because everyone can read that. You store it as a **secret** in GitHub, and the workflow refers to it by name.'], code: '${{ secrets.REGISTRY_TOKEN }}', tries: [t('gh secret set PRACTICE_TOKEN --body abc123', 'Stored. You can overwrite it, but not read it again.', /Set/), t('gh secret list', 'Only the names are shown.', /PRACTICE_TOKEN/)] },
    ],
    slip: 'Building again for the live system. You would release something that was never tested. Build once, and move the same image along.',
    quiz: [quiz('Why not tag every image `latest`?', ['It is too long', 'You cannot tell which code is running', 'Docker does not allow it'], 1, 'A commit ID leads back to the exact code.'), quiz('What does `needs: test` do?', ['Installs a test tool', 'Runs both jobs at once', 'Waits for the job `test`, and skips this one if it fails'], 2, 'That is how untested code stays out.')],
  },
];

export const terraform = [
  {
    id: 'tf-first', title: 'Infrastructure as code', minutes: 9, view: 'terraform', before: ['cd ~/infra'],
    goal: 'Understand code, state and reality, and read a plan.',
    parts: [
      { h: 'Why not click?', p: ['You can create a server by clicking through a web page. But a month later nobody knows what was clicked, and nobody can do it again exactly. With **Terraform** you describe the infrastructure in files. They can be reviewed, kept in Git and run again.'] },
      { h: 'Reading a resource', p: ['A **resource** is one thing that should exist: a network, a server, a bucket for files.'], tries: [t('cat main.tf', 'A **provider**, here the cloud AWS, and one resource. `aws_vpc` is its type, a private network. `main` is the name you use for it in the code.', /aws_vpc/)], table: [['aws_vpc', 'type: a private network'], ['main', 'your name for it'], ['aws_vpc.main', 'its address in Terraform'], ['aws_vpc.main.id', 'one of its values, usable elsewhere']] },
      { h: 'Three things to compare', p: ['Terraform keeps notes about what it has created, in a file called the **state**. It compares three things and proposes what to change.'], flow: [['Code', 'what you want'], ['State', 'what Terraform remembers'], ['Cloud', 'what really exists']] },
      { h: 'Init, plan, apply', p: ['You will use these three in this order, again and again.'], tries: [t('terraform init', 'Downloads what is needed to talk to the cloud. Once per project.', /initialized/i), t('terraform plan', 'Shows what **would** happen. `+` means create. Nothing has been changed yet.', /1 to add/), t('terraform apply -auto-approve', 'Does it. Without `-auto-approve` it asks you to type `yes`. The diagram now shows it in all three places.', /1 added/), t('terraform plan', 'Code, state and cloud agree, so there is nothing to do.', /No changes/)] },
    ],
    slip: 'Applying without reading the plan. Look for `-` and `-/+`: they destroy something.',
    quiz: [quiz('What does `terraform plan` change?', ['Nothing', 'The code', 'The cloud'], 0, 'It only shows what an apply would do.'), quiz('What is the state?', ['The price of the infrastructure', 'Terraform’s record of what it manages', 'A copy of your code'], 1, 'That is how it knows which real object belongs to which block of code.')],
  },
  {
    id: 'tf-refactor', title: 'Addresses, count and for_each', minutes: 8, view: 'terraform', before: ['cd ~/infra', "printf 'provider \"aws\" {\\n  region = \"eu-west-1\"\\n}\\n\\nresource \"aws_s3_bucket\" \"team\" {\\n  for_each = toset([\"red\", \"blue\"])\\n  bucket   = \"club-${each.key}\"\\n}\\n' > main.tf", 'terraform init'],
    goal: 'Rename and reorganize code without destroying real things.',
    parts: [
      { h: 'The address is the identity', p: ['Terraform knows each object by its **address**, such as `aws_s3_bucket.team`. If you rename it in the code, Terraform does not see a rename. It sees one thing gone and another one wanted: destroy and create. For a bucket full of files, that is a disaster.'] },
      { h: 'Several of the same kind', p: ['There are two ways to create several objects from one block. `count` numbers them. `for_each` names them.'], table: [['count: team[0], team[1]', 'remove the first, and all others move up one number'], ['for_each: team["red"], team["blue"]', 'remove one, and the others are not touched']], tries: [t('cat main.tf', '`for_each` goes through a set of names. `each.key` is the current one.', /for_each/), t('terraform apply -auto-approve', 'Two buckets.', /2 added/), t('terraform state list', 'Their addresses contain the names.', /team\["blue"\]/)] },
      { h: 'Tell Terraform about a move', p: ['A `moved` block says: this is the same object under a new address. The plan then shows no destruction. Always check that before you apply.'], code: 'moved {\n  from = aws_s3_bucket.team[0]\n  to   = aws_s3_bucket.team["red"]\n}', tries: [t('sed -i "s/\\"team\\"/\\"squad\\"/" main.tf', 'Renames the block from `team` to `squad`, without a `moved` block.', null), t('terraform plan', 'Two to add and two to destroy, only for a new name. In real life you would stop here.', /2 to destroy/)] },
    ],
    slip: 'Seeing "2 to add, 2 to destroy" and thinking it evens out. The new buckets would be empty.',
    quiz: [quiz('You remove the first item of a list used with `count`. What happens to the others?', ['Nothing', 'They get new numbers, so Terraform wants to change them', 'They are renamed in the cloud'], 1, 'With `for_each` each one keeps its own name.'), quiz('What is a `moved` block for?', ['Moving to another region', 'Making a backup', 'Telling Terraform that an object has a new address'], 2, 'It changes the notes, not the object.')],
  },
  {
    id: 'tf-import', title: 'Taking over what already exists', minutes: 7, view: 'terraform', before: ['cd ~/infra', 'terraform init', 'terraform apply -auto-approve'],
    goal: 'Bring something made by hand under Terraform without recreating it.',
    parts: [
      { h: 'Things nobody wrote down', p: ['Most companies have servers that someone once created by clicking. They work, and nobody dares to touch them. Terraform ignores what is not in its state, so they stay a mystery. **Import** adds an existing object to the state.'] },
      { h: 'Import is only half', p: ['It writes a line in the notes: "this real object belongs to that address". It does not write your code. If the code says something different, the next apply would change the real thing to match it.'], flow: [['Look', 'what exists?'], ['Write', 'matching code'], ['Import', 'connect both'], ['Plan', 'must be empty'], ['Protect', 'prevent_destroy']], tries: [t('terraform state list', 'What Terraform manages now.', /aws_vpc\.main/), t('terraform state show aws_vpc.main', 'Everything it knows about one object. After an import, compare this with your code.', /cidr_block/)] },
      { h: 'The empty plan is your proof', p: ['When the plan says "No changes", your code describes reality. If it shows a difference, correct the **code**, not the server.'], tries: [t('terraform plan', 'This is what you want to see.', /No changes/)] },
      { h: 'A seat belt', p: ['For things that must never be deleted, add a rule. Terraform then refuses each plan that would destroy them.'], code: 'lifecycle {\n  prevent_destroy = true\n}' },
    ],
    slip: 'Importing and then applying at once. Run a plan first and read every line.',
    quiz: [quiz('What does `terraform import` do?', ['Creates a new server', 'Connects an existing object with an address in your code', 'Writes the code for you'], 1, 'You still write the matching code yourself.'), quiz('After an import, the plan wants to change the server. What do you do?', ['Correct the code until the plan is empty', 'Apply it', 'Delete the server'], 0, 'The server is right, because it is in use. The code has to describe it.')],
  },
];

const Q = (q) => `promtool query instant http://localhost:9090 '${q}'`;
export const monitoring = [
  {
    id: 'prom-query', title: 'Numbers that tell you how it feels', minutes: 9, view: 'monitoring', before: ['cd ~'],
    goal: 'Understand metrics, labels and `rate()`.',
    parts: [
      { h: 'Know before the users call', p: ['A **metric** is a number that is measured again and again: requests, errors, free memory. **Prometheus** visits each program every few seconds, reads its numbers and stores them. You ask questions about them in a language called PromQL.'], tries: [t('metrics', 'What is measured here? (`metrics` is a helper of this site. In real life you see the list in the Prometheus web page.)', /http_requests_total/)] },
      { h: 'Three questions for any service', p: ['You can judge almost any service with these.'], flow: [['Traffic', 'how many requests?'], ['Errors', 'how many fail?'], ['Latency', 'how long do they take?']] },
      { h: 'Labels', p: ['One metric has many series, told apart by **labels** in curly brackets. You filter with them.'], tries: [t(Q('http_requests_total{service="web"}'), 'Only the service `web`. There is one series for each status code. 200 means fine, and 500 means the server failed.', /status="500"/)] },
      { h: 'Counters and rate', p: ['Those large numbers count all requests since the program started, like the total kilometres of a car. That does not tell you how fast it is going. `rate(...[5m])` works out the speed: how much per second, over the last 5 minutes.'], tries: [t(Q('rate(http_requests_total{service="web"}[5m])'), 'Now it is requests per second.', /=>|\d/), t(Q('sum by (service) (rate(http_requests_total[5m]))'), '`sum by (service)` adds the status codes together and keeps one line for each service.', /checkout/)] },
      { h: 'Averages hide pain', p: ['If 95 of 100 people wait 0.1 seconds and 5 wait 10 seconds, the average looks fine. The **95th percentile** is honest: 95% of requests were faster than this. PromQL works it out with `histogram_quantile(0.95, ...)`.'] },
    ],
    slip: 'Looking at a raw counter and being shocked by its size. Put `rate()` around it first.',
    quiz: [quiz('What does `rate(http_requests_total[5m])` give you?', ['All requests ever', 'Requests per second, over the last 5 minutes', 'The number of errors'], 1, 'The total becomes a speed.'), quiz('The 95th percentile is 2 seconds. What does that mean?', ['95% of requests took 2 seconds or less', 'The average is 2 seconds', '95 requests were slow'], 0, 'And 5% waited longer.')],
  },
  {
    id: 'prom-alert', title: 'Alerts worth waking up for', minutes: 7, view: 'monitoring', before: ['cd ~', 'mkdir -p rules', "printf 'groups:\\n  - name: practice\\n    rules:\\n      - alert: ManyErrors\\n        expr: sum by (service) (rate(http_requests_total{status=\"500\"}[5m])) > 0.5\\n        for: 10m\\n        annotations:\\n          summary: Customers see errors\\n' > rules/practice.yml"],
    goal: 'Know what deserves an alert, and read an alert rule.',
    parts: [
      { h: 'The boy who cried wolf', p: ['If a phone rings each night for nothing, people stop answering. Then the real alarm is missed. So an alert should mean: users are affected, and a person must act **now**. Everything else belongs on a dashboard that you look at by day.'] },
      { h: 'Symptoms, not causes', p: ['"The processor is at 90%" may be fine: that is what it is for. "5% of the orders fail" is never fine. Alert on what users feel, and use the rest to find the cause.'], table: [['good: 5% of requests fail', 'users feel it'], ['good: pages take over 2 seconds', 'users feel it'], ['poor: processor at 90%', 'maybe nothing is wrong']] },
      { h: 'Reading a rule', p: ['A rule is a PromQL question with a limit. While the answer is above the limit, the alert is on.'], table: [['alert', 'its name'], ['expr', 'the condition'], ['for: 10m', 'must be true for 10 minutes, so a short blip wakes nobody'], ['summary', 'what the person on call reads first']], tries: [t('cat rules/practice.yml', 'Find the four parts.', /for: 10m/), t('promtool check rules rules/practice.yml', 'Checks the file for mistakes before you load it.', /SUCCESS|1 rules/i), t('amtool alert', 'Asks which alerts are ringing right now. There are none. In the lab, there will be.', /No alerts are firing/)] },
      { h: 'A share, not a count', p: ['Ten errors per second are a disaster for a small shop and nothing for a giant one. Divide the errors by all requests and you get a share that works at any size.'], code: 'errors per second / all requests per second > 0.05' },
    ],
    slip: 'Writing a summary such as "HighErrorRatio is firing". Say what users experience and where to look.',
    quiz: [quiz('Which one should wake somebody at night?', ['The processor is at 85%', 'One in ten payments fails', 'A disk is half full'], 1, 'Users are affected now. The others can wait for daylight.'), quiz('What does `for: 10m` do?', ['Repeats the alert every 10 minutes', 'Turns it off after 10 minutes', 'Fires only if the condition holds for 10 minutes'], 2, 'It filters out short blips.')],
  },
];
