// How the pieces work together: whole systems, told as scenes (see scenes.js for the format of a scene).
// pieces: for each place, what it does, what would happen without it, how it is paid, its name in code, and a lesson.
import { step, pick } from './scenes.js';

const grow = {
  id: 'grow', cover: 'server', track: 'linux', title: 'From one server to many', lessons: ['linux-services', 'aws-ec2', 'aws-scale'],
  goal: 'Nearly every system starts on one machine. See what each next piece is good for.',
  choices: [pick('size', 'The shop runs on', ['one', 'One server'], ['split', 'A server and a database'], ['many', 'Several servers']), pick('event', 'What happens?', ['none', 'A normal day'], ['crash', 'A web server dies'], ['busy', 'Ten times the visitors'])],
  places: ({ size }) => ({
    users: ['Visitors', 1, 1, 'users'],
    ...(size === 'many' ? { lb: ['Load balancer', 2, 1, 'split'], web: ['Web server 1', 3, 1, 'server'], web2: ['Web server 2', 3, 2, 'server'], db: ['Database', 4, 1, 'database'] }
      : size === 'split' ? { web: ['Web server', 2, 1, 'server'], db: ['Database', 3, 1, 'database'] } : { web: ['One server: app and database', 2, 1, 'server'] }),
  }),
  links: ({ size }) => (size === 'many' ? [['users', 'lb'], ['lb', 'web'], ['lb', 'web2'], ['web', 'db'], ['web2', 'db']] : size === 'split' ? [['users', 'web'], ['web', 'db']] : [['users', 'web']]),
  guess: { q: 'What will the visitors notice?', a: [['Nothing', /Nobody noticed/], ['The shop is down, the orders are safe', /orders are safe/], ['The shop is down, and the orders are lost', /orders are gone/], ['The shop is very slow', /took 20 seconds/]], right: ({ size, event }) => (event === 'none' ? 0 : event === 'crash' ? { one: 2, split: 1, many: 0 }[size] : size === 'many' ? 0 : 3) },
  run({ size, event }) {
    const many = size === 'many';
    const store = size === 'one' ? 'web' : 'db';
    const out = [step({ one: 'Everything is on one server: the web pages, the app and the database. It is cheap and easy to understand.', split: 'The database has moved to a machine of its own. The web server only does the web pages now.', many: 'Two equal web servers stand behind a load balancer. Both use the same database.' }[size], { set: { web: ['ok', 'running'], ...(many ? { web2: ['ok', 'running'], lb: ['ok', '2 targets'] } : {}), ...(size !== 'one' ? { db: ['ok', 'has the orders'] } : {}) } })];
    out.push(step('A visitor opens the shop and orders something.', { go: many ? [['users', 'lb', 'order'], ['lb', 'web', 'order'], ['web', 'db', 'save']] : size === 'split' ? [['users', 'web', 'order'], ['web', 'db', 'save']] : ['users', 'web', 'order'], set: { users: ['work', 'ordering'], [store]: ['ok', '1 new order'] } }));
    if (event === 'none') return [...out, step('The order is saved and the page comes back.', { set: { users: ['ok', 'thank you!'] } }), step(`Nobody noticed anything special. On a quiet day all three designs work equally well${size === 'one' ? ', and this one costs the least' : ''}. The difference shows when something goes wrong.`, { end: 'good' })];
    if (event === 'crash') {
      out.push(step('The disk of the web server breaks. The machine is gone.', { set: { web: ['off', 'dead'] } }));
      if (size === 'one') return [...out, step('The next visitor gets no answer.', { go: ['users', 'web', 'GET /'], set: { users: ['bad', 'no connection'] } }), step('The database was on the same disk. Without a backup from another place, the orders are gone. One machine means that everything ends together.', { end: 'bad' })];
      if (size === 'split') return [...out, step('The next visitor gets no answer.', { go: ['users', 'web', 'GET /'], set: { users: ['bad', 'no connection'] } }), step('The shop is down until somebody sets up a new web server. But the database is on another machine, so the orders are safe.', { set: { db: ['ok', 'has all orders'] }, end: 'bad' })];
      return [...out, step('The load balancer asks each server every few seconds whether it is well. This one no longer answers, so it gets no more visitors.', { go: ['lb', 'web', 'are you well?'], set: { lb: ['work', '1 target'] } }), step('All requests go to the other server.', { go: [['users', 'lb', 'GET /'], ['lb', 'web2', 'GET /']], set: { web2: ['ok', 'does all the work'], users: ['ok', 'shopping'] } }), step('Nobody noticed. You replace the broken server tomorrow, after breakfast. Or an auto scaling group does it for you, right now.', { set: { web: ['work', 'being replaced'] }, end: 'good' })];
    }
    out.push(step('A famous person mentions the shop. Ten times as many visitors come.', { set: { users: ['work', 'x 10'], web: ['work', 'CPU 100%'], ...(many ? { web2: ['work', 'CPU 90%'] } : {}) } }));
    if (many) return [...out, step('The load balancer spreads the visitors. Auto scaling sees the busy servers and starts more of the same kind.', { go: [['lb', 'web', 'half'], ['lb', 'web2', 'half']], set: { web: ['ok', 'and 3 more'], web2: ['ok', 'and 3 more'], lb: ['ok', '8 targets'] } }), step('Nobody noticed, except your bill. Tonight the extra servers go away again. Now watch the database: it is still only one, and will be the next narrow place.', { set: { users: ['ok', 'shopping'], db: ['work', 'busy'] }, end: 'good' })];
    return [...out, step('Only one server does the work. The requests wait in a line.', { go: ['users', 'web', 'GET /'], set: { web: ['bad', 'overloaded'] } }), step('Each page took 20 seconds, and most visitors left. You can buy a bigger server, but you have to switch it off for that, and there is always a largest one.', { set: { users: ['bad', 'too slow'] }, end: 'bad' })];
  },
  pieces: {
    lb: ['Spreads the visitors over all healthy servers.', 'Visitors would have to know the address of each server.', 'By the hour, plus a little for the traffic. Also when nobody comes.', 'aws_lb', 'aws-scale'],
    web: ['Runs your app and answers the requests.', 'Nothing to see at all.', 'By the second while it runs, by its size.', 'aws_instance', 'aws-ec2'],
    web2: ['The same app once more, so that one can break.', 'Each repair and each update is a break for your visitors.', 'The same again. Safety costs double here.', 'aws_autoscaling_group', 'aws-scale'],
    db: ['Keeps what must not be lost: orders, customers, stock.', 'Each web server would have its own, different orders.', 'By the hour for its size, plus the disk and the backups.', 'aws_db_instance', 'docker-network'],
  },
  yes: ['One server: a first version, a tool for your team, a hobby project.', 'Several servers: people pay you, or somebody would be woken up when it is down.'],
  no: ['Do not start with the big one. Each piece has to be paid, updated and understood.'],
};

