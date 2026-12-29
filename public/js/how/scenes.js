// Simulations of how things work. A scene has places, choices, and a run() that turns the choices into steps.
// step(text, { cmd, go: [from, to, what], set: { place: [status, text, items] }, end: 'good' | 'bad' })
// A place is [name, column, row, drawing, how many rows it covers]. The drawings are in art.js.
// guess: the question before the story, its answers with the proof that must appear in the story, and the right one.
// Status is one of: '' (idle), 'work', 'ok', 'bad', 'off'.
export const step = (say, more = {}) => ({ say, ...more });
export const pick = (id, label, ...options) => ({ id, label, options });

const web = {
  id: 'web', cover: 'laptop', track: 'linux', title: 'What happens when you open a website', lessons: ['linux-services'],
  goal: 'Follow one request, and learn what each error message tells you.',
  choices: [pick('fault', 'What is broken?', ['none', 'Nothing'], ['dns', 'The name'], ['wall', 'The firewall'], ['nginx', 'nginx is stopped'], ['app', 'The app is down'])],
  places: { you: ['Your browser', 1, 1, 'laptop'], dns: ['DNS', 1, 2, 'book'], wall: ['Firewall', 2, 1, 'wall'], nginx: ['nginx, port 80', 3, 1, 'server'], app: ['Your app, port 3000', 4, 1, 'app'] },
  links: [['you', 'dns'], ['you', 'wall'], ['wall', 'nginx'], ['nginx', 'app']],
  guess: { q: 'What will the browser show?', a: [['The page', /Drydock Shop/], ['Could not resolve host', /Could not resolve host/], ['Timed out', /Timed out/], ['Connection refused', /Connection refused/], ['502 Bad Gateway', /502 Bad Gateway/]], right: ({ fault }) => ['none', 'dns', 'wall', 'nginx', 'app'].indexOf(fault) },
  run({ fault }) {
    const out = [step('You type shop.example and press Enter. Your computer does not know where that is. It only knows how to reach numbers.', { cmd: 'curl http://shop.example', set: { you: ['work', 'Where is shop.example?'] } }), step('So it asks DNS, the phone book of the internet.', { go: ['you', 'dns', 'shop.example?'], set: { dns: ['work', 'looking it up'] } })];
    if (fault === 'dns') return [...out, step('Nobody has registered this name, so there is no number.', { go: ['dns', 'you', 'unknown'], set: { dns: ['bad', 'no such name'], you: ['bad', 'Could not resolve host'] } }), step('The request never left. "Could not resolve host" means the name is wrong. The server may be perfectly healthy.', { end: 'bad' })];
    out.push(step('DNS answers with an address.', { go: ['dns', 'you', '203.0.113.10'], set: { dns: ['ok', '203.0.113.10'], you: ['work', 'calling 203.0.113.10'] } }), step('The request travels to that address, to port 80. A firewall stands in front of the server.', { go: ['you', 'wall', 'port 80'], set: { wall: ['work', 'may port 80 come in?'] } }));
    if (fault === 'wall') return [...out, step('The firewall has no rule for port 80. It drops the request and does not say so.', { set: { wall: ['bad', 'dropped'], you: ['work', 'waiting...'] } }), step('Your browser waits and waits, and then gives up. "Timed out" means that something swallowed the request on its way.', { set: { you: ['bad', 'Timed out'] }, end: 'bad' })];
    out.push(step('Port 80 is allowed. The request reaches the server.', { go: ['wall', 'nginx', 'GET /'], set: { wall: ['ok', 'port 80 is open'] } }));
    if (fault === 'nginx') return [...out, step('Nothing is listening on port 80. The server itself answers at once: no.', { go: ['nginx', 'you', 'refused'], set: { nginx: ['off', 'stopped'], you: ['bad', 'Connection refused'] } }), step('"Refused" is good news: the name, the network and the firewall are fine. Only the program is not running. Look at it with systemctl.', { cmd: 'systemctl status nginx', end: 'bad' })];
    out.push(step('nginx takes the request. It does not know the answer itself, so it passes it on to your app.', { go: ['nginx', 'app', 'GET /'], set: { nginx: ['ok', 'running'], app: ['work', 'thinking'] } }));
    if (fault === 'app') return [...out, step('The app has crashed. nginx gets no answer.', { set: { app: ['off', 'crashed'], nginx: ['work', 'no answer from the app'] } }), step('nginx tells you so with the code 502, Bad Gateway. It means: I am fine, but the one behind me is not.', { go: ['nginx', 'you', '502'], set: { you: ['bad', '502 Bad Gateway'] }, end: 'bad' })];
    return [...out, step('The app creates the page and returns it with the code 200, which means OK.', { go: ['app', 'nginx', 'the page'], set: { app: ['ok', 'answered'] } }), step('You see the shop. All of this took a fraction of a second. Now break something and compare the messages.', { go: ['nginx', 'you', '200'], set: { you: ['ok', 'Drydock Shop'] }, end: 'good' })];
  },
};

