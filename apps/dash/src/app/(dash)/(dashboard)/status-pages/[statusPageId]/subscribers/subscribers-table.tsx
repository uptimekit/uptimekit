"use client";

import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useEffect, useState } from "react";
import { faUsers } from "@/components/icons";
import { EmptyList } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { DataPagination } from "@/components/ui/data-pagination";
import { Frame, FrameHeader } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TablePlaceholder,
    TableRow,
} from "@/components/ui/table";
import { orpc } from "@/utils/orpc";

interface Subscriber {
    email: string;
    slackWebhookUrl?: string | null;
    discordWebhookUrl?: string | null;
    statusPageId: string;
    createdAt: Date | string | null;
}

interface SubscribersResponse {
    items: Subscriber[];
    total: number;
}

export function SubscribersTable({ statusPageId }: { statusPageId: string }) {
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);
    const pageSize = 10;

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
            setPage(1);
        }, 300);

        return () => clearTimeout(timer);
    }, [search]);

    const listQuery = useQuery(
        orpc.statusPages.subscribers.get.queryOptions({
            input: {
                statusPageId,
                q: debouncedSearch || undefined,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            },
        }),
    );
    const { data, isLoading } = listQuery;

    const subscribers = ((data as SubscribersResponse | undefined)?.items ??
        []) as Subscriber[];
    const total = (data as SubscribersResponse | undefined)?.total ?? 0;
    const totalPages = Math.ceil(total / pageSize);

    return (
        <div className="space-y-5">
            <ListHeader
                title="Subscribers"
                level="h2"
                search={search}
                onSearchChange={setSearch}
            />
            <Frame>
                <FrameHeader>
                    {total === 1 ? "1 subscriber" : `${total} subscribers`}
                </FrameHeader>

                <Table variant="card">
                    <TableHeader>
                        <TableRow>
                            <TableHead>Subscriber</TableHead>
                            <TableHead>Channels</TableHead>
                            <TableHead>Subscribed</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading || subscribers.length === 0 ? (
                            <TablePlaceholder colSpan={3} query={listQuery}>
                                <EmptyList
                                    icon={faUsers}
                                    title="No subscribers found"
                                    description={
                                        search
                                            ? "Try another search."
                                            : "Visitors can subscribe from the status page."
                                    }
                                />
                            </TablePlaceholder>
                        ) : (
                            subscribers.map((subscriber) => (
                                <TableRow
                                    key={`${subscriber.statusPageId}-${subscriber.email}`}
                                >
                                    <TableCell className="font-medium">
                                        {subscriber.email}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex gap-1.5">
                                            <Badge variant="secondary">
                                                Email
                                            </Badge>
                                            {subscriber.slackWebhookUrl && (
                                                <Badge variant="secondary">
                                                    Slack
                                                </Badge>
                                            )}
                                            {subscriber.discordWebhookUrl && (
                                                <Badge variant="secondary">
                                                    Discord
                                                </Badge>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                        {subscriber.createdAt
                                            ? format(
                                                  new Date(
                                                      subscriber.createdAt,
                                                  ),
                                                  "MMM d, yyyy",
                                              )
                                            : "Unknown"}
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>

                <DataPagination
                    page={page}
                    totalPages={totalPages}
                    setPage={setPage}
                />
            </Frame>
        </div>
    );
}
