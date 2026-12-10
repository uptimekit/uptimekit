import type { SearchParams } from "nuqs/server";
import { MonitorsPage } from "@/components/monitors/monitors-page";

export default function Page({
    searchParams,
}: {
    searchParams: Promise<SearchParams>;
}) {
    return <MonitorsPage searchParams={searchParams} />;
}