const git = {
  id: 'git', cover: 'hub', track: 'git', title: 'The places a change passes through', lessons: ['git-first', 'git-remote', 'git-conflict'],
  goal: 'See where your work is after each Git command, and why a push is sometimes refused.',
  choices: [pick('mate', 'Your colleague', ['quiet', 'Did not push'], ['fast', 'Pushed before you']), pick('way', 'If your push is refused', ['rebase', 'Fetch and rebase'], ['force', 'Push with --force'])],
  places: { work: ['Working directory', 1, 1, 'folder'], stage: ['Staging area', 2, 1, 'tray'], local: ['Your commits', 3, 1, 'laptop'], remote: ['origin on GitHub', 4, 1, 'hub'], mate: ['Your colleague', 4, 2, 'laptop'] },
  links: [['work', 'stage'], ['stage', 'local'], ['local', 'remote'], ['remote', 'mate']],
  guess: { q: 'How will your push end?', a: [['It is accepted at once', /With git pull, your colleague gets it too/], ['It is refused first, and nothing is lost', /their work and yours/], ['It is refused first, and work is lost', /X is lost/]], right: ({ mate, way }) => (mate === 'quiet' ? 0 : way === 'rebase' ? 1 : 2) },
  run({ mate, way }) {
    const fast = mate === 'fast';
    const out = [
      step('Everybody starts with the same commit, A.', { set: { local: ['', '', ['A']], remote: ['', '', ['A']], mate: ['', '', ['A']] } }),
      step('You edit a file. The change exists only in your folder. If the disk breaks now, it is gone.', { set: { work: ['work', 'app.js is changed'] } }),
      step('git add puts the change on the staging area. That is the list of what the next commit will contain.', { cmd: 'git add app.js', go: ['work', 'stage', 'app.js'], set: { work: ['', 'nothing new'], stage: ['work', 'app.js'] } }),
      step('git commit records it as commit B. You can always come back to it. But it is still only on your computer.', { cmd: 'git commit -m "Add a cart"', go: ['stage', 'local', 'commit B'], set: { stage: ['', 'empty'], local: ['work', '1 not pushed', ['A', 'B']] } }),
    ];
    if (fast) out.splice(1, 0, step('Your colleague is quick, and has already pushed commit X.', { go: ['mate', 'remote', 'commit X'], set: { mate: ['', '', ['A', 'X']], remote: ['', '', ['A', 'X']] } }));
    if (!fast) return [...out, step('git push sends B to GitHub.', { cmd: 'git push', go: ['local', 'remote', 'commit B'], set: { local: ['ok', '', ['A', 'B']], remote: ['ok', '', ['A', 'B']] } }), step('With git pull, your colleague gets it too. Now everybody has the same history again.', { cmd: 'git pull', go: ['remote', 'mate', 'commit B'], set: { mate: ['ok', '', ['A', 'B']] }, end: 'good' })];
    out.push(step('Your push is refused. GitHub has a commit, X, that you do not have. Accepting yours would throw it away.', { cmd: 'git push', go: ['local', 'remote', 'commit B'], set: { remote: ['bad', 'rejected', ['A', 'X']] } }));
    if (way === 'force') return [...out, step('You insist with --force. GitHub now has exactly what you have. X is gone.', { cmd: 'git push --force', go: ['local', 'remote', 'B, by force'], set: { remote: ['bad', 'X is lost', ['A', 'B']], local: ['', '', ['A', 'B']] } }), step('Your colleague\'s work has disappeared from the shared branch. X still exists on their computer, so it can be saved, with an unpleasant conversation.', { set: { mate: ['bad', 'Where is my commit?', ['A', 'X']] }, end: 'bad' })];
    return [...out,
      step('git fetch downloads X. Your own files do not change.', { cmd: 'git fetch', go: ['remote', 'local', 'commit X'], set: { remote: ['', '', ['A', 'X']] } }),
      step('The rebase lifts your commit up and puts it on top of X. It is now called B2, because it has a new parent.', { cmd: 'git rebase origin/main', set: { local: ['work', '1 not pushed', ['A', 'X', 'B2']] } }),
      step('Now the push adds something and removes nothing. GitHub accepts it.', { cmd: 'git push', go: ['local', 'remote', 'commit B2'], set: { local: ['ok', '', ['A', 'X', 'B2']], remote: ['ok', '', ['A', 'X', 'B2']] } }),
      step('Your colleague pulls and has everything: their work and yours.', { cmd: 'git pull', go: ['remote', 'mate', 'commit B2'], set: { mate: ['ok', '', ['A', 'X', 'B2']] }, end: 'good' })];
  },
};

