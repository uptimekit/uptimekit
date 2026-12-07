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
});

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

    it("refuses a host whose address at connection time is private", async () => {
        dnsLookupMock.mockResolvedValue([
            { address: "169.254.169.254", family: 4 },
        ]);

        await expect(
            getExternalMonitorStatus({
                type: "instatus",
                config: {
                    url: "https://rebind.example.com/",
                    componentId: "london-baremetal",
                },
            }),
        ).resolves.toBe("unknown");
        expect(dnsLookupMock).toHaveBeenCalled();
    });
});
