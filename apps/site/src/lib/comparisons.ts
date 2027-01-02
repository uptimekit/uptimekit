export interface Comparison {
    slug: string;
    name: string;
    title: string;
    description: string;
    updated: string;
    /** The release the facts were checked against. */
    version: string;
    answer: string;
    chooseOther: string[];
    chooseUptimeKit: string[];
    rows: [label: string, uptimeKit: string, other: string][];
    faqs: { question: string; answer: string }[];
    sources: [label: string, url: string][];
}

const places = "Workers on any servers you own, several per monitor";
const rule = "When any, most or every worker sees it down, set per monitor";
const types = "HTTP, JSON, keyword, TCP, ping and DNS";
const channels =
    "Discord, Slack, Telegram, ntfy, Google Chat, email, webhooks, and more through Apprise";
const runs = "Dashboard, PostgreSQL, Apprise and at least one worker";

export const comparisons: Comparison[] = [
    {
        slug: "uptime-kuma",
        name: "Uptime Kuma",
        title: "Uptime Kuma alternative for multi-location checks",
        description:
            "UptimeKit vs Uptime Kuma: where checks run, how each decides to alert, check types, status pages and setup, plus how to import your monitors.",
        updated: "2027-01-02",
        version: "2.5.14",
        answer: "Uptime Kuma is the better choice for a simple monitor on one server. UptimeKit is the better choice when checks should run from several of your own servers and alert on what most of them see.",
        chooseOther: [
            "You want one container and nothing else to run",
            "You check databases, game servers, MQTT or Docker containers",
            "You need one of its 90+ notification services directly",
        ],
        chooseUptimeKit: [
            "One server’s network problems keep alerting you",
            "You need to check private networks in more than one place",
            "A team handles incidents and updates customers",
        ],
        rows: [
            [
                "Where checks run",
                places,
                "The server Kuma runs on. Its Globalping monitors can test public addresses from elsewhere",
            ],
            ["When it alerts", rule, "When a monitor fails its retries"],
            [
                "Checks",
                types,
                "Those, plus WebSocket, push, databases, game servers, Docker containers and more",
            ],
            ["Alerts through", channels, "90+ services built in"],
            [
                "Status pages",
                "Several, with custom domains, passwords, incident updates and email subscribers",
                "Several, with custom domains",
            ],
            ["What you run", runs, "One container"],
            ["License", "MIT", "MIT"],
        ],
        faqs: [
            {
                question: "Can Uptime Kuma monitor from multiple locations?",
                answer: "Not with its own checks: they run on the server Kuma is installed on, and remote executors are still an open request. You can use its Globalping monitors for public addresses, send results to push monitors from your own scripts, or run one Kuma per location.",
            },
            {
                question: "How do I move from Uptime Kuma to UptimeKit?",
                answer: "Enter your Kuma address and login in UptimeKit’s import. It copies HTTP, keyword, JSON, TCP, ping and DNS monitors with their groups and tags, and lists the ones it has to skip. Then pick the workers that should check them.",
            },
            {
                question: "Can I run both?",
                answer: "Yes, and it’s a good idea. A small Kuma on another server can watch UptimeKit’s dashboard, so something still alerts you if the dashboard goes down.",
            },
        ],
        sources: [
            [
                "Uptime Kuma’s README",
                "https://github.com/louislam/uptime-kuma#readme",
            ],
            [
                "The open request for remote executors",
                "https://github.com/louislam/uptime-kuma/issues/84",
            ],
        ],
    },
    {
        slug: "gatus",
        name: "Gatus",
        title: "Gatus alternative with a dashboard and workers",
        description:
            "UptimeKit vs Gatus: configuration in YAML or a dashboard, checks from several locations, alert rules, status pages and storage.",
        updated: "2027-01-02",
        version: "5.38.0",
        answer: "Gatus is the better choice if your monitoring should live in a YAML file in Git. UptimeKit is the better choice if you want a dashboard, incidents, and one result decided from several locations.",
        chooseOther: [
            "You keep all configuration in Git",
            "You want detailed conditions on status, body, latency and certificates",
            "You want one small container",
        ],
        chooseUptimeKit: [
            "People who don’t edit YAML manage monitors",
            "Several locations should agree before you’re alerted",
            "You publish incidents and maintenance to customers",
        ],
        rows: [
            ["Set up in", "A web dashboard or the API", "YAML files"],
            [
                "Where checks run",
                places,
                "The server Gatus runs on. An experimental feature shows results from other instances",
            ],
            [
                "When it alerts",
                rule,
                "After a set number of failures in a row on that instance",
            ],
            [
                "Checks",
                types,
                "HTTP, TCP, ICMP, DNS and more, with conditions you write",
            ],
            [
                "Status pages",
                "Several, with custom domains, passwords, incident updates and email subscribers",
                "One per instance, with announcements",
            ],
            [
                "Storage",
                "PostgreSQL with TimescaleDB, or ClickHouse for history",
                "Memory, SQLite or PostgreSQL",
            ],
            ["License", "MIT", "Apache 2.0"],
        ],
        faqs: [
            {
                question: "Can Gatus check from multiple regions?",
                answer: "You can run one Gatus per region and show them on one page with remote instances, which the project marks as experimental. Each instance still decides and alerts on its own.",
            },
            {
                question: "Can UptimeKit be configured with YAML?",
                answer: "No. Monitors are managed in the dashboard or through the API. If you want monitoring as a file in Git, use Gatus.",
            },
        ],
        sources: [
            ["Gatus’s README", "https://github.com/TwiN/gatus#readme"],
            [
                "Gatus remote instances",
                "https://github.com/TwiN/gatus#remote-instances-experimental",
            ],
        ],
    },
    {
        slug: "oneuptime",
        name: "OneUptime",
        title: "OneUptime alternative for just uptime checks",
        description:
            "UptimeKit vs OneUptime: a focused uptime monitor or a full observability platform. Compares probes, alert rules, on-call, and what you run.",
        updated: "2027-01-02",
        version: "19.2.0",
        answer: "OneUptime is the better choice if you want on-call paging, logs, metrics and traces in one platform. UptimeKit is the better choice if you only need uptime checks from several places, incidents and status pages.",
        chooseOther: [
            "You need phone or SMS paging with escalation",
            "You want logs, metrics and traces beside uptime",
            "You want to set the exact number of probes that must agree",
        ],
        chooseUptimeKit: [
            "You already have logs and metrics elsewhere",
            "You want less to run and learn",
            "You want every feature under one MIT license",
        ],
        rows: [
            [
                "Made for",
                "Uptime, incidents and status pages",
                "Uptime, on-call, logs, metrics, traces and status pages",
            ],
            ["Where checks run", places, "Probes you host, or its cloud’s"],
            [
                "When it alerts",
                rule,
                "When a number of probes you set agree. Without one, all connected probes must",
            ],
            [
                "On-call",
                "No schedules. Alerts go to your channels",
                "Schedules and escalation by phone, SMS, email and push",
            ],
            ["Hosted version", "No", "Yes"],
            [
                "License",
                "MIT",
                "Apache 2.0, with enterprise features under their own license",
            ],
        ],
        faqs: [
            {
                question: "Does UptimeKit have on-call schedules?",
                answer: "No. It sends alerts to channels such as Slack, Telegram or ntfy, or to a webhook that your paging tool accepts. If you need schedules and phone calls in the same tool, use OneUptime.",
            },
            {
                question: "Do both support checks from several locations?",
                answer: "Yes. UptimeKit calls them workers and OneUptime calls them probes. Both can wait for several to agree before they open an incident.",
            },
        ],
        sources: [
            [
                "OneUptime’s README",
                "https://github.com/OneUptime/oneuptime#readme",
            ],
            [
                "OneUptime on probe agreement",
                "https://oneuptime.com/blog/post/2026-09-06-oneuptime-multi-region-probes/view",
            ],
        ],
    },
];