const build = {
  id: 'docker-build', cover: 'image', track: 'docker', title: 'How Docker builds an image', lessons: ['docker-build', 'docker-slim'],
  goal: 'Watch the layers, and find out why the order of the lines saves so much time.',
  choices: [pick('order', 'The Dockerfile copies', ['good', 'Package files first'], ['bad', 'Everything at once']), pick('change', 'Since the last build', ['first', 'There was none'], ['none', 'Nothing changed'], ['code', 'You edited the code'], ['lib', 'You added a library'])],
  places: ({ order }) => ({ files: ['Your folder', 1, 1, 'folder', 2], l0: ['FROM node:22', 2, 1, 'layer'], l1: [order === 'good' ? 'COPY package*.json' : 'COPY . .', 2, 2, 'layer'], l2: ['RUN npm ci', 2, 3, 'layer'], l3: [order === 'good' ? 'COPY . .' : 'CMD node server.js', 2, 4, 'layer'], image: ['Image shop:2', 3, 1, 'image', 2], box: ['Container', 3, 3, 'container', 2] }),
  links: [['files', 'l1'], ['l0', 'l1'], ['l1', 'l2'], ['l2', 'l3'], ['l0', 'image'], ['image', 'box']],
  guess: { q: 'How long will this build take?', a: [['No time at all', /took 0 seconds/], ['About 1 second', /took 1 second\./], ['About 40 seconds', /took 4[12] seconds/], ['Almost 50 seconds', /took 4[78] seconds/]], right: ({ order, change }) => ({ first: 3, none: 0, code: order === 'good' ? 1 : 2, lib: 2 })[change] },
  run({ order, change }) {
    const good = order === 'good';
    const layers = good
      ? [['FROM node:22', 6, 'the base image'], ['COPY package*.json', 1, 'the two package files'], ['RUN npm ci', 40, 'all libraries'], ['COPY . .', 1, 'your code']]
      : [['FROM node:22', 6, 'the base image'], ['COPY . .', 1, 'all of your files at once'], ['RUN npm ci', 40, 'all libraries'], ['CMD node server.js', 0, 'the start command']];
    // The first layer that has to be built again. Everything after it is built again too.
    const from = { first: 0, none: 9, code: good ? 3 : 1, lib: 1 }[change];
    const out = [step({ first: 'This is the first build. Docker has nothing it could reuse.', none: 'You build again without any change.', code: 'You corrected one line in server.js, and now you build again.', lib: 'You added a library, so package.json has changed. Now you build again.' }[change], { cmd: 'docker build -t shop:2 .', set: { files: ['work', { first: 'all new', none: 'unchanged', code: 'server.js changed', lib: 'package.json changed' }[change]] } })];
    let total = 0;
    layers.forEach(([line, s, what], i) => {
      const again = i >= from;
      total += again ? s : 0;
      const why = !again ? `Docker has seen this line before, with the same input. It takes the finished layer from its cache: 0 seconds.`
        : i === 0 ? 'Docker downloads the base image. It already contains Linux and Node.js.'
          : i === from && change !== 'first' ? `The input of this line has changed, so ${what} must be copied again. From here on, nothing can come from the cache.`
            : line === 'RUN npm ci' ? `Now Docker installs ${what}. This is the slow part: 40 seconds.${change === 'code' ? ' No library has changed, but the layer above has, so Docker cannot know that.' : ''}`
              : s ? `Docker copies ${what} into a new layer.` : 'This line only records what to start. It takes no time.';
      out.push(step(why, { ...(again && line.startsWith('COPY') ? { go: ['files', `l${i}`, what] } : i ? { go: [`l${i - 1}`, `l${i}`, 'next line'] } : {}), set: { [`l${i}`]: again ? ['work', `built, ${s} s`] : ['ok', 'CACHED, 0 s'] } }));
    });
    out.push(step(`The layers together are the image. The build took ${total} second${total === 1 ? '' : 's'}.`, { go: ['l0', 'image', '4 layers'], set: { image: ['ok', `built in ${total} s`] } }));
    const end = change === 'code' ? (good ? 'One second instead of 41. The libraries depend only on the package files, so a change in your code does not touch them. That is the whole trick.' : 'You changed one line and waited 41 seconds for libraries that did not change. Now choose "Package files first" and compare.') : change === 'none' ? 'Nothing had changed, so nothing was built. Now edit the code and see which order is faster.' : change === 'lib' ? 'New libraries have to be installed, so this time the order cannot help. It happens rarely, compared with changes in your code.' : 'The first build is always slow. The interesting one is the next: choose "You edited the code".';
    return [...out, step('A container is started from the image. You can start a hundred of them, and the image stays the same.', { cmd: 'docker run -d shop:2', go: ['image', 'box', 'start'], set: { box: ['ok', 'running'] } }), step(end, { end: change === 'code' && !good ? 'bad' : 'good' })];
  },
};

const run = {
  id: 'docker-run', cover: 'container', track: 'docker', title: 'How a request gets into a container', lessons: ['docker-run', 'docker-network'],
  goal: 'Understand -p and -v: the door into a container, and the data that survives it.',
  choices: [pick('port', 'You start it with', ['ok', '-p 8080:80'], ['none', 'no -p'], ['wrong', '-p 8080:3000']), pick('data', 'Its data', ['volume', 'In a volume'], ['inside', 'In the container'])],
  places: { you: ['Your browser', 1, 1, 'laptop'], host: ['Your computer, port 8080', 2, 1, 'door'], box: ['Container, port 80', 3, 1, 'container'], image: ['Image', 3, 2, 'image'], vol: ['Volume', 2, 2, 'volume'] },
  links: [['you', 'host'], ['host', 'box'], ['image', 'box'], ['box', 'vol']],
  guess: { q: 'What will you find after the update?', a: [['All names are still there', /3 names are back/], ['The names are gone', /The names are gone/], ['Nothing, I never reached the app', /Connection re(fused|set)/]], right: ({ port, data }) => (port !== 'ok' ? 2 : data === 'volume' ? 0 : 1) },
  run({ port, data }) {
    const p = { ok: '-p 8080:80 ', none: '', wrong: '-p 8080:3000 ' }[port];
    const v = data === 'volume' ? '-v guests:/data ' : '';
    const out = [step('Docker creates a container from the image. It has its own files and its own network, separated from your computer.', { cmd: `docker run -d ${p}${v}guestbook`, go: ['image', 'box', 'start'], set: { image: ['', 'guestbook'], box: ['work', 'listens on port 80'], ...(v ? { vol: ['', 'guests, empty'] } : {}) } })];
    if (port === 'none') return [...out, step('You open localhost:8080. But no door on your computer leads into the container.', { go: ['you', 'host', 'port 8080'], set: { host: ['bad', 'closed'], you: ['bad', 'Connection refused'] } }), step('The app runs perfectly, and nobody can reach it. You did not publish a port. Stop it, and start it again with -p 8080:80.', { cmd: 'docker ps', end: 'bad' })];
    out.push(step(port === 'ok' ? '-p 8080:80 connects two doors: 8080 on your computer, and 80 in the container. The outer one always comes first.' : '-p 8080:3000 connects 8080 on your computer with 3000 in the container.', { set: { host: ['ok', `8080 leads to ${port === 'ok' ? 80 : 3000}`] } }), step('You open localhost:8080.', { go: ['you', 'host', 'port 8080'], set: { you: ['work', 'waiting'] } }));
    if (port === 'wrong') return [...out, step('The request goes to port 3000 in the container. Nobody listens there. The app is at port 80.', { go: ['host', 'box', 'port 3000'], set: { box: ['bad', 'nothing on 3000'], you: ['bad', 'Connection reset'] } }), step('The second number must be the port the app really uses. Read it in the Dockerfile, or in the log of the container.', { cmd: 'docker logs guestbook', end: 'bad' })];
    out.push(step('Docker passes it on to port 80 in the container, and the app answers.', { go: ['host', 'box', 'port 80'], set: { box: ['ok', 'answered'], you: ['ok', 'the guestbook'] } }));
    if (data === 'volume') out.push(step('Three guests sign the book. The app saves them in /data, and that is a volume, outside of the container.', { go: ['box', 'vol', '3 names'], set: { vol: ['ok', 'guests, 3 names'] } }));
    else out.push(step('Three guests sign the book. The app saves them in a file inside the container.', { set: { box: ['ok', '3 names inside'] } }));
    out.push(step('Now a new version comes out. You remove the old container and start a new one. That is normal: containers are made to be replaced.', { cmd: 'docker rm -f guestbook', set: { box: ['off', 'removed'], you: ['', ''] } }));
    if (data === 'volume') return [...out, step('The new container gets the same volume.', { cmd: `docker run -d ${p}${v}guestbook:2`, go: ['vol', 'box', '3 names'], set: { box: ['ok', '3 names are back'] } }), step('All three names are still there. Whatever must survive belongs in a volume.', { set: { you: ['ok', '3 names'] }, end: 'good' })];
    return [...out, step('The new container starts with the files of the image, and nothing else.', { cmd: `docker run -d ${p}guestbook:2`, go: ['image', 'box', 'start'], set: { box: ['bad', '0 names'] } }), step('The names are gone, together with the old container. Imagine it had been a database. Now choose "In a volume".', { set: { you: ['bad', 'an empty book'] }, end: 'bad' })];
  },
};

