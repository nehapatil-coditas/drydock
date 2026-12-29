// Lessons. t(command, what to notice, what the output must contain, true if the command is meant to fail)
export const t = (cmd, note, want, fails = false) => ({ cmd, note, want, fails });
const quiz = (q, a, right, why) => ({ q, a, right, why });

export const start = [
  {
    id: 'start-devops', title: 'What DevOps is, and why these tools exist', minutes: 6, view: null,
    goal: 'Understand the journey from an idea to running software, and where each tool fits.',
    parts: [
      { h: 'The problem', p: ['A developer writes code on a laptop. Users need it running on a server, all day, without surprises. Between those two points a lot can go wrong: the server has a different version of something, a step is forgotten, nobody notices the site is down.', 'DevOps is a way of working that makes this journey short, repeatable and safe. The people who write the software and the people who run it share the work, and machines do the repetitive parts.'] },
      { h: 'The journey, step by step', p: ['Almost every tool you will meet belongs to one of these steps. You do not need to remember them now. Come back to this picture when a new tool appears.'], // name, text, drawing, its text, topic for the colour, simulation
        journey: [['Write', 'Git keeps every version', 'hub', '', 'git', 'git'], ['Check', 'CI/CD tests each change', 'tests', '', 'cicd', 'cicd'], ['Package', 'Docker builds an image', 'container', 'image', 'docker', 'docker-build'], ['Run', 'Kubernetes keeps it alive', 'loop', '3 of 3', 'kubernetes', 'kubernetes'], ['Watch', 'Monitoring tells you how it feels', 'chart', '', 'monitoring', 'alerts']] },
      { h: 'What sits underneath', p: ['All of this runs on **servers**, and most servers run **Linux**. A server is an ordinary computer that waits for requests from others. Today you usually rent it from a cloud provider, and **Terraform** is how you ask for it in writing instead of by clicking.', 'That is why this path starts with Linux and Git. Everything later assumes them.'] },
      { h: 'How to use this site', p: ['Each topic has a **lesson** like this one and then a **lab**. In a lesson you read, run small examples and answer a few questions. In a lab you get a task and work it out yourself, with hints.', 'Nothing you do here can break anything real. The computer you will type on is simulated in your browser.'] },
    ],
    slip: 'Trying to learn every tool at once. Take the path in order. Each topic explains why the next one exists.',
    quiz: [quiz('What is the main idea of DevOps?', ['Developers stop writing code', 'The path from code to users is short, repeatable and shared', 'Every company must use Kubernetes'], 1, 'Tools help, but the idea is the path itself: small changes, automatic checks and shared responsibility.'), quiz('Which tool keeps every version of your code?', ['Docker', 'Terraform', 'Git'], 2, 'Git records the history. Docker packages the app, and Terraform creates the infrastructure.')],
  },
  {
    id: 'start-terminal', title: 'Your first minutes in a terminal', minutes: 6, view: 'linux', before: ['cd ~'],
    goal: 'Read a prompt, type a command, and know what its parts mean.',
    parts: [
      { h: 'A conversation in text', p: ['A terminal is a window where you type a command, press Enter, and read the answer. Servers rarely have a desktop, so this is how you work with them.', 'The text before your cursor is the **prompt**. `~ $` means: you are in your home directory (`~`), as an ordinary user (`$`). A `#` would mean you are root, the administrator who may do anything.'], tries: [t('whoami', 'The simplest possible question: who am I here? The answer is your user name on this server.', /dev/), t('date', 'Another question, another answer. Every command works like this.', /20\d\d/)] },
      { h: 'The parts of a command', p: ['Most commands have the same shape. The first word is the program. What follows tells it how and on what.'], table: [['ls', 'the program: list files'], ['-l', 'an option: use the long format'], ['/etc', 'an argument: the directory to list']], tries: [t('ls -l /etc', 'Long format shows one file per line with its permissions, owner, size and name.', /nginx/)] },
      { h: 'When it goes wrong', p: ['You will see error messages all day, and so does every expert. Read them slowly. They usually name the exact problem.'], tries: [t('sl', 'You typed a program that does not exist. The message says so. Nothing is damaged.', /not found/, true), t('cat nothing.txt', 'The program exists, but the file does not.', /No such file/, true)] },
      { h: 'Keys that save time', p: ['In the labs, press **Tab** to complete a name, and the **Up** arrow to get your last command back. Type `help` to see what is available.'] },
    ],
    slip: 'Copying a command without reading it. Say its parts to yourself first: which program, which options, on what.',
    quiz: [quiz('In `grep -c error app.log`, what is `-c`?', ['The program', 'An option', 'A file'], 1, 'It starts with a dash, so it changes how the program behaves. Here it counts matches.'), quiz('What does `command not found` mean?', ['The server is broken', 'You are not allowed to do that', 'There is no program with that name, often a typing mistake'], 2, 'Check the spelling first.')],
  },
  {
    id: 'start-incident', title: 'How to work an incident', minutes: 7, view: 'linux', before: ['cd ~', 'sudo systemctl stop nginx'],
    goal: 'Have a calm order of steps for the moment something breaks.',
    parts: [
      { h: 'A method beats a guess', p: ['Under pressure, people change things at random and make it worse. A fixed order keeps you calm. Do it the same way each time.'], flow: [['See it', 'reproduce the problem'], ['Narrow it', 'which part fails?'], ['Read', 'logs and events'], ['Fix', 'one change'], ['Prove', 'repeat the first test']] },
      { h: 'See it for yourself', p: ['Reports are often vague: "the site is slow", "it is broken". Ask the system the same question the user asked.'], tries: [t('curl http://localhost', 'Refused means nothing is listening on that port. That is different from a slow or a wrong answer, and it already tells you where to look.', /refused/, true)] },
      { h: 'Narrow it, then read', p: ['Follow the request from the outside inward, and stop at the first part that is wrong. Then read what that part says about itself before you touch it.'], tries: [t('systemctl status nginx', 'The service is not running. Now you know which part failed.', /inactive/, true), t('journalctl -u nginx', 'The log says it was stopped. It did not crash, so there is no fault in its configuration to look for.', /Stopped/)] },
      { h: 'Fix, then prove', p: ['Change one thing. Then repeat the very first test. An incident ends when the user can work again, not when your command succeeds.'], tries: [t('sudo systemctl start nginx', 'No output usually means success on Linux.', null), t('curl http://localhost', 'The same question as at the start, now with an answer.', /Sandbox/)] },
      { h: 'Afterwards', p: ['Write down what happened, how you noticed and what would have caught it sooner. Look for the gap in the system, not for a person to blame. The incidents on this site end with such a note.'] },
    ],
    slip: 'Restarting everything first. It sometimes helps, and it always destroys the evidence.',
    quiz: [quiz('What is the first step?', ['Restart the server', 'Reproduce the problem yourself', 'Find out who made the last change'], 1, 'Without a test that fails, you cannot know when it is fixed.'), quiz('`curl` says "connection refused". What does that suggest?', ['Nothing is listening on that port', 'The page has a mistake in it', 'The network is slow'], 0, 'The machine answered, but no program was there to accept the connection.')],
  },
];