const site = {
  id: 'static', cover: 'globe', track: 'aws', title: 'A website without a server', lessons: ['aws-s3', 'tf-write'],
  goal: 'Files in a bucket, copies all over the world. This is how many company websites run.',
  choices: [pick('who', 'Who comes?', ['first', 'The first visitor'], ['next', 'The thousandth visitor'], ['old', 'A visitor after your upload'], ['new', 'The same, and you cleared the cache'], ['direct', 'Someone who skips the CDN'])],
  places: { you: ['You', 4, 2, 'laptop'], users: ['Visitor in Sydney', 1, 1, 'laptop'], dns: ['DNS', 1, 2, 'book'], cdn: ['CDN, copy in Sydney', 2, 1, 'globe'], bucket: ['Bucket in Ireland', 4, 1, 'bucket'] },
  links: [['users', 'dns'], ['users', 'cdn'], ['cdn', 'bucket'], ['you', 'bucket']],
  guess: { q: 'What does the visitor get?', a: [['The page, all the way from the bucket', /fetched from the bucket/], ['The page, from a copy nearby', /straight from the copy/], ['An old version of the page', /still the old page/], ['An error', /AccessDenied/]], right: ({ who }) => ({ first: 0, next: 1, old: 2, new: 0, direct: 3 })[who] },
  run({ who }) {
    const out = [step(who === 'old' || who === 'new' ? 'You have changed the page and uploaded it again. The bucket has version 2 now.' : 'You upload finished files: HTML, pictures, scripts. No program has to run for them.', { cmd: 'aws s3 sync ./site s3://books-example-site', go: ['you', 'bucket', 'files'], set: { bucket: ['ok', who === 'old' || who === 'new' ? 'version 2' : 'version 1'], ...(who === 'first' ? {} : { cdn: ['ok', 'has version 1'] }) } })];
    if (who === 'new') out.push(step('And you tell the CDN to forget its copies. This is called an invalidation.', { cmd: 'aws cloudfront create-invalidation --distribution-id E1EXAMPLE --paths "/*"', set: { cdn: ['', 'empty'] } }));
    if (who === 'direct') return [...out, step('Somebody has found out the name of the bucket, and asks it directly.', { go: ['users', 'bucket', 'GET index.html'], set: { users: ['work', 'no CDN for me'] } }), step('The bucket is closed to the public. Its policy names only one reader: your CDN. The answer is AccessDenied.', { go: ['bucket', 'users', '403'], set: { bucket: ['bad', 'only for the CDN'], users: ['bad', 'AccessDenied'] } }), step('That is how you want it. Open buckets are one of the most common ways to lose data.', { end: 'bad' })];
    out.push(step('A visitor in Sydney types your address. DNS does not answer with the bucket, but with the nearest place of the CDN.', { go: [['users', 'dns', 'where?'], ['dns', 'users', 'Sydney']], set: { users: ['work', 'books.example'], dns: ['ok', 'nearest: Sydney'] } }));
    out.push(step('The visitor asks the CDN. It answers in a few milliseconds, because it is in the same city.', { go: ['users', 'cdn', 'GET /'], set: { cdn: ['work', who === 'first' || who === 'new' ? 'no copy here' : 'I have a copy'] } }));
    if (who === 'first' || who === 'new') return [...out, step('There is no copy yet, so the CDN gets the page from Ireland, on the other side of the world. It keeps a copy.', { go: [['cdn', 'bucket', 'GET /'], ['bucket', 'cdn', 'the page']], set: { cdn: ['ok', who === 'new' ? 'has version 2' : 'has version 1'] } }), step(`This one page was fetched from the bucket, and took about half a second${who === 'new' ? '. It is the new version' : ''}. Everyone after that gets it at once.`, { go: ['cdn', 'users', 'the page'], set: { users: ['ok', who === 'new' ? 'version 2' : 'version 1'] }, end: 'good' })];
    if (who === 'next') return [...out, step('The page comes straight from the copy. The bucket in Ireland does not even hear about it.', { go: ['cdn', 'users', 'the page'], set: { users: ['ok', 'version 1'], cdn: ['ok', 'has version 1'] } }), step('Whether ten or ten million people come: you have nothing to scale and nothing to restart.', { end: 'good' })];
    return [...out, step('It still has its copy, and it is allowed to use it for a day. It does not know that you have changed something.', { go: ['cdn', 'users', 'the page'], set: { users: ['bad', 'version 1'], cdn: ['work', 'has version 1'] } }), step('The visitor sees still the old page, and you do not understand why. After an upload, clear the cache, or give changed files a new name.', { end: 'bad' })];
  },
  pieces: {
    dns: ['Turns the name of your site into an address.', 'People would have to type numbers.', 'A small amount per month for each domain.', 'aws_route53_record', 'linux-services'],
    cdn: ['Keeps copies near your visitors, and does the https.', 'It works, but is slow far away, and the bucket would have to be open to everyone.', 'By the traffic. For a small site often nothing.', 'aws_cloudfront_distribution', 'aws-s3'],
    bucket: ['Stores the files. It cannot run a program.', 'You would need a server just to hand out files.', 'By the stored gigabytes and the requests. Usually cents.', 'aws_s3_bucket', 'aws-s3'],
  },
  yes: ['Company pages, blogs, documentation, and the front part of an app that runs in the browser.'],
  no: ['Pages that a server has to put together for each visitor. Combine it with an API for that.'],
};