const k8s = {
  id: 'kubernetes', cover: 'loop', track: 'kubernetes', title: 'How Kubernetes keeps your app alive', lessons: ['k8s-deploy', 'k8s-rollout'],
  goal: 'Watch the loop that compares what you want with what exists.',
  choices: [pick('event', 'What happens?', ['pod', 'A Pod crashes'], ['node', 'A machine fails'], ['more', 'You want 4 copies'], ['full', 'You want 9 copies'])],
  places: { you: ['You', 1, 1, 'laptop'], api: ['API server: the wish', 2, 1, 'wish'], ctrl: ['Controller', 3, 1, 'loop'], sched: ['Scheduler', 3, 2, 'crane'], a: ['Node a', 4, 1, 'rack'], b: ['Node b', 4, 2, 'rack'] },
  links: [['you', 'api'], ['api', 'ctrl'], ['ctrl', 'sched'], ['sched', 'a'], ['sched', 'b']],
  guess: { q: 'What will Kubernetes do?', a: [['Nothing, until you help', /(?!)/], ['Start 1 new Pod', /"1 Pod"/], ['Start 2 new Pods', /asks for 2 new Pods/], ['Start some, and leave one waiting', /is Pending/]], right: ({ event }) => ({ pod: 1, more: 1, node: 2, full: 3 })[event] },
  run({ event }) {
    const out = [
      step('You do not start containers yourself. You write down a wish: I want 3 copies of the shop.', { cmd: 'kubectl apply -f shop.yaml', go: ['you', 'api', '3 copies'], set: { api: ['work', 'wanted: 3'] } }),
      step('The controller compares, all day long. Wanted: 3. Existing: 0. So it asks for 3 Pods.', { go: ['api', 'ctrl', 'wanted: 3'], set: { ctrl: ['work', '3 are missing'] } }),
      step('The scheduler looks for a machine with free space for each Pod.', { go: ['ctrl', 'sched', '3 Pods'], set: { sched: ['work', 'a has room, b has room'] } }),
      step('The Pods start on the nodes. Wanted 3, existing 3. The controller is content, and keeps watching.', { go: [['sched', 'a', 'Pod 1, 2'], ['sched', 'b', 'Pod 3']], set: { a: ['ok', '', ['shop-1', 'shop-2']], b: ['ok', '', ['shop-3']], sched: ['', ''], ctrl: ['ok', '3 of 3'], api: ['ok', 'wanted: 3'] } }),
    ];
    if (event === 'pod') return [...out, step('In the middle of the night, shop-2 disappears.', { set: { a: ['bad', 'shop-2 is gone', ['shop-1']], ctrl: ['bad', '2 of 3'] } }), step('Nobody has to call you. The controller sees 2 instead of 3, and asks for another one.', { go: ['ctrl', 'sched', '1 Pod'], set: { sched: ['work', 'a has room'] } }), step('A new Pod starts. It has a new name and a new address, because Pods are replaced, not repaired.', { go: ['sched', 'a', 'shop-4'], set: { a: ['ok', '', ['shop-1', 'shop-4']], ctrl: ['ok', '3 of 3'], sched: ['', ''] }, end: 'good' })];
    if (event === 'node') return [...out, step('Node a loses its power, and two Pods go with it.', { set: { a: ['off', 'no answer', []], ctrl: ['bad', '1 of 3'] } }), step('One copy is still working on node b, so the shop stays open. After some minutes, Kubernetes gives up on node a.', { set: { b: ['work', 'serves everyone', ['shop-3']] } }), step('The controller asks for 2 new Pods. Only node b is left for them.', { go: ['ctrl', 'sched', '2 Pods'], set: { sched: ['work', 'only b has room'] } }), step('Three copies again, all on one machine. If you spread the copies over nodes from the start, a failure hurts less.', { go: ['sched', 'b', 'Pod 4, 5'], set: { b: ['ok', '', ['shop-3', 'shop-4', 'shop-5']], ctrl: ['ok', '3 of 3'], sched: ['', ''] }, end: 'good' })];
    if (event === 'more') return [...out, step('A sale begins. You change the wish, and nothing else.', { cmd: 'kubectl scale deployment shop --replicas=4', go: ['you', 'api', '4 copies'], set: { api: ['work', 'wanted: 4'], ctrl: ['bad', '3 of 4'] } }), step('Wanted 4, existing 3. The controller asks for one more.', { go: ['ctrl', 'sched', '1 Pod'], set: { sched: ['work', 'b has more room'] } }), step('It is the same mechanism as after a crash: compare, then close the gap. That is all there is to it.', { go: ['sched', 'b', 'shop-4'], set: { b: ['ok', '', ['shop-3', 'shop-4']], api: ['ok', 'wanted: 4'], ctrl: ['ok', '4 of 4'], sched: ['', ''] }, end: 'good' })];
    return [...out, step('You wish for 9 copies.', { cmd: 'kubectl scale deployment shop --replicas=9', go: ['you', 'api', '9 copies'], set: { api: ['work', 'wanted: 9'], ctrl: ['bad', '3 of 9'] } }), step('Each node has room for 4 Pods. The scheduler fills them up.', { go: [['ctrl', 'sched', '6 Pods'], ['sched', 'a', '2 Pods'], ['sched', 'b', '3 Pods']], set: { a: ['ok', 'full', ['1', '2', '4', '5']], b: ['ok', 'full', ['3', '6', '7', '8']], ctrl: ['bad', '8 of 9'] } }), step('For the ninth there is no space. It stays "Pending" until a machine is free. Kubernetes does not give up, but it cannot create machines out of nothing.', { cmd: 'kubectl describe pod shop-9', set: { sched: ['bad', 'shop-9 is Pending'] }, end: 'bad' })];
  },
};