export const linux = [
  {
    id: 'linux-files', title: 'Files, directories and paths', minutes: 8, view: 'linux', before: ['cd ~', 'mkdir -p site/pages', 'echo "color = blue" > site/settings.conf', 'echo "size = large" >> site/settings.conf', 'echo "Welcome" > site/pages/home.txt'],
    goal: 'Move around a server, read files, and copy and change them.',
    parts: [
      { h: 'One big tree', p: ['Linux keeps everything in one tree of directories that starts at `/`, called the root. There are no drive letters. You are always standing somewhere in this tree.'], tries: [t('pwd', '"Print working directory": the place where you stand now.', /\/home\/dev/), t('ls', 'What is here? A directory named `site` is one of the things.', /site/), t('cd site', '"Change directory". It says nothing, but look at the diagram: you moved.', null), t('ls', 'The same command gives a different answer, because you stand somewhere else.', /settings\.conf/)] },
      { h: 'Two ways to name a place', p: ['An **absolute** path starts with `/` and works from anywhere, like a full postal address. A **relative** path starts from where you are, like "two doors down".'], table: [['/home/dev/site', 'absolute'], ['pages/home.txt', 'relative to here'], ['..', 'one level up'], ['~', 'your home directory']], tries: [t('cat pages/home.txt', '`cat` prints a file. This path is relative.', /Welcome/), t('cat /home/dev/site/pages/home.txt', 'The same file by its absolute path.', /Welcome/)] },
      { h: 'Find a line in a file', p: ['Real files have thousands of lines. `grep` prints only the lines that contain a text.'], tries: [t('grep color settings.conf', 'One matching line, and not the other.', /color = blue/)] },
      { h: 'Copy before you change', p: ['`mkdir` makes a directory and `cp` copies a file. Copy a configuration before you edit it, so you can always go back.', 'To edit, you can open an editor, or replace text with `sed`: `s/old/new/` means substitute old with new, and `-i` writes the result into the file.'], tries: [t('cp settings.conf settings.old', 'Silent again. No news is good news.', null), t('sed -i s/blue/green/ settings.conf', 'Replaces blue with green in the file.', null), t('cat settings.conf settings.old', 'The new version says green, and your copy still says blue.', /green[\s\S]*blue/), t('mkdir archive', 'Makes a new directory. No output means it worked.', null), t('cp settings.old archive/', 'If the target is a directory, the copy keeps its name.', null)] },
    ],
    slip: 'Forgetting where you are. When a file "does not exist", run `pwd` and `ls` first.',
    quiz: [quiz('You are in `/home/dev/site`. Where does `cd ..` take you?', ['/', '/home/dev', '/home/dev/site/pages'], 1, '`..` is always one level up from where you stand.'), quiz('Which command shows only the lines with "timeout" in `app.conf`?', ['grep timeout app.conf', 'cat timeout app.conf', 'ls timeout app.conf'], 0, '`grep TEXT FILE`. `cat` would print everything.')],
  },
  {
    id: 'linux-permissions', title: 'Owners and permissions', minutes: 8, view: 'linux', before: ['cd ~', 'mkdir keys', 'cd keys', 'echo "practice" > diary.txt', "printf '#!/bin/bash\\necho Hello from the script\\n' > hello.sh"],
    goal: 'Read `rwx`, and give exactly the access that is needed.',
    parts: [
      { h: 'Three groups of people, three rights', p: ['Every file belongs to one **user** and one **group**. Linux asks three questions about anyone who opens it: is this the owner, a member of the group, or somebody else? Each of them has their own rights: read, write and execute.'], tries: [t('ls -l', 'Read the first column in threes: `rw-` for the owner, `r--` for the group, `r--` for others. So everyone on this server can read your diary.', /-rw-r--r--/)] },
      { h: 'The numbers', p: ['Read counts 4, write 2 and execute 1. Add them for each group of people. That is all there is to numbers such as 640.'], table: [['7 = 4+2+1', 'read, write and execute'], ['6 = 4+2', 'read and write'], ['4', 'read only'], ['600', 'the owner reads and writes, nobody else gets anything'], ['644', 'the owner writes, everyone reads']], tries: [t('chmod 600 diary.txt', '"Change mode": now only you can read it.', null), t('ls -l diary.txt', '`-rw-------`. The other two groups are empty.', /-rw-------/)] },
      { h: 'Scripts need x', p: ['A text file with commands in it is a script. Linux runs it only if it has the execute right. That protects you from running a file by accident.'], tries: [t('./hello.sh', 'You can read it, but not run it yet.', /Permission denied/, true), t('chmod u+x hello.sh', 'The other notation: for the user (`u`), add (`+`) execute (`x`).', null), t('./hello.sh', 'Now it runs.', /Hello from the script/)] },
      { h: 'Root and sudo', p: ['The user **root** ignores all of this. You borrow root for one command by putting `sudo` in front of it. Use it when a task belongs to the system, such as changing the owner of a file with `chown`.'], tries: [t('sudo whoami', 'For this one command you were root.', /root/)] },
    ],
    slip: 'Solving "permission denied" with `chmod 777`. That lets everyone change the file. Ask who needs which right, and give only that.',
    quiz: [quiz('What does 640 allow?', ['Owner reads and writes, group reads, others nothing', 'Everyone reads and writes', 'Owner runs it, group writes'], 0, '6 is 4+2, 4 is read, and 0 is nothing.'), quiz('A private key should have which mode?', ['777', '644', '600'], 2, 'Only the owner may read it. SSH even refuses a key that others can read.')],
  },
  {
    id: 'linux-pipes', title: 'Pipes: small tools, big answers', minutes: 8, view: 'linux', before: ['cd ~', "printf 'ana paid 20\\nben failed 15\\nana paid 5\\ncy paid 40\\nben failed 15\\nana failed 9\\n' > orders.txt"],
    goal: 'Chain commands to count and rank things in a text file.',
    parts: [
      { h: 'Look before you ask', p: ['Before you search a file, learn its shape. `head` shows the first lines without flooding your screen.'], tries: [t('head -3 orders.txt', 'Three columns: a name, a result and an amount, separated by spaces.', /ana paid 20/)] },
      { h: 'The pipe', p: ['The `|` character sends the output of one command into the next, like stations on an assembly line. Each tool does one small job.'], flow: [['grep', 'keep some lines'], ['awk', 'keep one column'], ['sort', 'put equals together'], ['uniq -c', 'count them'], ['sort -rn', 'biggest first']], tries: [t('grep failed orders.txt', 'First station: only the failed orders.', /ben failed/), t("grep failed orders.txt | awk '{print $1}'", "Second station: `$1` means the first column, so only the names remain.", /ben\nben\nana/)] },
      { h: 'Count and rank', p: ['`uniq -c` counts equal lines, but only when they are next to each other. That is why `sort` comes first. The last `sort -rn` orders by number (`n`), reversed (`r`).'], tries: [t("grep failed orders.txt | awk '{print $1}' | sort | uniq -c | sort -rn", 'The answer to "who has the most failed orders?"', /2 ben[\s\S]*1 ana/)] },
      { h: 'Keep the answer', p: ['`>` writes the output into a file and replaces what was there. `>>` adds to the end instead.'], tries: [t("awk '{print $1}' orders.txt | sort -u > people.txt", '`sort -u` keeps each name once. Nothing appears, because the output went into the file.', null), t('cat people.txt', 'Three people.', /ana\nben\ncy/)] },
    ],
    slip: 'Building the whole chain at once. Add one station at a time and look at the output after each.',
    quiz: [quiz('Why does `sort` come before `uniq -c`?', ['It makes the output prettier', '`uniq` only counts equal lines that are next to each other', 'It is not needed'], 1, 'Without it, the same name in two places is counted twice, separately.'), quiz('What does `>` do to a file that already has content?', ['Adds to the end', 'Asks first', 'Replaces the content'], 2, 'Use `>>` to add.')],
  },
  {
    id: 'linux-services', title: 'Services and systemd', minutes: 8, view: 'linux', before: ['cd ~'],
    goal: 'Start, stop and inspect a program that runs in the background.',
    parts: [
      { h: 'Programs without a window', p: ['A web server has no window and no user sitting in front of it. It runs in the background and waits. Such a program is called a **service**. On most Linux servers, **systemd** starts services and watches them. You talk to it with `systemctl`.'], tries: [t('systemctl status nginx', 'nginx is a web server. `active (running)` means it works now. `enabled` means it will also start at boot.', /active \(running\)/)] },
      { h: 'Ports: the doors of a server', p: ['A server has one address and many numbered doors, called **ports**. Web servers wait at port 80. When you open a website, your browser knocks at that door. `curl` is a browser without pictures.'], tries: [t('ss -ltnp', 'Which program waits at which port? Find nginx at port 80.', /:80\b/), t('curl http://localhost', '`localhost` means "this machine". You see the page as raw text.', /<h1>/)] },
      { h: 'Start is not enable', p: ['`start` runs the service now. `enable` puts it on the list for the next boot. They are independent, and forgetting the second one is a classic cause of an outage after a reboot.'], tries: [t('sudo systemctl disable nginx', 'Taken off the list. It still runs now.', /Removed/), t('sudo systemctl enable nginx', 'And back on the list.', /Created symlink/)] },
      { h: 'When it does not start', p: ['Two places tell you why. The log: `journalctl -u nginx`. And for nginx, a check of its configuration file before you restart: `sudo nginx -t`. The configuration is a text file, usually below `/etc`.', 'A running service does not notice that you edited its file. Restart it to apply the change.'], tries: [t('cat /etc/nginx/nginx.conf', 'The `listen` line sets the port. Note that it ends with a semicolon.', /listen 80;/), t('sudo nginx -t', 'The file is valid.', /ok|successful/)] },
    ],
    slip: 'Editing a configuration and forgetting the restart, or restarting without testing the file first.',
    quiz: [quiz('The site works, but after every reboot it is down. What was forgotten?', ['systemctl start', 'systemctl enable', 'journalctl'], 1, '`enable` makes a service start at boot.'), quiz('Where do you read why a service failed?', ['journalctl -u NAME', 'ls /etc', 'whoami'], 0, 'systemd collects the output of every service there.')],
  },
];