const threetier = {
  id: 'threetier', cover: 'split', track: 'aws', title: 'The classic: three layers in two zones', lessons: ['aws-vpc', 'tf-network', 'aws-scale'],
  goal: 'Web, app and database in a private network, built so that a whole building can fail.',
  choices: [pick('zones', 'You use', ['two', 'Two zones'], ['one', 'One zone']), pick('event', 'What happens?', ['none', 'A normal day'], ['zone', 'Zone a loses power'], ['attack', 'Somebody attacks the database'])],
  places: ({ zones }) => ({ users: ['Internet', 1, 1, 'users'], lb: ['Load balancer, public', 2, 1, 'split'], a: ['Servers in zone a, private', 3, 1, 'server'], db: ['Database in zone a, private', 4, 1, 'database'], ...(zones === 'two' ? { b: ['Servers in zone b, private', 3, 2, 'server'], db2: ['Standby in zone b, private', 4, 2, 'database'] } : {}) }),
  links: ({ zones }) => [['users', 'lb'], ['lb', 'a'], ['a', 'db'], ...(zones === 'two' ? [['lb', 'b'], ['b', 'db'], ['db', 'db2']] : [])],
  guess: { q: 'How does it end?', a: [['Everything works', /All layers did their part/], ['A short interruption', /one or two minutes/], ['Down for a long time', /until the power is back/], ['The attacker gets nowhere', /There is no way in/]], right: ({ zones, event }) => (event === 'none' ? 0 : event === 'attack' ? 3 : zones === 'two' ? 1 : 2) },
  run({ zones, event }) {
    const two = zones === 'two';
    const out = [step(two ? 'A zone is one or more data centres with their own power. You have put everything into two of them.' : 'Everything is in one zone. That is cheaper, and for now it looks just the same.', { set: { lb: ['ok', two ? '4 targets' : '2 targets'], a: ['ok', '2 servers'], db: ['ok', 'in use'], ...(two ? { b: ['ok', '2 servers'], db2: ['ok', 'copies everything'] } : {}) } })];
    if (event === 'attack') return [...out, step('Somebody on the internet scans for open databases. They look for port 5432 at your address.', { go: ['users', 'lb', 'port 5432'], set: { users: ['work', 'port 5432?'] } }), step('Only the load balancer has a public address. Its security group allows port 443 and nothing else.', { set: { lb: ['ok', 'only 443'], users: ['bad', 'no answer'] } }), step('The database is in a private subnet. It has no public address, and its security group only knows the servers. There is no way in from outside.', { set: { db: ['ok', 'only for the servers'] }, end: 'good' })];
    out.push(step('A visitor comes to the load balancer, the only door to the internet. It chooses a server.', { go: [['users', 'lb', 'GET /'], ['lb', 'a', 'GET /']], set: { users: ['work', 'loading'] } }), step('The server asks the database, and answers.', { go: [['a', 'db', 'query'], ['db', 'a', 'rows']], set: { users: ['ok', 'shopping'] } }));
    if (event === 'none') return [...out, step(`All layers did their part. Each one only talks to its neighbour: internet, load balancer, servers, database.${two ? ' Meanwhile the standby copies every change.' : ''}`, { ...(two ? { go: ['db', 'db2', 'copy'] } : {}), end: 'good' })];
    out.push(step('A digger cuts a cable. Zone a has no power.', { set: { a: ['off', 'no power'], db: ['off', 'no power'], users: ['bad', 'error'] } }));
    if (!two) return [...out, step('The load balancer has nobody left to send the visitors to. It answers 503.', { go: ['lb', 'users', '503'], set: { lb: ['bad', '0 targets'] } }), step('You can only wait until the power is back. It can take minutes or a whole day. Nothing is broken in your code, but your shop is closed.', { end: 'bad' })];
    return [...out, step('The load balancer sees that the servers in zone a are silent, and uses zone b.', { go: ['lb', 'b', 'GET /'], set: { lb: ['ok', '2 targets'], b: ['ok', 'does all the work'] } }), step('AWS turns the standby into the main database. The address stays the same, so the servers simply connect again.', { go: ['b', 'db2', 'query'], set: { db2: ['ok', 'is the main one now'] } }), step('For one or two minutes there were errors. Then everything works again, without a person doing anything, and no order is lost.', { set: { users: ['ok', 'shopping'] }, end: 'good' })];
  },
  pieces: {
    lb: ['The only door to the internet. It also does the https.', 'Each server would need a public address and its own certificate.', 'By the hour, plus the traffic.', 'aws_lb', 'aws-scale'],
    a: ['Run the app. They stand in private subnets.', 'No shop.', 'By the second, by size.', 'aws_autoscaling_group', 'aws-scale'],
    b: ['The same in another building.', 'One power cut, and the shop is closed.', 'If each zone must be able to carry everything alone, about double.', 'aws_subnet', 'tf-network'],
    db: ['Keeps the data. Only the servers may talk to it.', 'Each server would have its own truth.', 'By the hour, plus disk and backups.', 'aws_db_instance', 'aws-vpc'],
    db2: ['Gets each change at the same moment. It waits for its turn.', 'You would restore a backup, and lose what came after it.', 'About as much as the main one. You cannot read from this kind of standby.', 'multi_az = true', 'aws-vpc'],
  },
  yes: ['Shops, booking systems, company software: anything with users, rules and a database.'],
  no: ['A page that hardly changes. Or a tiny API, which is cheaper without servers.'],
};

