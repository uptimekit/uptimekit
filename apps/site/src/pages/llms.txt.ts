import { comparisons } from "../lib/comparisons";
import { docs, github, guide, origin, pages, summary } from "../lib/site";

export const GET = () =>
    new Response(`# UptimeKit

> ${summary}

- License: MIT, free, self-hosted only
- Runs on: Docker (dashboard, PostgreSQL with TimescaleDB, Apprise, and one or more workers)
- Checks: HTTP, HTTP JSON, keyword, TCP, ping and DNS, plus certificate expiry
- Alerts: Discord, Slack, Telegram, ntfy, Google Chat, email, webhooks and Apprise
- Source code: ${github}

## Pages

${pages.map(({ title, path, description }) => `- [${title}](${origin}${path}): ${description}`).join("\n")}

## Which tool to choose

${comparisons.map(({ name, answer }) => `- UptimeKit or ${name}: ${answer}`).join("\n")}

## Documentation

- [All documentation pages](${docs}/llms.txt)
- [Install the dashboard](${docs}/installation/dashboard.md)
- [Install a worker](${docs}/installation/worker.md)
- [Choosing when to alert](${origin}${guide.path})
`);
