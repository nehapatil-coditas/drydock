# Drydock

A hands-on DevOps playground. You type real commands into a terminal in the browser, and a live diagram shows what they change.

- 29 short lessons with examples you can run, a live diagram and a few questions: three for complete beginners, and one before each lab
- 26 guided labs: Linux, Git, Docker, Kubernetes, CI/CD, Terraform and monitoring, from beginner to advanced
- 12 incidents: something is broken, you get the page and a terminal, and any fix that works counts
- A sandbox with every tool, where Drydock can break something for you to find, and a searchable reference of words and commands
- Diagrams you can use: click an item to get the command that inspects it, or send test traffic through a Kubernetes Service
- Real Mode: five optional workshops in real, isolated Linux containers

## Start

You need Node.js 22 or newer.

    npm ci --ignore-scripts
    npm start

Then open http://localhost:4600. On Windows you can double-click `start.cmd` instead. Set `PORT` to use another port.

## Real Mode

Real Mode needs Docker. Build the practice image once, then choose Real Mode on the site:

    npm run real:build

Each session is a new container without network access, root or extra privileges. It has 256 MB of memory, one CPU and 128 processes, and is deleted when you leave. Two sessions can run at once.

Without `LAB_URL`, the server listens only for this computer. Do not expose it to a network that way: it starts containers for whoever can reach it.

## Host it on Coditas Lab

`lab.yml` describes the deployment. Push the repository, open https://lab.coditas.net, choose **New app** and pick the repository. There are no secrets to set.

The lab sets `LAB_URL`. The server then accepts that address, turns Real Mode off, and limits requests for each visitor. The site is public and has no login: nobody signs in, and progress stays in each visitor's browser.

## Host it anywhere else

Everything except Real Mode is static. Copy the `public` folder to any static host. Real Mode then explains that it needs the local version.

Set these headers on the host as well: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `Strict-Transport-Security`.

## What is simulated

The labs run in a simulator written for this project. It models the commands, options and failures the labs need, plus common variations, and says so when it does not know something. It is not a full implementation of any tool. Two known differences:

- Writing to a read-only container mount is ignored without an error.
- Shell loops and arithmetic are not supported. Use Real Mode for those.

## Progress

Progress is stored in your browser. Use the Progress page to export it or move it to another computer.

## Motion and sound

Sounds are generated in the browser. The button at the top right turns them off, and the choice is remembered. If your system is set to reduce motion, nothing on the site moves.

## Add a lab

Labs are plain objects in `public/js/labs/`. Each step has a task, a hint, a solution and a `check` that looks at the resulting state, not at the command. `npm test` replays every solution and fails if a step starts solved or its solution does not work.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Every lab solution, property tests, server security |
| `npm run test:browser` | The site in installed Chrome or Edge, on desktop and phone sizes |
| `npm run test:real` | Real Mode with real containers. Needs Docker and the image |
| `npm run audit` | Known vulnerabilities in dependencies |
| `npm run -s sbom > sbom.json` | Software bill of materials |