export const git = [
  {
    id: 'git-first', title: 'What Git records, and how', minutes: 8, view: 'git', before: ['mkdir ~/notes', 'cd ~/notes', 'git init', 'echo "milk" > list.txt'],
    goal: 'Understand the three places a change can be, and make a commit.',
    parts: [
      { h: 'Snapshots, not copies', p: ['Without Git you end up with `report-final-2-really.doc`. Git keeps **one** folder and records snapshots of it. A snapshot is called a **commit**. It has an ID, an author, a date and a message, and you can always go back to it.', 'A folder that Git watches is a **repository**. `git init` creates one.'] },
      { h: 'Three places', p: ['This picture explains most of Git. You edit files, choose what belongs together, and then record it.'], flow: [['Working directory', 'the files you edit'], ['Staging area', 'chosen with git add'], ['Commit', 'recorded with git commit']], tries: [t('git status', '`list.txt` is untracked: Git sees it, but does not record it yet. Run `git status` whenever you feel lost.', /Untracked/), t('git add list.txt', 'Now it is staged. Look at the diagram.', null), t('git commit -m "Start the shopping list"', 'Your first commit. The diagram shows it as a dot.', /Start the shopping list/)] },
      { h: 'See what changed', p: ['Before each commit, look at what you are about to record. In a diff, `+` marks a new line and `-` a removed one.'], tries: [t('echo "bread" >> list.txt', 'Adds a line to the file.', null), t('git diff', 'Exactly one new line.', /\+bread/), t('git commit -am "Add bread"', '`-a` stages every file Git already knows, so it saves you the `git add`.', /Add bread/), t('git log --oneline', 'The history, newest first. Each line is one commit.', /Add bread[\s\S]*Start/)] },
      { h: 'What must not go in', p: ['Passwords and generated files do not belong in Git. List them in a file named `.gitignore`, and Git acts as if they were not there. Do it before the first commit: a secret that was committed once stays in the history.'] },
    ],
    slip: 'Messages like "fix" or "changes". Write what the commit does: "Reject orders without an address". You will search for it one day.',
    quiz: [quiz('You edited a file but did not run `git add`. Where is the change?', ['In the staging area', 'In the last commit', 'In the working directory'], 2, 'It becomes staged with `git add` and recorded with `git commit`.'), quiz('What is `.gitignore` for?', ['Deleting files', 'Listing files Git should not record', 'Undoing a commit'], 1, 'Typical entries are `.env` and `node_modules`.')],
  },
  {
    id: 'git-conflict', title: 'Branches and merges', minutes: 8, view: 'git', before: ['mkdir ~/menu', 'cd ~/menu', 'git init', "printf 'soup 4\\npasta 9\\ncake 5\\n' > menu.txt", 'git add .', 'git commit -m "Write the menu"'],
    goal: 'Work on a branch, merge it, and read a conflict without fear.',
    parts: [
      { h: 'A branch is a second line of work', p: ['You want to try something without disturbing the version that works. A **branch** gives you a line of your own. The main one is usually called `main`.'], tries: [t('git switch -c cheaper-pasta', '`-c` creates the branch, and `switch` moves you onto it.', /cheaper-pasta/), t('sed -i "s/pasta 9/pasta 8/" menu.txt', 'Changes the price on this branch.', null), t('git commit -am "Lower the pasta price"', 'The diagram shows the new commit on your branch. `main` stayed behind.', /Lower/)] },
      { h: 'Merging', p: ['When the work is good, go back to `main` and **merge** the branch into it. Git combines both sides by itself when they changed different places.'], tries: [t('git switch main', 'Back to the main line. The file has the old price again.', /main/), t('git merge cheaper-pasta', 'Nothing had changed on `main`, so Git simply moves it forward. This is called a fast-forward.', /Fast-forward/)] },
      { h: 'When both changed the same line', p: ['If two branches change the **same lines** in different ways, Git cannot know which one you want. It stops and asks. That is a conflict. It writes both versions into the file:'], code: '<<<<<<< HEAD\npasta 8\n=======\npasta 10\n>>>>>>> new-prices', after: ['Above the `=======` is the version on your branch, and below it the one you are merging.', 'You decide what the text should be, delete the three marker lines, and tell Git with `git add` and `git commit`. If you want to think again, `git merge --abort` takes you back to before the merge.'] },
    ],
    slip: 'Picking one side without reading the other. Both people had a reason. Sometimes the right answer is a third version.',
    quiz: [quiz('When does a merge conflict happen?', ['Whenever two people work at the same time', 'When both sides changed the same lines differently', 'When a branch is old'], 1, 'Changes in different places are combined automatically.'), quiz('What do you do with the `<<<<<<<` lines?', ['Delete them after deciding on the text', 'Leave them, Git removes them', 'Move them to the end of the file'], 0, 'They are only there to show you both versions.')],
  },
  {
    id: 'git-undo', title: 'Undoing things in Git', minutes: 8, view: 'git', before: ['mkdir ~/story', 'cd ~/story', 'git init', 'echo "Once upon a time" > story.txt', 'git add .', 'git commit -m "Begin the story"', 'echo "there was a server" >> story.txt', 'git commit -am "Add a second line"'],
    goal: 'Choose the right undo for how far a change has travelled.',
    parts: [
      { h: 'One question first', p: ['How far has the change travelled? The answer picks the command.'], table: [['git restore FILE', 'edited, not staged: throw the edit away'], ['git restore --staged FILE', 'staged: take it out of the staging area, and keep the edit'], ['git reset --soft HEAD~1', 'committed, not shared: undo the commit, and keep the work'], ['git revert ID', 'already shared: add a new commit that reverses it']] },
      { h: 'Throw away an edit', p: ['This is the one undo that cannot be undone, because Git never recorded the edit. Look at the diff first.'], tries: [t('echo "zzzz" >> story.txt', 'An accident.', null), t('git restore story.txt', 'The file is back to the last commit.', null), t('git status', 'Clean: nothing to commit.', /nothing to commit/)] },
      { h: 'Reverse a commit others have', p: ['`HEAD` means the commit you are on, and `HEAD~1` the one before it. If a commit has been pushed, your colleagues have it too. Do not remove it. Add its opposite.'], tries: [t('git revert HEAD', 'A new commit appears that takes the second line out again. The history stays complete and honest.', /Revert/), t('cat story.txt', 'Only the first line is left.', /^Once upon a time\s*$/)] },
      { h: 'The safety net', p: ['Git remembers every commit you stood on, even after a `reset`. The list is called the **reflog**. As long as you committed your work, you can almost always get it back.'], tries: [t('git reflog', 'Every move, newest first. `HEAD@{1}` means "where I was one move ago", and you can return there with `git reset --hard`.', /HEAD@\{1\}/), t('git reset --hard HEAD~1', 'Moves the branch back by one commit. The last commit seems to be gone, and so are edits you have not committed.', /HEAD is now at/), t('git reset --hard HEAD@{1}', '`HEAD@{1}` means: where I was one move ago. And everything is back.', /HEAD is now at/)] },
    ],
    slip: 'Using `git reset --hard` when unsure. It removes edits that were never committed, and those are not in the reflog.',
    quiz: [quiz('A bad commit is already on the shared `main`. How do you undo it?', ['git reset --hard', 'git revert', 'Delete the repository'], 1, 'Revert adds a commit. Nobody has to repair their copy.'), quiz('You reset away a commit by mistake. Where do you look?', ['git reflog', 'git diff', '.gitignore'], 0, 'It lists where HEAD has been, with the lost commit in it.')],
  },
  {
    id: 'git-remote', title: 'Working with a remote', minutes: 7, view: 'git', before: ['cd ~/app'],
    goal: 'Know what fetch, pull and push do, and why a push can be refused.',
    parts: [
      { h: 'Your copy and the shared copy', p: ['Each person has a complete repository on their own machine. The team meets at a shared one, for example on GitHub. It is called a **remote**, and its usual name is `origin`.'], tries: [t('git remote -v', 'The address that `origin` stands for.', /origin/)] },
      { h: 'Three verbs', p: ['Nothing travels by itself. You decide when.'], table: [['git push', 'send your commits to the remote'], ['git fetch', 'download new commits, and change none of your files'], ['git pull', 'fetch, and then combine them with your work']], tries: [t('echo "Hello" > hello.txt', 'A new file.', null), t('git add hello.txt', 'Staged.', null), t('git commit -m "Say hello"', 'In the diagram, `main` is now one step ahead of `origin/main`. The team cannot see this commit yet.', /Say hello/), t('git push', 'Now `origin/main` has caught up.', /main/), t('git fetch', 'Asks for news. Nobody else has pushed, so it prints nothing.', null), t('git rebase origin/main', 'If there had been news, your commits would now be put on top of it.', /up to date/)] },
      { h: 'Why a push is refused', p: ['If a colleague pushed while you were working, the remote has a commit that you do not. A push would drop it, so Git refuses. First take in their work, then push again.', 'There are two ways to take it in. A **merge** ties the two lines together with an extra commit. A **rebase** lifts your commits and puts them on top of theirs, so the history stays one straight line.'], flow: [['push refused', 'they were faster'], ['git fetch', 'get their commits'], ['git rebase origin/main', 'put yours on top'], ['git push', 'accepted']] },
    ],
    slip: 'Forcing the push with `--force`. It works, and it deletes your colleague’s commits from the shared branch.',
    quiz: [quiz('What does `git fetch` change in your files?', ['It overwrites them', 'Nothing', 'It deletes old ones'], 1, 'It only updates what you know about the remote. That makes it always safe.'), quiz('Your push is rejected. What is the safe next step?', ['git push --force', 'Clone everything again', 'git fetch, then rebase or merge'], 2, 'Take in the others’ commits first.')],
  },
];
