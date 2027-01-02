// The incident rule from packages/api/src/lib/monitor-status.ts.
const quorum = document.querySelector("#quorum");

function updateVerdict() {
    const workers = [...quorum.querySelectorAll("[name=down]")];
    const down = workers.filter((worker) => worker.checked).length;
    const needed = {
        any: 1,
        majority: Math.floor(workers.length / 2) + 1,
        all: workers.length,
    }[new FormData(quorum).get("rule")];
    const status = down >= needed ? "down" : down > 0 ? "degraded" : "up";

    quorum.dataset.status = status;
    quorum.querySelector("#verdict").textContent = {
        down: "Incident opened",
        degraded: "Degraded",
        up: "Operational",
    }[status];
    quorum.querySelector("#detail").textContent = {
        down: `${down} of ${workers.length} see it down. Your alerts go out.`,
        degraded: `${down} of ${workers.length} see it down. ${needed} are needed, so nobody is woken up.`,
        up: "Every worker can reach it.",
    }[status];
}

quorum.addEventListener("change", updateVerdict);
updateVerdict();

for (const button of document.querySelectorAll(".cmd button")) {
    button.hidden = !navigator.clipboard;
    button.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(
                button.previousElementSibling.textContent,
            );
            button.textContent = "Copied";
        } catch {
            button.textContent = "Copy failed";
        }
        setTimeout(() => {
            button.textContent = "Copy";
        }, 2000);
    });
}
