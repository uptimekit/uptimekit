import { EventEmitter } from "node:events";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    getExternalMonitorStatus,
    isExternalMonitor,
    isExternalMonitorType,
    mapExternalComponentStatus,
} from "./external-status";

const dnsLookupMock = vi.hoisted(() => vi.fn());
const fetchPublicHttpUrlMock = vi.hoisted(() => vi.fn());

// The real client runs unless a test supplies a response, so the SSRF checks stay real.
vi.mock("@uptimekit/api/lib/safe-url", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("@uptimekit/api/lib/safe-url")>();
    fetchPublicHttpUrlMock.mockImplementation(actual.fetchPublicHttpUrl);
    return { ...actual, fetchPublicHttpUrl: fetchPublicHttpUrlMock };
});

vi.mock("node:dns/promises", () => ({
    default: {
        lookup: dnsLookupMock,
    },
}));

afterEach(() => {
    dnsLookupMock.mockReset();
    fetchPublicHttpUrlMock.mockClear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

// Stands in for the network: connects to whatever the request's own lookup
// returns and answers with `body`, recording each address it connected to.
function serveOverHttps(body: string) {
    const connectedTo: string[] = [];
    vi.spyOn(https, "request").mockImplementation(((
        url: URL,
        options: { lookup: LookupFunction },
        onResponse: (response: PassThrough) => void,
    ) => {
        const request = Object.assign(new EventEmitter(), {
            destroy: (error: Error) => request.emit("error", error),
            end: () =>
                options.lookup(url.hostname, {}, (error, address) => {
                    if (error) {
                        request.emit("error", error);
                        return;
                    }
                    connectedTo.push(String(address));
                    const response = Object.assign(new PassThrough(), {
                        statusCode: 200,
                        headers: {},
                    });
                    onResponse(response);
                    response.end(body);
                }),
        });
        return request;
    }) as unknown as typeof https.request);
    return connectedTo;
}

describe("external status helpers", () => {
    it("recognizes configured external monitor types", () => {
        expect(isExternalMonitorType("instatus")).toBe(true);
        expect(isExternalMonitorType("http")).toBe(false);
        expect(
            isExternalMonitor({
                type: "custom",
                config: { componentId: "id" },
            }),
        ).toBe(true);
    });

    it("maps upstream component statuses to status page statuses", () => {
        expect(mapExternalComponentStatus("OPERATIONAL")).toBe("operational");
        expect(mapExternalComponentStatus("UNDERMAINTENANCE")).toBe(
            "maintenance",
        );
        expect(mapExternalComponentStatus("DEGRADED_PERFORMANCE")).toBe(
            "degraded",
        );
        expect(mapExternalComponentStatus("PARTIAL_OUTAGE")).toBe(
            "partial_outage",
        );
        expect(mapExternalComponentStatus("MAJOR_OUTAGE")).toBe("major_outage");
        expect(mapExternalComponentStatus("something-new")).toBe("unknown");
    });

    it("matches components by id before falling back to duplicate-prone names", async () => {
        fetchPublicHttpUrlMock.mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: {},
            body: JSON.stringify({
                components: [
                    {
                        id: "london-compute",
                        name: "London",
                        status: "OPERATIONAL",
                    },
                    {
                        id: "london-baremetal",
                        name: "London",
                        status: "UNDERMAINTENANCE",
                    },
                ],
            }),
        });

        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    url: "https://status.example.com/",
                    componentId: "london-baremetal",
                    hostname: "London",
                },
            }),
        ).resolves.toBe("maintenance");
        expect(fetchPublicHttpUrlMock).toHaveBeenCalledWith(
            "https://status.example.com/v3/components.json",
            { label: "Status page URL" },
        );
    });

    it("returns unknown without a valid status page URL", async () => {
        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    componentId: "london-baremetal",
                    hostname: "London",
                },
            }),
        ).resolves.toBe("unknown");
        expect(fetchPublicHttpUrlMock).not.toHaveBeenCalled();
    });

    it("does not fetch unsafe saved status page URLs", async () => {
        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    url: "http://169.254.169.254/latest/meta-data",
                    componentId: "london-baremetal",
                },
            }),
        ).resolves.toBe("unknown");
        expect(dnsLookupMock).not.toHaveBeenCalled();
    });

    it("connects to the address it checked instead of resolving again (DNS rebinding)", async () => {
        dnsLookupMock
            .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
            .mockResolvedValue([{ address: "169.254.169.254", family: 4 }]);
        const connectedTo = serveOverHttps(
            JSON.stringify({
                components: [{ id: "edge", status: "OPERATIONAL" }],
            }),
        );
        const unpinnedFetch = vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        components: [{ id: "edge", status: "MAJOROUTAGE" }],
                    }),
                ),
        );
        vi.stubGlobal("fetch", unpinnedFetch);

        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    url: "https://rebind.example.com/",
                    componentId: "edge",
                },
            }),
        ).resolves.toBe("operational");
        expect(unpinnedFetch).not.toHaveBeenCalled();
        expect(dnsLookupMock).toHaveBeenCalledOnce();
        expect(connectedTo).toEqual(["93.184.216.34"]);
    });

    it("refuses a host that resolves to a private address when connecting", async () => {
        dnsLookupMock.mockResolvedValue([
            { address: "169.254.169.254", family: 4 },
        ]);
        const connectedTo = serveOverHttps("{}");

        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    url: "https://private.example.com/",
                    componentId: "edge",
                },
            }),
        ).resolves.toBe("unknown");
        expect(connectedTo).toEqual([]);
    });
});