const cicd = {
  id: 'cicd', cover: 'factory', track: 'cicd', title: 'What happens after git push', lessons: ['ci-first', 'ci-gate', 'cd-deploy'],
  goal: 'Follow a change through the pipeline, and see which gate stops which mistake.',
  choices: [pick('change', 'Your change', ['good', 'Works'], ['test', 'Breaks a test'], ['crash', 'Crashes at the start']), pick('probe', 'Readiness probe', ['yes', 'Yes'], ['no', 'No'])],
  places: { you: ['You', 1, 1, 'laptop'], repo: ['GitHub', 2, 1, 'hub'], test: ['Job: test', 3, 1, 'tests'], build: ['Job: build', 4, 1, 'factory'], reg: ['Registry', 5, 1, 'shelves'], prod: ['Cluster', 6, 1, 'ship'], users: ['Users', 6, 2, 'users'] },
  links: [['you', 'repo'], ['repo', 'test'], ['test', 'build'], ['build', 'reg'], ['reg', 'prod'], ['prod', 'users']],
  guess: { q: 'How will this change end?', a: [['The users get the new version', /"the new version"/], ['It stops at the tests', /1 test failed/], ['The update gets stuck, and the users notice nothing', /the update waits/], ['The shop goes down', /the shop is down/]], right: ({ change, probe }) => (change === 'good' ? 0 : change === 'test' ? 1 : probe === 'yes' ? 2 : 3) },
  run({ change, probe }) {
    const out = [
      step('Version 1 is live, and the users are happy. You have written something new.', { set: { prod: ['ok', '', ['v1', 'v1', 'v1']], users: ['ok', 'all is well'], you: ['work', 'commit 3f2a'] } }),
      step('You push your commit. That is the last thing you do by hand.', { cmd: 'git push', go: ['you', 'repo', 'commit 3f2a'], set: { repo: ['work', 'a workflow starts'], you: ['', ''] } }),
      step('GitHub starts a fresh, empty machine. It fetches your code, installs the libraries and runs the tests.', { cmd: 'npm ci && npm test', go: ['repo', 'test', '3f2a'], set: { repo: ['ok', '3f2a'], test: ['work', 'testing'] } }),
    ];
    if (change === 'test') return [...out, step('One test fails: a discount of 20% gives the wrong price.', { set: { test: ['bad', '1 test failed'] } }), step('The next jobs wait for this one, so they are skipped. The pipeline stops here.', { set: { build: ['off', 'skipped'], prod: ['ok', 'untouched', ['v1', 'v1', 'v1']] } }), step('You get a message after two minutes, and no user has noticed anything. That is what tests are for.', { cmd: 'gh run view --log-failed', go: ['test', 'you', 'failed'], set: { you: ['bad', 'fix it and push again'] }, end: 'good' })];
    out.push(step('All tests pass, so the next job may start. It builds an image and names it after the commit.', { cmd: 'docker build -t shop:3f2a .', go: ['test', 'build', 'passed'], set: { test: ['ok', 'passed'], build: ['work', 'building'] } }), step('The image goes to the registry. From now on, exactly this image is used, and nothing is built again.', { cmd: 'docker push shop:3f2a', go: ['build', 'reg', 'shop:3f2a'], set: { build: ['ok', 'done'], reg: ['ok', 'shop:3f2a'] } }), step('The last job tells Kubernetes to use the new image. It starts one new Pod next to the old ones.', { cmd: 'kubectl set image deploy/shop shop=shop:3f2a', go: ['reg', 'prod', 'shop:3f2a'], set: { prod: ['work', 'starting v2', ['v1', 'v1', 'v1', 'v2?']] } }));
    if (change === 'good') return [...out, step(probe === 'yes' ? 'The new Pod says "I am ready". Only now does an old one stop. Then the next one is replaced.' : 'The process of the new Pod has started, and without a probe that is good enough for Kubernetes. This time it goes well.', { set: { prod: ['work', 'replacing', ['v1', 'v1', 'v2']] } }), step('A few minutes after your push, everybody has the new version. Nobody saw an interruption.', { cmd: 'kubectl rollout status deploy/shop', go: ['prod', 'users', 'v2'], set: { prod: ['ok', '', ['v2', 'v2', 'v2']], users: ['ok', 'the new version'] }, end: 'good' })];
    out.push(step('The new version crashes, because a setting is missing. No test had looked at that.', { set: { prod: ['bad', 'v2 crashes', ['v1', 'v1', 'v1', 'v2!']] } }));
    if (probe === 'yes') return [...out, step('The new Pod never says "I am ready". So Kubernetes stops no old Pod. The update stands still.', { set: { prod: ['work', 'the update waits', ['v1', 'v1', 'v1', 'v2!']], users: ['ok', 'still on v1'] } }), step('The deploy job fails, and you roll back in peace. The users have noticed nothing. The probe was the last gate.', { cmd: 'kubectl rollout undo deploy/shop', set: { prod: ['ok', 'back to v1', ['v1', 'v1', 'v1']], you: ['bad', 'the deploy failed'] }, end: 'good' })];
    return [...out, step('Without a probe, a Pod counts as ready as soon as its process starts. For a moment it did. So Kubernetes goes on and replaces the good Pods.', { set: { prod: ['bad', 'all crash', ['v2!', 'v2!', 'v2!']] } }), step('The shop is down. The pipeline was green, and the users are the first to notice. Now switch the probe on and compare.', { go: ['prod', 'users', '503'], set: { users: ['bad', '503, the shop is down'] }, end: 'bad' })];
  },
};