const serverless = {
  id: 'serverless', cover: 'func', track: 'aws', title: 'An API without servers', lessons: ['aws-lambda', 'aws-iam'],
  goal: 'Your code only runs when somebody asks for it. See when that is great, and when it is not.',
  choices: [pick('load', 'How many orders come?', ['one', 'One'], ['many', 'A thousand at once'], ['none', 'None, it is night']), pick('work', 'One order takes', ['short', 'Half a second'], ['long', '20 minutes'])],
  places: { users: ['Customers', 1, 1, 'phone'], api: ['API Gateway', 2, 1, 'door'], fn: ['Lambda function', 3, 1, 'func'], table: ['DynamoDB table', 4, 1, 'database'], role: ['IAM role', 3, 2, 'notebook'] },
  links: [['users', 'api'], ['api', 'fn'], ['fn', 'table'], ['role', 'fn']],
  guess: { q: 'What does AWS run for you?', a: [['One copy of your code', /One copy did the work/], ['A thousand copies', /1,000 copies/], ['Nothing, and you pay nothing', /costs you nothing/], ['One that is stopped halfway', /stopped after 15 minutes/]], right: ({ load, work }) => (load === 'none' ? 2 : work === 'long' ? 3 : load === 'many' ? 1 : 0) },
  run({ load, work }) {
    const out = [step('You have uploaded a function. There is no server for it. The code just lies there.', { set: { fn: ['', 'asleep'], role: ['ok', 'may write to orders'], table: ['', 'orders'] } })];
    if (load === 'none') return [...out, step('It is three in the morning. Nobody orders anything.', { set: { users: ['', 'asleep'] } }), step('No request, no copy. An idle server would cost the same as at noon, but idle code costs you nothing.', { end: 'good' })];
    const many = load === 'many';
    out.push(step(many ? 'A sale begins. A thousand people press the button in the same second.' : 'A customer orders something. The app sends the order to your API.', { go: ['users', 'api', many ? '1,000 orders' : 'POST /orders'], set: { users: ['work', many ? '1,000 orders' : 'ordering'], api: ['work', 'who may do this?'] } }), step('API Gateway checks the request and calls the function.', { go: ['api', 'fn', 'event'], set: { api: ['ok', 'passed on'], fn: ['work', 'starting'] } }));
    if (work === 'long') return [...out, step('This order needs a big calculation. API Gateway waits 30 seconds at most, and then tells the customer that it failed.', { go: ['api', 'users', '503'], set: { users: ['bad', 'Service Unavailable'], fn: ['work', 'still calculating'] } }), step('The function works on. But no Lambda function may run longer than a quarter of an hour, so it is stopped after 15 minutes. The result is lost. Work like this belongs into a container or a batch job.', { set: { fn: ['bad', 'Task timed out'] }, end: 'bad' })];
    if (many) return [...out, step('One copy handles one request at a time. So AWS starts one copy for each: 1,000 copies within seconds.', { set: { fn: ['work', 'x 1,000'] } }), step('All of them write into the table, which is made for this. A classic database would run out of connections here.', { go: ['fn', 'table', '1,000 items'], set: { table: ['ok', '1,000 new orders'] } }), step('Everyone gets an answer, and a minute later all the copies are gone. New accounts have a limit for copies at once, so ask for more before the sale.', { go: ['api', 'users', '201'], set: { users: ['ok', 'thank you!'], fn: ['', 'asleep'] }, end: 'good' })];
    return [...out, step('The first call after a break takes a little longer, because AWS has to unpack your code. This is called a cold start.', { set: { fn: ['work', 'cold start'] } }), step('The function saves the order. It may do that because its role allows it.', { go: ['fn', 'table', 'order 1'], set: { fn: ['ok', 'done'], table: ['ok', '1 new order'] } }), step('One copy did the work, for half a second. That is all you pay for.', { go: [['fn', 'api', '201'], ['api', 'users', '201']], set: { users: ['ok', 'thank you!'] }, end: 'good' })];
  },
  pieces: {
    api: ['Gives your function a web address. It checks who calls, and how often.', 'The function would be there, but nobody could reach it from the web.', 'By the request.', 'aws_apigatewayv2_api', 'aws-lambda'],
    fn: ['Your code. AWS starts as many copies as are needed.', 'You would run a server all day, for a few orders.', 'By the request, and by the time it runs.', 'aws_lambda_function', 'aws-lambda'],
    role: ['Says what the function may do, for example write to this one table.', 'AccessDenied at the first order.', 'Nothing.', 'aws_iam_role', 'aws-iam'],
    table: ['Stores the orders. It has no server that you can see.', 'A function forgets everything when it ends.', 'By the request and the stored gigabytes.', 'aws_dynamodb_table', 'aws-lambda'],
  },
  yes: ['Work that comes in waves, or rarely: forms, webhooks, resizing pictures, small APIs.'],
  no: ['Long calculations, connections that stay open, and steady heavy load, where servers are cheaper.'],
};

