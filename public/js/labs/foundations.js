// Linux and Git labs. A solution is a list of commands or { edit, content, root } file saves.
import { makeService } from '../sim/linux.js';
import { seedRepo, headId, treeOf, repoStatus, isClean, ancestors, ignored } from '../sim/git.js';

const file = (w, p) => w.fs.get(p)?.c ?? '';
const H = '/home/dev';
const conflictFree = (t) => !/^(<{7}|={7}|>{7})/m.test(t);

const accessLog = (() => {
  const ips = ['10.0.4.17', '10.0.4.17', '203.0.113.9', '203.0.113.9', '203.0.113.9', '198.51.100.23', '10.0.4.17', '203.0.113.9', '203.0.113.9', '192.0.2.44'];
  const paths = ['/', '/cart', '/login', '/login', '/login', '/api/items', '/cart', '/login', '/login', '/'];
  return Array.from({ length: 60 }, (_, i) => { const k = i % 10; const code = paths[k] === '/login' ? 401 : i % 17 === 0 ? 500 : 200; return `${ips[k]} - - [04/Jan/2027:08:${String(i).padStart(2, '0')}:00 +0000] "GET ${paths[k]} HTTP/1.1" ${code} ${400 + i}`; }).join('\n') + '\n';
})();

export const linuxLabs = [
  {
    id: 'linux-files', title: 'Find your way around a server', level: 'beginner', minutes: 10,
    intro: ['You have just been given access to a server. There is no desktop, only a prompt. Three questions get you oriented: where am I, what is here, and what is inside it?', 'Paths that start with `/` are absolute. Everything else is relative to where you are now. `..` means one level up and `~` means your home directory.'],
    world: () => ({ files: { [`${H}/shop/README.md`]: '# Shop\nThe config lives in config/app.conf\n', [`${H}/shop/config/app.conf`]: 'name=shop\nport=8080\nlog_level=debug\n', [`${H}/shop/logs/app.log`]: 'INFO boot\nINFO listening on 8080\nERROR payment gateway timeout order=5512\nINFO request /cart\n' } }),
    steps: [
      { do: 'List what is in your home directory, then move into the `shop` directory.', hint: '`ls` lists, `cd <dir>` moves.', solve: ['ls', 'cd shop'], check: (w) => w.cwd === `${H}/shop`, note: 'Your prompt shows the current directory. `pwd` prints the full path.' },
      { do: 'Find out which port the app is configured to use. Print the contents of `config/app.conf`.', hint: '`cat <file>` prints a file.', solve: ['cat config/app.conf'], check: (w) => w.saw(/port=8080/), note: '`cat` suits short files. For long ones use `less`, or `tail` to see the end.' },
      { do: 'Something failed recently. Pull only the ERROR lines out of `logs/app.log`.', hint: '`grep <word> <file>` prints matching lines.', solve: ['grep ERROR logs/app.log'], check: (w) => w.seen.some((s) => /ERROR payment/.test(s) && !/INFO boot/.test(s)), note: '`grep` is the tool you will use most during incidents.' },
      { do: 'Make a directory named `backup` and copy the config file into it before touching anything.', hint: '`mkdir backup`, then `cp <from> <to>`.', solve: ['mkdir backup', 'cp config/app.conf backup/'], check: (w) => file(w, `${H}/shop/backup/app.conf`).includes('port='), note: 'Copying a config before you change it gives you a one-command way back.' },
      { do: 'Change `log_level` from `debug` to `info` in `config/app.conf`. Leave the backup as it was.', hint: 'Open it with `edit config/app.conf`, or use `sed -i s/debug/info/ config/app.conf`.', solve: ['sed -i s/debug/info/ config/app.conf'], check: (w) => /log_level=info/.test(file(w, `${H}/shop/config/app.conf`)) && /port=8080/.test(file(w, `${H}/shop/config/app.conf`)) && /debug/.test(file(w, `${H}/shop/backup/app.conf`)), note: 'Compare them with `diff backup/app.conf config/app.conf`.' },
    ],
  },
  {
    id: 'linux-permissions', title: 'Permissions that keep secrets secret', level: 'beginner', minutes: 12,
    intro: ['Every file has an owner and three sets of permissions: for the owner, the group and everyone else. Each set can allow read (4), write (2) and execute (1).', 'Add the numbers together: `640` lets the owner read and write, the group read, and nobody else do anything.'],
    world: () => ({ files: { [`${H}/deploy/deploy.sh`]: '#!/bin/bash\necho "Deploying release 42"\necho done > /tmp/deployed\n', [`${H}/deploy/id_rsa`]: { c: '-----BEGIN PRIVATE KEY-----\n(practice key)\n', m: 0o644, o: 'dev' }, '/srv/reports/q4.txt': { c: 'revenue up\n', m: 0o600, o: 'root' } } }),
    steps: [
      { do: 'Go to `~/deploy` and list the files with their permissions.', hint: '`ls -l` shows the long format.', solve: ['cd ~/deploy', 'ls -l'], check: (w) => w.saw(/-rw-r--r--.*id_rsa/) || w.seen.some((s) => /File: .*id_rsa[\s\S]*-rw-r--r--/.test(s)), note: 'Read `-rw-r--r--` in threes: owner `rw-`, group `r--`, others `r--`. Everyone on this machine can read that private key.' },
      { do: 'Lock the private key down so only its owner can read and write it.', hint: 'Owner read+write is 4+2. Nobody else gets anything: `chmod 600 id_rsa`.', solve: ['chmod 600 id_rsa'], check: (w) => (w.fs.get(`${H}/deploy/id_rsa`).m & 0o777) === 0o600 || (w.fs.get(`${H}/deploy/id_rsa`).m & 0o777) === 0o400, note: 'SSH refuses to use a private key that others can read.' },
      { do: 'Run `./deploy.sh`. It will fail. Give the owner execute permission and run it again.', hint: '`chmod u+x deploy.sh` adds execute for the owner.', solve: ['./deploy.sh', 'chmod u+x deploy.sh', './deploy.sh'], check: (w) => w.fs.exists('/tmp/deployed') && !!(w.fs.get(`${H}/deploy/deploy.sh`).m & 0o100), note: 'Scripts need the execute bit. `bash deploy.sh` works without it because bash only has to read the file.' },
      { do: 'You own the quarterly report now, but root still owns the file. Transfer `/srv/reports/q4.txt` to `dev`, keeping it private.', hint: 'Only root can give files away: `sudo chown dev /srv/reports/q4.txt`.', solve: ['sudo chown dev /srv/reports/q4.txt', 'cat /srv/reports/q4.txt'], check: (w) => { const n = w.fs.get('/srv/reports/q4.txt'); return n?.o === 'dev' && !(n.m & 0o007); }, note: 'Fixing ownership is almost always better than `chmod 777`, which lets every process on the box change the file.' },
    ],
  },
  {
    id: 'linux-pipes', title: 'Answer questions from a log file', level: 'beginner', minutes: 12,
    intro: ['Small tools become powerful when the output of one feeds the next. The `|` character connects them.', 'A pattern worth memorizing: pull out a column, sort it, count duplicates, sort by count. `awk | sort | uniq -c | sort -rn` answers most "which one is it?" questions.'],
    world: () => ({ files: { '/var/log/nginx/access.log': accessLog } }),
    steps: [
      { do: 'Look at the first few lines of `/var/log/nginx/access.log` to learn its shape.', hint: '`head -5 <file>`', solve: ['head -5 /var/log/nginx/access.log'], check: (w) => w.saw(/GET .* HTTP/), note: 'Columns are separated by spaces. Column 1 is the client address and column 9 is the status code.' },
      { do: 'How many requests ended in status 401? Show the number.', hint: 'Match the code with spaces around it: `grep -c " 401 " <file>`', solve: ['grep -c " 401 " /var/log/nginx/access.log'], check: (w) => w.seen.some((s) => /^\s*30(\s|$)/m.test(s)), note: 'Half of all traffic is failing to log in. That is worth a closer look.' },
      { do: 'Rank client addresses by number of requests, busiest first.', hint: '`awk \'{print $1}\' <file> | sort | uniq -c | sort -rn`', solve: ["awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn"], check: (w) => w.seen.some((s) => /^\s*(30\s+203\.0\.113\.9|203\.0\.113\.9\s+30)\b/.test(s)), note: '`uniq` only merges neighbouring lines, which is why `sort` comes first.' },
      { do: 'Save the unique addresses that got a 401 to `~/suspects.txt`.', hint: 'Combine `grep`, `awk` and `sort -u`, then redirect with `>`.', solve: ["grep ' 401 ' /var/log/nginx/access.log | awk '{print $1}' | sort -u > ~/suspects.txt"], check: (w) => file(w, `${H}/suspects.txt`).trim() === '203.0.113.9', note: 'One address causes every failed login. That is a password-guessing attempt, and you proved it in four commands.' },
    ],
  },
  {
    id: 'linux-services', title: 'Run a service that survives a reboot', level: 'intermediate', minutes: 14,
    intro: ['On most Linux servers, systemd starts programs, restarts them and collects their logs. A program it manages is called a unit.', '`start` runs a unit now. `enable` makes it start at boot. Forgetting the second one causes outages months later.'],
    world: () => ({ services: { nginx: makeService('nginx', { desc: 'A high performance web server', state: 'inactive', enabled: false, user: 'www-data', root: '/var/www/html', portFrom: { file: '/etc/nginx/nginx.conf', re: '^\\s*listen\\s+(\\d+)' }, requires: [{ file: '/etc/nginx/nginx.conf', re: '^\\s*listen\\s+\\d+;', err: 'nginx: [emerg] invalid port in "listen" directive in /etc/nginx/nginx.conf:3' }] }) }, files: { '/etc/nginx/nginx.conf': 'http {\n  server {\n    listen 80\n    root /var/www/html;\n  }\n}\n', '/var/www/html/index.html': '<h1>It works</h1>\n' } }),
    steps: [
      { do: 'Check the current state of the `nginx` service.', hint: '`systemctl status nginx`', solve: ['systemctl status nginx'], check: (w) => w.saw(/nginx\.service[\s\S]*Active: inactive/) || w.saw(/^inactive$/m), note: 'It is loaded, so systemd knows about it. It is inactive and disabled, so nothing is running it.' },
      { do: 'Try to start it, then use its log to find out why it fails.', hint: '`sudo systemctl start nginx`, then `journalctl -u nginx`.', solve: ['sudo systemctl start nginx', 'journalctl -u nginx'], check: (w) => w.saw(/invalid port in "listen"/) || w.services.nginx.state === 'active', note: 'systemd tells you that it failed. The journal tells you why.' },
      { do: 'Fix the `listen` line in `/etc/nginx/nginx.conf` and start nginx.', hint: 'The line needs a semicolon at the end. `sudo edit /etc/nginx/nginx.conf`. Check your work with `sudo nginx -t`.', solve: ["sudo sed -i 's/listen 80/listen 80;/' /etc/nginx/nginx.conf", 'sudo nginx -t', 'sudo systemctl start nginx'], check: (w) => w.services.nginx.state === 'active', note: '`nginx -t` tests the config without touching the running server. Run it before every restart.' },
      { do: 'Prove it serves the page by requesting it from this machine.', hint: '`curl http://localhost`', solve: ['curl http://localhost'], check: (w) => w.saw(/It works/), note: 'A running process is not the same as a working service. Always make a real request.' },
      { do: 'Make sure it starts on its own after a reboot.', hint: '`sudo systemctl enable nginx`', solve: ['sudo systemctl enable nginx'], check: (w) => w.services.nginx.enabled && w.services.nginx.state === 'active', note: '`systemctl enable --now nginx` does both steps at once.' },
    ],
  },
];

