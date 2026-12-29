# DevOps by Doing

A hands-on DevOps playground. You type real commands into a terminal in the browser, and a live diagram shows what they change.

- 48 short lessons with examples you can run, a live diagram and a few questions: three for complete beginners, and one before each lab
- 9 simulations of how things work: choose what goes wrong, guess how it ends, and watch what happens
- 45 guided labs: Linux, Git, Docker, Kubernetes, CI/CD, AWS, Terraform and monitoring, from beginner to advanced. In 13 of them you write Terraform or Kubernetes files yourself, most from an empty file. The commands you need are listed and explained next to the terminal
- 7 architectures: whole systems, from one server to a complete delivery chain. Let something break, see which piece helps, and read what each piece does, what it is called in code and how it is paid
- 14 incidents: something is broken, you get the page and a terminal, and any fix that works counts
- A sandbox with every tool, where the site can break something for you to find, and a searchable reference of words and commands
- A shop on the home page that you can break: crash a copy, change the traffic, and watch Kubernetes repair it
- Diagrams you can use: click an item to get the command that inspects it, or send test traffic through a Kubernetes Service

## Start

You need Node.js 22 or newer.

    npm ci --ignore-scripts
    npm start

Then open http://localhost:4600. On Windows you can double-click `start.cmd` instead. Set `PORT` to use another port.

## Host it on Coditas Lab

`lab.yml` describes the deployment. Push the repository, open https://lab.coditas.net, choose **New app** and pick the repository. There are no secrets to set.

The lab sets `LAB_URL`. The server then accepts that address and limits requests for each visitor. The site is public and has no login: nobody signs in, and progress stays in each visitor's browser.

## Host it anywhere else

The site is static. Copy the `public` folder to any static host.

Set these headers on the host as well: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `Strict-Transport-Security`.

## What is simulated

The labs run in a simulator written for this project. Wrong commands, unknown options and missing arguments fail as they do in reality: `public/js/sim/guard.js` checks each command against lists taken from the real tools, and answers with their text and exit code. `node scripts/real-tools.mjs` makes the lists again (`public/js/sim/real.js`) from the tools installed on your computer. It only asks them for help.

What Terraform and kubectl answer to real files is recorded too. `node scripts/record-terraform.mjs` and `node scripts/record-kubectl.mjs` run the installed tools on small examples and on hundreds of typical mistakes, and save the answers in `tests/fixtures/`. `npm test` compares the simulator with them. The kubectl script talks to a small stand-in server on your computer, never to a cluster, so messages that only a real API server gives are written from documentation and experience.

It is not a full implementation of any tool. When something is real but missing here, the message starts with `simulator:`. Some known differences:

- A real option that the labs do not need is accepted, but may have no effect
- `--help` lists the options, without the explanations of the real tool
- AWS answers have the names and the nesting of the real tool, but leave out fields that this small account knows nothing about. A few real filters are not available, and say so. Lambda runs only simple functions.
- Writing to a read-only container mount is ignored without an error.
- Terraform modules, data sources and remote state, and Kubernetes StatefulSets, DaemonSets, autoscalers and Helm are not simulated. The answer says so.
- Shell loops and arithmetic are not supported.

## Progress

Progress is stored in your browser. Use the Progress page to export it or move it to another computer.

## Motion and sound

Sounds are generated in the browser. The button at the top right turns them off, and the choice is remembered. If your system is set to reduce motion, nothing on the site moves.

## Add a lab

Labs are plain objects in `public/js/labs/`. Each step has a task, a hint, a solution and a `check` that looks at the resulting state, not at the command. `npm test` replays every solution and fails if a step starts solved or its solution does not work. It also fails if a solution uses a command that is missing in the list for that lab (`public/js/learn/kit.js`).

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Every lab solution, real error texts, property tests, server security |
| `npm run test:browser` | The site in installed Chrome or Edge, on desktop and phone sizes |
| `npm run audit` | Known vulnerabilities in dependencies |
| `npm run -s sbom > sbom.json` | Software bill of materials |

`.github/workflows/test.yml` runs the tests on every pull request. Coditas Lab deploys every push to `main`, so protect that branch on GitHub: Settings, Branches, require a pull request, and require the checks `unit` and `browser`.