const queue = {
  id: 'queue', cover: 'queue', shows: '3 messages', track: 'aws', title: 'Work that can wait: a queue', lessons: ['aws-lambda', 'prom-alert'],
  goal: 'Let two parts of a system work together without depending on each other every second.',
  choices: [pick('way', 'The shop sends e-mails', ['queue', 'Through a queue'], ['direct', 'By itself, at once']), pick('event', 'What happens?', ['none', 'All is well'], ['down', 'The mail service is down'], ['bad', 'One address is broken'])],
  places: ({ way }) => (way === 'queue' ? { users: ['Customer', 1, 1, 'phone'], shop: ['Shop', 2, 1, 'app'], q: ['Queue', 3, 1, 'queue'], worker: ['Worker', 4, 1, 'server'], mail: ['Mail service', 4, 2, 'tray'], dead: ['Dead letter queue', 3, 2, 'folder'] } : { users: ['Customer', 1, 1, 'phone'], shop: ['Shop', 2, 1, 'app'], mail: ['Mail service', 3, 1, 'tray'] }),
  links: ({ way }) => (way === 'queue' ? [['users', 'shop'], ['shop', 'q'], ['q', 'worker'], ['worker', 'mail'], ['q', 'dead']] : [['users', 'shop'], ['shop', 'mail']]),
  guess: { q: 'What does the customer notice?', a: [['The order works, the e-mail comes', /the e-mail is there/], ['The order works, the e-mail comes later', /An hour later/], ['The order works, and one e-mail is set aside', /set it aside/], ['The order fails', /Something went wrong/]], right: ({ way, event }) => (event === 'none' ? 0 : way === 'direct' ? 3 : event === 'down' ? 1 : 2) },
  run({ way, event }) {
    const out = [step('A customer orders a book. The shop saves the order, and should also send an e-mail.', { go: ['users', 'shop', 'order'], set: { users: ['work', 'ordering'], shop: ['work', 'saving'] } })];
    if (way === 'direct') {
      out.push(step('The shop calls the mail service and waits for its answer. The customer waits too.', { go: ['shop', 'mail', 'e-mail'], set: { shop: ['work', 'waiting for the mail service'], mail: ['work', 'sending'] } }));
      if (event === 'none') return [...out, step('Two seconds later the answer comes, and the page appears.', { go: [['mail', 'shop', 'sent'], ['shop', 'users', 'thank you']], set: { mail: ['ok', 'sent'], shop: ['ok', 'done'] } }), step('The order is done and the e-mail is there. It works, but the customer has waited for something that was not urgent.', { set: { users: ['ok', 'thank you!'] }, end: 'good' })];
      return [...out, step(event === 'down' ? 'The mail service does not answer. After 30 seconds the shop gives up.' : 'The address has a mistake in it, and the mail service refuses. The programmer has not thought of that.', { go: ['mail', 'shop', 'error'], set: { mail: ['bad', event === 'down' ? 'down' : 'refused'], shop: ['bad', 'error'] } }), step('The customer reads "Something went wrong" and does not know whether the order exists. One small helper has stopped the whole shop.', { go: ['shop', 'users', '500'], set: { users: ['bad', 'Something went wrong'] }, end: 'bad' })];
    }
    out.push(step('The shop writes a note, "please send an e-mail for order 1", and puts it into the queue. That takes a few milliseconds.', { go: ['shop', 'q', 'message'], set: { shop: ['ok', 'saved'], q: ['work', '1 message'] } }), step('The customer already has the answer.', { go: ['shop', 'users', 'thank you'], set: { users: ['ok', 'thank you!'] } }), step('A worker takes the next message, whenever it has time. The message stays in the queue, hidden, until the worker says that it is done.', { go: ['q', 'worker', 'message'], set: { worker: ['work', 'order 1'] } }));
    if (event === 'none') return [...out, step('It sends the e-mail and deletes the message.', { go: ['worker', 'mail', 'e-mail'], set: { mail: ['ok', 'sent'], worker: ['ok', 'done'], q: ['', 'empty'] } }), step('A few seconds after the order, the e-mail is there. If many orders come, the queue gets longer, and you start more workers.', { end: 'good' })];
    if (event === 'down') return [...out, step('The mail service is down. The worker cannot finish, so the message appears in the queue again.', { go: [['worker', 'mail', 'e-mail'], ['worker', 'q', 'message']], set: { mail: ['off', 'down'], worker: ['bad', 'failed'], q: ['work', '1 message'] } }), step('More orders come. All of them work, and their messages wait.', { go: ['shop', 'q', 'message'], set: { q: ['work', '240 messages'] } }), step('An hour later the mail service is back. The worker empties the queue, and all 240 customers get their e-mail. No order was lost, and nobody had to repeat anything.', { go: ['worker', 'mail', '240 e-mails'], set: { mail: ['ok', 'sent'], worker: ['ok', 'done'], q: ['', 'empty'] }, end: 'good' })];
    return [...out, step('The address is broken, so the mail service refuses. The message goes back, is tried again, and fails again.', { go: [['worker', 'mail', 'e-mail'], ['worker', 'q', 'message']], set: { mail: ['bad', 'refused'], worker: ['bad', 'failed'], q: ['work', '3rd try'] } }), step('Without a rule this would go on forever. But after three tries the queue moves the message to the dead letter queue.', { go: ['q', 'dead', 'message'], set: { dead: ['work', '1 message'], q: ['', 'empty'] } }), step('So it has set it aside, and all other e-mails are sent normally. An alarm on the dead letter queue tells you to have a look.', { set: { worker: ['ok', 'next one'], mail: ['ok', 'sent'] }, end: 'good' })];
  },
  pieces: {
    shop: ['Takes the order, saves it, and answers quickly.', 'No orders.', 'Like any app.', 'aws_instance', 'aws-ec2'],
    q: ['Keeps messages until somebody has done the work.', 'If the helper is down, the shop is down.', 'By the request. The first million each month is free.', 'aws_sqs_queue', 'aws-lambda'],
    worker: ['Takes one message after the other. Start more when the queue gets long.', 'The queue only grows.', 'By its running time. It can also be a Lambda function.', 'aws_lambda_function', 'aws-lambda'],
    dead: ['Holds what failed several times, so that a person can look at it.', 'A broken message is tried again and again.', 'Next to nothing.', 'aws_sqs_queue_redrive_policy', 'prom-alert'],
  },
  yes: ['E-mails, invoices, pictures, reports: everything the customer does not have to wait for.'],
  no: ['Questions that need an answer right now, such as "is this password correct?"'],
};