const REPO = `${H}/shop`;
const repo = (w) => w.repos[REPO];
const headTree = (w) => treeOf(repo(w), headId(repo(w)));
const clean = (w) => isClean(repoStatus(w, REPO, repo(w))) && !repo(w).state;

export const gitLabs = [
  {
    id: 'git-first', title: 'Your first commits', level: 'beginner', minutes: 10,
    intro: ['Git records snapshots of your project. A file moves through three places: your working directory, the staging area, and a commit.', 'Staging lets you choose exactly what goes into the next snapshot. That choice is what makes history readable later.'],
    world: () => ({ cwd: REPO, files: { [`${REPO}/app.js`]: 'console.log("shop");\n', [`${REPO}/README.md`]: '# Shop\n', [`${REPO}/.env`]: 'API_KEY=practice-only\n' } }),
    steps: [
      { do: 'Turn this directory into a Git repository.', hint: '`git init`', solve: ['git init'], check: (w) => !!repo(w), note: 'Git created a hidden `.git` directory. Your whole history lives there.' },
      { do: 'See what Git thinks of the files here.', hint: '`git status`', solve: ['git status'], check: (w) => w.saw(/Untracked files:[\s\S]*\.env|^\?\? \.env/m), note: 'Notice `.env`. It holds a key and must never be committed.' },
      { do: 'Tell Git to ignore `.env` by listing it in a file named `.gitignore`.', hint: '`echo .env > .gitignore`', solve: ['echo .env > .gitignore'], check: (w) => { const skip = ignored(w, REPO); return skip('.env') && !skip('app.js') && !skip('README.md') && !skip('.gitignore'); }, note: 'Ignoring only works for files Git does not track yet, so do this before your first commit.' },
      { do: 'Stage everything else and make your first commit.', hint: '`git add .` then `git commit -m "Describe the change"`', solve: ['git add .', 'git commit -m "Start the shop project"'], check: (w) => !!headId(repo(w)) && 'app.js' in headTree(w) && !('.env' in headTree(w)), note: 'If `.env` had slipped in, deleting it later would not remove it from history.' },
      { do: 'Add a line to `README.md`, look at exactly what changed, then commit it.', hint: '`echo "Run with node app.js" >> README.md`, then `git diff`, then `git commit -am "..."`', solve: ['echo "Run with node app.js" >> README.md', 'git diff', 'git commit -am "Explain how to run the app"'], check: (w) => ancestors(repo(w).objects, headId(repo(w))).size >= 2 && headTree(w)['README.md'] !== '# Shop\n' && clean(w) && w.saw(/@@/), note: 'Reading your own diff before committing catches more mistakes than any tool.' },
    ],
  },
  {
    id: 'git-conflict', title: 'Resolve a merge conflict calmly', level: 'beginner', minutes: 12,
    intro: ['Branches let two changes happen at once. Git merges them by itself unless both changed the same lines. Then it stops and asks you.', 'A conflict is a question, not an error: here are both versions, which should the file say?'],
    world: () => ({ cwd: REPO }),
    setup: (w) => { seedRepo(w, REPO, [{ msg: 'Add config', files: { 'config.yml': 'name: shop\nreplicas: 2\ntimeout: 30\n', 'app.js': 'start();\n' } }, { branch: 'feature/scale', msg: 'Scale up for the sale', files: { 'config.yml': 'name: shop\nreplicas: 6\ntimeout: 30\n' }, author: 'Ravi <ravi@example.com>' }, { branch: 'main', msg: 'Add a spare replica', files: { 'config.yml': 'name: shop\nreplicas: 3\ntimeout: 30\n' } }]); },
    steps: [
      { do: 'Look at the history of all branches as a graph.', hint: '`git log --oneline --graph --all`', solve: ['git log --oneline --graph --all'], check: (w) => w.saw(/feature\/scale\)[\s\S]*Scale up/), note: 'Both branches started at "Add config" and then changed the same file.' },
      { do: 'Merge `feature/scale` into `main`.', hint: '`git merge feature/scale`', solve: ['git merge feature/scale'], check: (w) => repo(w).state?.kind === 'merge' || repo(w).objects[headId(repo(w))].parents.length === 2, note: 'Git stopped halfway. Nothing is broken, and `git merge --abort` would take you back.' },
      { do: 'Open `config.yml`. Decide that the sale needs 6 replicas, and remove the conflict markers.', hint: '`edit config.yml`. Keep `replicas: 6`. Delete the lines starting with `<<<<<<<`, `=======` and `>>>>>>>`.', solve: ['cat config.yml', { edit: `${REPO}/config.yml`, content: 'name: shop\nreplicas: 6\ntimeout: 30\n' }], check: (w) => { const t = file(w, `${REPO}/config.yml`); return conflictFree(t) && /replicas: 6/.test(t) && /timeout: 30/.test(t) && !/replicas: 3/.test(t); }, note: 'Between `<<<<<<< HEAD` and `=======` is your branch. Below that is the branch being merged.' },
      { do: 'Tell Git the conflict is resolved and finish the merge.', hint: '`git add config.yml` marks it resolved. `git commit` finishes.', solve: ['git add config.yml', 'git commit'], check: (w) => clean(w) && repo(w).objects[headId(repo(w))].parents.length === 2 && /replicas: 6/.test(headTree(w)['config.yml']), note: 'The merge commit has two parents, which is how Git remembers that both lines of work are included.' },
    ],
  },
  {
    id: 'git-undo', title: 'Undo anything, safely', level: 'intermediate', minutes: 15,
    intro: ['"How do I undo this?" has a different answer depending on how far the change has travelled: unstaged, staged, committed locally, or already shared.', 'One rule protects your team: never rewrite commits that others may have. Add a new commit that reverses them instead.'],
    world: () => ({ cwd: REPO }),
    setup: (w) => { seedRepo(w, REPO, [{ msg: 'Add checkout', files: { 'checkout.js': 'charge(total);\n', 'prices.js': 'const tax = 0.2;\n' } }, { msg: 'Change tax rate', files: { 'prices.js': 'const tax = 2.0;\n' } }, { msg: 'Improve checkout copy', files: { 'copy.txt': 'Pay now\n' } }], { url: 'git@drydock.example:team/shop.git' }); w.fs.nodes[`${REPO}/checkout.js`].c = 'charge(total * 0);\n'; },
    steps: [
      { do: 'You edited `checkout.js` by accident and have not staged it. Throw the edit away.', hint: '`git diff` shows it. `git restore checkout.js` discards it.', solve: ['git diff', 'git restore checkout.js'], check: (w) => file(w, `${REPO}/checkout.js`) === 'charge(total);\n', note: 'This is the one undo here that cannot be undone. Git never had a copy of that edit.' },
      { do: 'The commit "Change tax rate" is wrong and already pushed. Reverse it with a new commit.', hint: 'Find its ID with `git log --oneline`, then `git revert <id>`.', solve: ['git log --oneline', 'git revert HEAD~1'], check: (w) => headTree(w)['prices.js'] === 'const tax = 0.2;\n' && 'copy.txt' in headTree(w) && ancestors(repo(w).objects, headId(repo(w))).has(repo(w).tracking['origin/main']), note: 'Revert keeps history intact, so teammates can pull without trouble.' },
      { do: 'Now lose some work on purpose. Create `notes.txt`, commit it, then run `git reset --hard HEAD~1`.', hint: '`echo idea > notes.txt`, `git add .`, `git commit -m "Add notes"`, `git reset --hard HEAD~1`', solve: ['echo idea > notes.txt', 'git add .', 'git commit -m "Add notes"', 'git reset --hard HEAD~1'], check: (w) => !('notes.txt' in headTree(w)) && Object.values(repo(w).objects).some((c) => 'notes.txt' in c.tree) && repo(w).reflog.some((r) => /reset/.test(r.why)), note: 'The file and the commit are gone from the branch. They are not gone from Git.' },
      { do: 'Get the lost commit back.', hint: '`git reflog` lists everywhere HEAD has been. Then `git reset --hard HEAD@{1}`.', solve: ['git reflog', 'git reset --hard HEAD@{1}'], check: (w) => 'notes.txt' in headTree(w) && w.fs.exists(`${REPO}/notes.txt`), note: 'If you committed it, you can almost certainly recover it. The reflog keeps entries for weeks.' },
    ],
  },
  {
    id: 'git-remote', title: 'When your push is rejected', level: 'intermediate', minutes: 12,
    intro: ['A push is rejected when the remote has commits you do not. Git is protecting your teammate’s work.', 'You can merge their commits into yours, or replay yours on top of theirs. Replaying is called rebasing and keeps history in a straight line.'],
    world: () => ({ cwd: REPO }),
    setup: (w) => {
      const url = 'git@drydock.example:team/shop.git';
      const r = seedRepo(w, REPO, [{ msg: 'Add catalog', files: { 'catalog.js': 'list();\n' } }, { msg: 'Add search', files: { 'search.js': 'find();\n' }, author: 'Meera <meera@example.com>' }], { url });
      const base = r.objects[r.heads.main].parents[0];
      r.heads.main = base;
      r.tracking['origin/main'] = base;
      delete r.objects[w.remotes[url].heads.main];
      r.index = { 'catalog.js': 'list();\n' };
      delete w.fs.nodes[`${REPO}/search.js`];
      w.exec(`cd ${REPO} && echo "sort();" > sort.js && git add . && git commit -m "Add sorting"`);
      w.seen = [];
    },
    steps: [
      { do: 'Push your commit to `origin main` and read the rejection.', hint: '`git push origin main`', solve: ['git push origin main'], check: (w) => w.saw(/\[rejected\]/), note: 'Someone pushed first. Forcing the push here would erase their commit.' },
      { do: 'Download the new commits without changing your files, then see how the branches diverged.', hint: '`git fetch`, then `git log --oneline --graph --all`', solve: ['git fetch', 'git log --oneline --graph --all'], check: (w) => w.saw(/origin\/main\)[\s\S]*Add search|have diverged|ahead 1, behind 1/) || (w.saw(/find\(\);/) && !!repo(w).objects[repo(w).tracking['origin/main']]?.tree['search.js']), note: '`fetch` is always safe. `pull` is a fetch followed by a merge or rebase.' },
      { do: 'Replay your commit on top of `origin/main`.', hint: '`git rebase origin/main`', solve: ['git rebase origin/main'], check: (w) => { const r = repo(w); const h = r.objects[headId(r)]; return h.parents.length === 1 && h.parents[0] === r.tracking['origin/main'] && 'sort.js' in h.tree && 'search.js' in h.tree; }, note: 'Your commit has a new ID because its parent changed. That is fine: nobody else had the old one.' },
      { do: 'Push again.', hint: '`git push origin main`', solve: ['git push origin main'], check: (w) => { const r = repo(w); const t = w.remotes[r.url]; return t.heads.main === r.heads.main && 'search.js' in t.objects[t.heads.main].tree; }, note: 'If you ever must overwrite your own remote branch, use `--force-with-lease`. It refuses when someone else has pushed.' },
    ],
  },
];
