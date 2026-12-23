import { timeseries } from "@uptimekit/db";
import { type AppEventWriteClient, publishAppEvent } from "../../lib/events";
import type {
    MonitorTimeseriesOutboxPayload,
    MonitorTimeseriesPersistencePayload,
} from "./timeseries-payload";

export async function persistMonitorTimeseriesPayload(
    payload: MonitorTimeseriesPersistencePayload,
) {
    await Promise.all([
        timeseries.insertMonitorChanges(
            payload.changesToInsert.map((change) => ({
                ...change,
                timestamp: new Date(change.timestamp),
            })),
        ),
        timeseries.insertMonitorEvents(
            payload.monitorEvents.map((event) => ({
                ...event,
                timestamp: new Date(event.timestamp),
            })),
        ),
    ]);
}

// The request that stores the results also writes them and deletes this row, so
// it only has to be picked up when that request died.
const RECOVERY_DELAY_SECONDS = 60;

export async function enqueueMonitorTimeseriesPersistence(
    payload: MonitorTimeseriesOutboxPayload,
    options: { tx?: AppEventWriteClient } = {},
) {
    return publishAppEvent("monitor.timeseries.persist", payload, {
        tx: options.tx,
        delaySeconds: RECOVERY_DELAY_SECONDS,
    });
}