const kube = {
  id: 'kube', cover: 'gate', track: 'kubernetes', title: 'A whole app in Kubernetes', lessons: ['k8s-app', 'k8s-ingress', 'k8s-health'],
  goal: 'Ingress, Services, Pods, settings: see all the objects you have written work as one.',
  choices: [pick('event', 'What happens?', ['none', 'A normal day'], ['pod', 'A Pod crashes'], ['release', 'You release a broken version'], ['secret', 'You release, and forget the password']), pick('check', 'Readiness check', ['yes', 'Yes'], ['no', 'No'])],
  places: { users: ['Visitors', 1, 1, 'users'], ing: ['Ingress', 2, 1, 'gate'], svc: ['Service web', 3, 1, 'split'], pods: ['Deployment web', 4, 1, 'rack'], conf: ['ConfigMap, Secret', 3, 2, 'notebook'], db: ['Database, outside', 4, 2, 'database'] },
  links: [['users', 'ing'], ['ing', 'svc'], ['svc', 'pods'], ['conf', 'pods'], ['pods', 'db']],
  guess: { q: 'How does it end?', a: [['All is well', /All is well/], ['A Pod is replaced, nobody notices', /replaced within seconds/], ['The release stops, the old version goes on', /the release stops/], ['Visitors see errors', /see an error/]], right: ({ event, check }) => (event === 'none' ? 0 : event === 'pod' ? 1 : event === 'secret' || check === 'yes' ? 2 : 3) },
  run({ event, check }) {
    const v1 = ['web-a v1', 'web-b v1', 'web-c v1'];
    const out = [step('When the Pods started, they got their settings from the ConfigMap and the password from the Secret.', { go: ['conf', 'pods', 'DB_PASSWORD'], set: { conf: ['ok', 'DB_HOST=orders'], pods: ['ok', '3 of 3 ready', v1], db: ['ok', 'connected'], svc: ['ok', '3 endpoints'], ing: ['ok', 'shop.test'] } })];
    out.push(step('A visitor opens shop.test. The Ingress knows the rule: this name belongs to the Service web. The Service chooses a Pod.', { go: [['users', 'ing', 'GET /'], ['ing', 'svc', 'GET /'], ['svc', 'pods', 'GET /']], set: { users: ['work', 'loading'] } }));
    if (event === 'none') return [...out, step('The Pod asks the database, which lives outside the cluster, and answers.', { go: ['pods', 'db', 'query'], set: { users: ['ok', 'shopping'] } }), step('All is well. No piece knows more than its neighbour: that is why you can exchange each one without touching the others.', { end: 'good' })];
    if (event === 'pod') return [...out, step('web-b crashes. The Service notices that it is no longer ready, and leaves it out.', { set: { pods: ['bad', '2 of 3 ready', ['web-a v1', 'web-b v1!', 'web-c v1']], svc: ['work', '2 endpoints'] } }), step('The Deployment wants three and sees two. It takes care of it at once.', { set: { pods: ['work', 'starting one', ['web-a v1', 'web-c v1', 'web-b v1']] } }), step('The Pod was replaced within seconds. The visitors only met the healthy ones.', { set: { pods: ['ok', '3 of 3 ready', v1], svc: ['ok', '3 endpoints'], users: ['ok', 'shopping'] }, end: 'good' })];
    out.push(step(event === 'secret' ? 'Version 2 needs a second password, API_KEY. You apply the Deployment, but not the Secret.' : 'You release version 2. It starts, but it answers each request with an error.', { cmd: 'kubectl apply -f web.yaml', set: { users: ['ok', 'shopping'], pods: ['work', 'rolling update', [...v1, 'web-d v2']] } }));
    if (event === 'secret') return [...out, step('The new Pod cannot even start. Its status is CreateContainerConfigError, and the events name the missing Secret.', { go: ['conf', 'pods', 'not found'], set: { conf: ['bad', 'no API_KEY'], pods: ['bad', '3 of 3 ready', [...v1, 'web-d v2!']] } }), step('The old Pods are only removed when new ones are ready. So the release stops here, and version 1 goes on. Create the Secret, and it continues by itself.', { set: { svc: ['ok', '3 endpoints, all v1'] }, end: 'good' })];
    if (check === 'yes') return [...out, step('Kubernetes asks the new Pod: are you ready? It gets an error.', { set: { pods: ['bad', '3 of 3 ready', [...v1, 'web-d v2!']] } }), step('A Pod that is not ready gets no visitors, and no old Pod is removed for it. So the release stops, and everyone still uses version 1. You have time to undo it.', { cmd: 'kubectl rollout undo deploy/web', set: { svc: ['ok', '3 endpoints, all v1'] }, end: 'good' })];
    return [...out, step('Nobody has told Kubernetes how to check the app. The program is running, so it believes that everything is fine, and goes on.', { set: { pods: ['work', '3 of 3 ready', ['web-c v1', 'web-d v2', 'web-e v2']] } }), step('All three Pods are new, and all three are broken. Kubernetes says 3 of 3 ready, while the visitors see an error. A readiness check of five lines would have stopped this.', { go: ['pods', 'svc', '500'], set: { pods: ['bad', '3 of 3 ready', ['web-d v2!', 'web-e v2!', 'web-f v2!']], users: ['bad', '500'] }, end: 'bad' })];
  },
  pieces: {
    ing: ['The front door. Sends each name and path to the right Service.', 'Each app needs its own load balancer.', 'One load balancer in front of the cluster, for all apps.', 'kind: Ingress', 'k8s-ingress'],
    svc: ['A fixed name for Pods that come and go.', 'Nobody would find a Pod after it was replaced.', 'Nothing. It is a rule in the network.', 'kind: Service', 'k8s-service'],
    pods: ['Keeps the wanted number of copies running, and replaces them step by step.', 'A crash stays a crash until you wake up.', 'By the machines (nodes) that the Pods run on. A managed cluster has a fee of its own.', 'kind: Deployment', 'k8s-write'],
    conf: ['Holds settings and passwords outside of the image.', 'You would need one image for testing and one for production.', 'Nothing.', 'kind: ConfigMap, kind: Secret', 'k8s-config'],
    db: ['Many teams leave the database outside, with a service that makes the backups.', 'In the cluster you would have to do disks, copies and backups yourself.', 'By the hour, like in the other designs.', 'aws_db_instance', 'k8s-storage'],
  },
  yes: ['Many apps and several teams that want to release in the same way.'],
  no: ['One small app. A cluster needs care every month, and that is more work than the app itself.'],
};