const aws = {
  id: 'aws', cover: 'split', track: 'aws', title: 'A request on its way through AWS', lessons: ['aws-vpc', 'aws-scale', 'aws-ec2'],
  goal: 'See what a typical cloud setup is made of, and what happens when a part of it fails.',
  choices: [pick('event', 'What happens?', ['none', 'All is well'], ['zone', 'A data centre fails'], ['rush', 'Many visitors arrive'], ['route', 'The route is deleted'], ['db', 'The database is closed off'])],
  places: { you: ['Visitor', 1, 1, 'laptop'], igw: ['Internet gateway', 2, 1, 'gate'], lb: ['Load balancer', 3, 1, 'split'], a: ['Servers in zone a', 4, 1, 'rack'], b: ['Servers in zone b', 4, 2, 'rack'], db: ['Database, private', 5, 1, 'database'], asg: ['Auto Scaling', 3, 2, 'dial'] },
  links: [['you', 'igw'], ['igw', 'lb'], ['lb', 'a'], ['lb', 'b'], ['a', 'db'], ['b', 'db'], ['asg', 'b'], ['asg', 'a']],
  guess: { q: 'What will the visitors see in the end?', a: [['The shop, without a break', /Nobody notices that there are two|noticed nothing/], ['A slow shop, and then a fast one', /The shop is fast again/], ['A timeout', /Timed out/], ['An error page', /no database/]], right: ({ event }) => ({ none: 0, zone: 0, rush: 1, route: 2, db: 3 })[event] },
  run({ event }) {
    const base = step('A shop on AWS: two servers in two data centres, a load balancer in front, and a database behind them that nobody outside can reach.', { set: { a: ['ok', '', ['web-1']], b: ['ok', '', ['web-2']], db: ['ok', 'port 5432'], lb: ['ok', '2 healthy'], asg: ['', 'wants 2, has 2'] } });
    const enter = step('A visitor opens the shop. The request enters the network through the internet gateway.', { go: ['you', 'igw', 'GET /'], set: { you: ['work', 'waiting'], igw: ['ok', 'attached'] } });
    if (event === 'route') return [base, step('Somebody tidies up and deletes a route that looked unused: 0.0.0.0/0 to the gateway.', { cmd: 'aws ec2 delete-route --route-table-id rtb-0a11 --destination-cidr-block 0.0.0.0/0', set: { igw: ['bad', 'no route leads here'] } }), step('A visitor opens the shop. The request gets as far as the gate, and there the road ends.', { go: ['you', 'igw', 'GET /'], set: { you: ['work', 'waiting...'] } }), step('All servers are healthy, and still the shop is gone. The visitor sees a timeout. When something times out in the cloud, check the route and then the security group.', { cmd: 'aws ec2 describe-route-tables', set: { you: ['bad', 'Timed out'] }, end: 'bad' })];
    const mid = [base, enter, step('The load balancer knows which servers are healthy. It picks one of them.', { go: [['igw', 'lb', 'GET /'], ['lb', 'a', 'GET /']], set: { a: ['work', 'working', ['web-1']] } })];
    if (event === 'db') return [...mid, step('The server asks the database. But its security group no longer allows the web servers.', { go: ['a', 'db', 'port 5432'], set: { db: ['bad', 'port closed'] } }), step('The page comes back with an error. Notice the difference: here you do get an answer, so the way from the internet to the server is fine. The problem is behind it.', { cmd: 'aws ec2 describe-security-groups', go: ['a', 'you', '500'], set: { a: ['bad', 'no database', ['web-1']], you: ['bad', '500'] }, end: 'bad' })];
    mid.push(step('The server gets the products from the database. That works, because the database trusts the security group of the web servers.', { go: ['a', 'db', 'port 5432'] }), step('The answer goes back the same way.', { go: [['db', 'a', 'products'], ['a', 'you', '200']], set: { a: ['ok', '', ['web-1']], you: ['ok', 'the shop'] } }));
    if (event === 'none') return [...mid, step('The next visitor gets the other server. Nobody notices that there are two.', { go: [['you', 'lb', 'GET /'], ['lb', 'b', 'GET /'], ['b', 'you', '200']], end: 'good' })];
    if (event === 'zone') return [...mid, step('Zone a loses its power, and web-1 is gone.', { set: { a: ['off', 'no power', []], asg: ['bad', 'wants 2, has 1'] } }), step('The next health check fails. The load balancer sends everyone to zone b.', { go: [['you', 'lb', 'GET /'], ['lb', 'b', 'GET /']], set: { lb: ['work', '1 healthy'], b: ['work', 'serves everyone', ['web-2']] } }), step('The Auto Scaling group sees one server too few. It starts a new one in the zone that still works.', { go: ['asg', 'b', 'web-3'], set: { b: ['ok', '', ['web-2', 'web-3']], asg: ['ok', 'wants 2, has 2'], lb: ['ok', '2 healthy'] } }), step('A whole data centre failed, and the shop stayed open. With only one server, it would have been closed.', { set: { you: ['ok', 'noticed nothing'] }, end: 'good' })];
    return [...mid, step('A newspaper writes about the shop. Thousands of visitors come, and both servers are at 100%.', { go: [['you', 'lb', '1000 x GET /'], ['lb', 'a', '500 x'], ['lb', 'b', '500 x']], set: { a: ['bad', 'CPU 100%', ['web-1']], b: ['bad', 'CPU 100%', ['web-2']], you: ['bad', 'slow'] } }), step('The scaling policy says: keep the CPU at 50%. So the group now wants 4 servers.', { set: { asg: ['work', 'wants 4, has 2'] } }), step('Two more servers start and take their share.', { go: [['asg', 'a', 'web-3'], ['asg', 'b', 'web-4']], set: { a: ['ok', 'CPU 50%', ['web-1', 'web-3']], b: ['ok', 'CPU 50%', ['web-2', 'web-4']], asg: ['ok', 'wants 4, has 4'], lb: ['ok', '4 healthy'] } }), step('The shop is fast again. At night, when the visitors have left, the group removes the two extra servers, and you stop paying for them.', { set: { you: ['ok', 'fast'] }, end: 'good' })];
  },
};