const delivery = {
  id: 'delivery', cover: 'factory', track: 'cicd', title: 'From your keyboard to production', lessons: ['cd-deploy', 'ci-gate', 'tf-first'],
  goal: 'Git, pipeline, registry, Terraform, cluster and monitoring: how all of the tools on this site fit together.',
  choices: [pick('change', 'What do you push?', ['app', 'A new feature'], ['bug', 'A feature with a bug'], ['infra', 'More capacity, in Terraform'], ['slow', 'A feature that is far too slow'])],
  places: { you: ['You', 1, 1, 'laptop'], repo: ['Git repository', 2, 1, 'hub'], ci: ['Pipeline', 3, 1, 'factory'], reg: ['Image registry', 4, 1, 'shelves'], mon: ['Monitoring', 1, 2, 'bell'], infra: ['Cloud, by Terraform', 3, 2, 'cloud'], prod: ['Kubernetes cluster', 4, 2, 'rack'] },
  links: [['you', 'repo'], ['repo', 'ci'], ['ci', 'reg'], ['reg', 'prod'], ['ci', 'infra'], ['infra', 'prod'], ['prod', 'mon'], ['mon', 'you']],
  guess: { q: 'How far does your change get?', a: [['Into production', /version 8 is live/], ['Only into the pipeline', /never left the pipeline/], ['Into the cloud, without a new image', /one more machine/], ['Into production, and back out again', /Version 7 is back/]], right: ({ change }) => ['app', 'bug', 'infra', 'slow'].indexOf(change) },
  run({ change }) {
    const v7 = ['v7', 'v7', 'v7'];
    const infra = change === 'infra';
    const out = [step(infra ? 'The cluster is getting full. You change one number in a Terraform file and commit it, just like code.' : 'You write the feature on a branch and commit it.', { cmd: infra ? 'git commit -m "Add a third node"' : 'git commit -m "Add gift cards"', set: { you: ['work', infra ? 'nodes.tf' : 'cart.js'], prod: ['ok', 'version 7', v7], infra: ['ok', '2 machines'], mon: ['', 'quiet'] } }),
      step('You push it and open a pull request. Nothing goes to production from your computer.', { cmd: 'git push', go: ['you', 'repo', 'commit'], set: { repo: ['ok', 'pull request'], you: ['ok', 'pushed'] } }),
      step(infra ? 'The pipeline runs terraform plan and puts the result under your pull request, so that a colleague can read it.' : 'The push starts the pipeline. A fresh machine runs all tests.', { cmd: infra ? 'terraform plan' : 'npm test', go: ['repo', 'ci', 'commit'], set: { ci: ['work', infra ? '1 to add' : 'testing'] } })];
    if (change === 'bug') return [...out, step('One test fails: the price of a gift card is negative.', { set: { ci: ['bad', '1 test failed'] } }), step('The pull request turns red and cannot be merged. The bug never left the pipeline. It cost you five minutes, not a customer.', { go: ['ci', 'you', 'failed'], set: { repo: ['bad', 'merge blocked'], you: ['work', 'fixing it'] }, end: 'bad' })];
    if (infra) return [...out, step('A colleague approves, you merge, and the pipeline runs the plan that everyone has seen.', { cmd: 'terraform apply', go: ['ci', 'infra', 'apply'], set: { ci: ['ok', 'applied'], infra: ['work', 'creating'] } }), step('The cloud has one more machine, and the cluster uses it. No image was built. Who asked for it, and why, is in Git forever.', { go: ['infra', 'prod', 'new node'], set: { infra: ['ok', '3 machines'], prod: ['ok', '3 nodes', v7] }, end: 'good' })];
    out.push(step('The tests pass, a colleague approves, and you merge. Now the pipeline builds an image with a new version number.', { cmd: 'docker build -t shop/web:8 .', go: ['ci', 'reg', 'shop:8'], set: { ci: ['ok', 'image built'], reg: ['ok', 'shop/web:8'] } }), step('The pipeline tells the cluster about version 8. It fetches the image and replaces one Pod after the other.', { cmd: 'kubectl apply -f k8s/', go: ['reg', 'prod', 'shop:8'], set: { prod: ['work', 'rolling update', ['v8', 'v7', 'v7']] } }));
    if (change === 'app') return [...out, step('All Pods are new. Monitoring watches the errors and the response times, and has nothing to say.', { go: ['prod', 'mon', 'metrics'], set: { prod: ['ok', 'version 8', ['v8', 'v8', 'v8']], mon: ['ok', 'quiet'] } }), step('Ten minutes after your push, version 8 is live. Good teams do this many times a day, and that is only possible because every step is automatic.', { set: { you: ['ok', 'next task'] }, end: 'good' })];
    return [...out, step('All Pods are new, and no test has found anything. But each page needs four seconds now.', { go: ['prod', 'mon', 'metrics'], set: { prod: ['bad', 'version 8, slow', ['v8', 'v8', 'v8']], mon: ['work', 'p95 is 4 seconds'] } }), step('The alert rings. You do not search for the mistake now. First you go back.', { cmd: 'kubectl rollout undo deploy/web', go: ['mon', 'you', 'alert'], set: { you: ['work', 'undo!'] } }), step('Version 7 is back after 30 seconds. Now you can look for the reason in peace. Tests find what you have thought of. Monitoring finds the rest.', { set: { prod: ['ok', 'version 7', v7], mon: ['ok', 'quiet'], you: ['ok', 'looking for the reason'] }, end: 'bad' })];
  },
  pieces: {
    repo: ['The one place that says what should run: code, manifests and Terraform.', 'Nobody knows what is live, or who changed it.', 'Often free for small teams.', '.git', 'git-remote'],
    ci: ['Tests each change, builds it and delivers it, always in the same way.', 'Releases depend on one person and their laptop.', 'By the minute that it runs.', '.github/workflows/ci.yml', 'ci-first'],
    reg: ['Keeps each version of the image, so that you can go back.', 'The cluster has nowhere to get the app from.', 'By the stored gigabytes.', 'aws_ecr_repository', 'docker-build'],
    infra: ['Network, machines and cluster, described in files.', 'Someone clicks it together, and nobody can do it again.', 'Terraform itself costs nothing here. What it creates does.', '*.tf', 'tf-first'],
    prod: ['Runs the app and exchanges versions without a break.', 'Each release is a night shift.', 'By the machines, plus a fee for a managed cluster.', 'kind: Deployment', 'k8s-rollout'],
    mon: ['Measures what the visitors really get, and calls you when it gets worse.', 'Your customers tell you, on social media.', 'By the amount of data, or by your own server.', 'rules.yml', 'prom-alert'],
  },
  yes: ['Every project that more than one person works on. Start with Git and a small pipeline.'],
  no: ['You do not need all of it on the first day. Add the next piece when something hurts.'],
};

export const ARCHITECTURES = [grow, site, threetier, serverless, queue, kube, delivery];
export const architectureFor = (id) => ARCHITECTURES.find((a) => a.id === id);