const terraform = {
  id: 'terraform', cover: 'plan', track: 'terraform', title: 'How Terraform decides what to change', lessons: ['tf-first', 'tf-refactor', 'tf-import'],
  goal: 'See how code, state and cloud are compared, and learn to read a plan.',
  choices: [pick('change', 'What happens?', ['new', 'You add a server'], ['tag', 'You change its tag'], ['ami', 'You change its image'], ['drift', 'Someone clicks in the cloud'], ['gone', 'You delete the block'])],
  places: { code: ['Code: what you want', 1, 1, 'code'], state: ['State: what it remembers', 1, 2, 'notebook'], plan: ['terraform plan', 2, 1, 'plan'], apply: ['terraform apply', 3, 1, 'button'], cloud: ['Cloud: what exists', 4, 1, 'cloud'] },
  links: [['code', 'plan'], ['state', 'plan'], ['cloud', 'plan'], ['plan', 'apply'], ['apply', 'cloud'], ['apply', 'state']],
  guess: { q: 'What will the plan say?', a: [['Nothing to do', /(?!)/], ['Create a server', /\+ 1 to add/], ['Change the server while it runs', /"~ 1 to change"/], ['Destroy the server and create a new one', /1 to replace/], ['Destroy the server', /- 1 to destroy/]], right: ({ change }) => ({ new: 1, tag: 2, drift: 2, ami: 3, gone: 4 })[change] },
  run({ change }) {
    const fresh = change === 'new';
    const start = fresh ? step('You write a server into your code. It exists nowhere else yet.', { set: { code: ['work', 'web, small'], state: ['', 'empty'], cloud: ['', 'empty'] } }) : step('Everything matches: the code describes a server, the state remembers it, and it exists in the cloud.', { set: { code: ['ok', 'web, small'], state: ['ok', 'web = i-0a7e'], cloud: ['ok', 'i-0a7e, small'] } });
    const what = {
      tag: step('You add a tag to the server in your code.', { set: { code: ['work', 'web, small, tag: shop'] } }),
      ami: step('You choose a newer image for the server in your code. It is one short line.', { set: { code: ['work', 'web, small, new image'] } }),
      drift: step('A colleague opens the web console and makes the server bigger. Nobody tells you.', { set: { cloud: ['bad', 'i-0a7e, LARGE'] } }),
      gone: step('You remove the block of the server from your code.', { set: { code: ['work', 'nothing'] } }),
    }[change];
    const compare = step('The plan compares all three. It looks at the real cloud first, so it also notices what others have done.', { cmd: 'terraform plan', go: [['cloud', 'plan', 'what exists'], ['state', 'plan', 'what I know'], ['code', 'plan', 'what you want']], set: { plan: ['work', 'comparing'] } });
    const [sign, verdict, bad] = { new: ['+ 1 to add', 'A plus means: create. Nothing has happened yet. A plan never changes anything.'], tag: ['~ 1 to change', 'A tilde means: change it in place. The server keeps running.'], ami: ['-/+ 1 to replace', 'Look out. An image cannot be changed on a running server. "-/+" means: destroy it, and create a new one. Whatever is on its disk will be lost.', true], drift: ['~ 1 to change', 'The code says small, and the cloud says large. This difference is called drift. Terraform wants to make the cloud match the code again.'], gone: ['- 1 to destroy', 'A minus means: destroy. For Terraform, "not in the code" means "should not exist".', true] }[change];
    const out = [start, ...(what ? [what] : []), compare, step(verdict, { set: { plan: [bad ? 'bad' : 'work', sign] } }), step('You have read the plan and you agree, so you apply it.', { cmd: 'terraform apply', go: [['plan', 'apply', sign], ['apply', 'cloud', sign]], set: { apply: ['work', 'yes'] } })];
    const done = { new: ['web, small', 'web = i-0a7e', 'i-0a7e, small'], tag: ['web, small, tag: shop', 'web = i-0a7e', 'i-0a7e, small, shop'], ami: ['web, small, new image', 'web = i-0f99', 'i-0f99, small, empty disk'], drift: ['web, small', 'web = i-0a7e', 'i-0a7e, small'], gone: ['nothing', 'empty', 'empty'] }[change];
    const last = { new: 'The server exists, and the state remembers its ID. A second plan now says "No changes".', tag: 'A small change without any interruption. The plan told you so before.', ami: 'The new server has a new ID and an empty disk. One short line of code did that. This is why you read the plan every time.', drift: 'The server is small again. If it really has to be large, write that into the code. The code decides, not the last click.', gone: 'The server is gone. For things that must never disappear, add prevent_destroy to the code.' }[change];
    return [...out, step('Terraform changes the cloud and writes down the result in its state.', { go: ['apply', 'state', 'result'], set: { apply: ['ok', 'done'], code: ['ok', done[0]], state: ['ok', done[1]], cloud: [change === 'ami' ? 'bad' : change === 'gone' ? 'off' : 'ok', done[2]] } }), step(last, { set: { plan: ['ok', 'No changes'] }, end: change === 'ami' ? 'bad' : 'good' })];
  },
};

const alert = {
  id: 'alerts', cover: 'bell', track: 'monitoring', title: 'From a metric to a ringing phone', lessons: ['prom-alert', 'prom-query'],
  goal: 'Find out why a good alert waits a little, and why it must not wait too long.',
  choices: [pick('errors', 'The errors', ['spike', 'Last 2 minutes'], ['real', 'Do not stop']), pick('wait', 'The rule waits', ['0', 'Not at all'], ['10', '10 minutes'], ['120', '2 hours'])],
  places: { app: ['Shop', 1, 1, 'app'], prom: ['Prometheus', 2, 1, 'chart'], rule: ['Alert rule', 3, 1, 'hourglass'], am: ['Alertmanager', 4, 1, 'bell'], you: ['Your phone', 5, 1, 'phone'] },
  links: [['app', 'prom'], ['prom', 'rule'], ['rule', 'am'], ['am', 'you']],
  guess: { q: 'The errors begin at 03:05. When will your phone ring?', a: [['Not at all', /still asleep/], ['At 03:05', /calls you\. It is 03:05/], ['At 03:15', /calls you\. It is 03:15/], ['At 05:05', /calls you\. It is 05:05/]], right: ({ errors, wait }) => (wait === '0' ? 1 : errors === 'spike' ? 0 : wait === '10' ? 2 : 3) },
  run({ errors, wait }) {
    const w = Number(wait);
    const real = errors === 'real';
    const out = [
      step('It is 03:00. The shop counts its requests and errors. Prometheus visits it every 15 seconds and reads the numbers.', { go: ['app', 'prom', 'errors: 0.1%'], set: { app: ['ok', '0.1% errors'], prom: ['ok', 'stores the numbers'], rule: ['ok', w ? `over 5% for ${w} min?` : 'over 5%?'], you: ['', 'you are asleep'] } }),
      step('At 03:05, something goes wrong. Now 8 of 100 orders fail.', { go: ['app', 'prom', 'errors: 8%'], set: { app: ['bad', '8% errors'] } }),
      step(w ? `The rule is true: more than 5%. But it says "for: ${w === 120 ? '2h' : '10m'}", so it waits before it calls anyone. This state is called "pending".` : 'The rule is true: more than 5%. It has no waiting time, so it fires at once.', { go: ['prom', 'rule', '8% > 5%'], set: { rule: [w ? 'work' : 'bad', w ? 'pending' : 'FIRING'] } }),
    ];
    const ring = (time) => step(`Alertmanager gets the alert, puts it together with similar ones, and calls you. It is ${time}.`, { go: [['rule', 'am', 'HighErrorRatio'], ['am', 'you', 'Customers see errors']], set: { rule: ['bad', 'FIRING'], am: ['work', '1 alert'], you: ['bad', 'RINGING'] } });
    if (!real) {
      const over = { set: { app: ['ok', '0.1% errors'], rule: ['ok', 'quiet'], am: ['', ''] } };
      if (!w) return [...out, ring('03:05'), step('At 03:07 it is all over. A server had restarted. You get up, look at healthy graphs and cannot sleep any more.', over), step('If this happens every night, people start to ignore the phone. Then the real alarm is missed too. Let the rule wait 10 minutes.', { set: { you: ['bad', 'tired and annoyed'] }, end: 'bad' })];
      return [...out, step('At 03:07 it is all over. A server had restarted. The condition is no longer true, so the rule forgets about it.', over), step('Your phone stays silent, and that is right. Nobody could have done anything. You can still see the spike in the graph tomorrow.', { set: { you: ['ok', 'still asleep'] }, end: 'good' })];
    }
    if (w === 120) return [...out, step('03:30, 04:00, 04:30. Every minute, customers lose their orders. The rule is still waiting.', { set: { app: ['bad', '8% errors, for 90 min'], rule: ['work', 'pending'] } }), ring('05:05'), step('You were called two hours too late. A long wait keeps the phone quiet, also when it should ring.', { end: 'bad' })];
    return [...out, ...(w ? [step('Ten minutes later the errors are still there. This is not a short hiccup.', { go: ['app', 'prom', 'errors: 8%'], set: { rule: ['bad', 'FIRING'] } })] : []), ring(w ? '03:15' : '03:05'), step(w ? 'It is worth getting up for this one: customers are affected, and it does not go away by itself. You roll back the last release.' : 'This time the alarm is right. But the same rule would also wake you for every short hiccup. Choose "Last 2 minutes" and see.', { cmd: 'kubectl rollout undo deploy/shop', set: { you: ['work', 'fixing it'] } }), step('The errors stop, and the alert ends by itself.', { go: ['app', 'prom', 'errors: 0.1%'], set: { app: ['ok', '0.1% errors'], rule: ['ok', 'quiet'], am: ['ok', 'resolved'], you: ['ok', 'back to bed'] }, end: 'good' })];
  },
};

export const SCENES = [web, git, build, run, k8s, cicd, aws, terraform, alert];
export const sceneFor = (id) => SCENES.find((s) => s.id === id);
export const sceneOf = (lesson) => SCENES.find((s) => s.lessons[0] === lesson) ?? SCENES.find((s) => s.lessons.includes(lesson));
export const placesOf = (scene, choice) => (typeof scene.places === 'function' ? scene.places(choice) : scene.places);
export const linksOf = (scene, choice) => (typeof scene.links === 'function' ? scene.links(choice) : scene.links);

// The full picture after each step, so going back is as simple as going forward.
export function frames(scene, choice) {
  const now = Object.fromEntries(Object.keys(placesOf(scene, choice)).map((k) => [k, ['', '', []]]));
  return scene.run(choice).map((s) => {
    for (const [k, [status, text, items]] of Object.entries(s.set ?? {})) now[k] = [status, text, items ?? []];
    return { ...s, go: !s.go ? [] : Array.isArray(s.go[0]) ? s.go : [s.go], places: structuredClone(now) };
  });
}
