import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { ReactNode } from "react";
import { faMagnifyingGlass } from "@/components/icons";
import {
    InputGroup,
    InputGroupAddon,
    InputGroupInput,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

/** The title, search and actions above a list. On phones the search gets its own row. */
export function ListHeader({
    title,
    level: Heading = "h1",
    description,
    search,
    onSearchChange,
    children,
}: {
    title: string;
    level?: "h1" | "h2";
    description?: string;
    search?: string;
    onSearchChange?: (search: string) => void;
    children?: ReactNode;
}) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className="me-auto min-w-0">
                <Heading
                    className={cn(
                        "font-semibold",
                        Heading === "h1" ? "text-2xl" : "text-base",
                    )}
                >
                    {title}
                </Heading>
                {description && (
                    <p className="mt-1 text-muted-foreground text-sm">
                        {description}
                    </p>
                )}
            </div>
            {onSearchChange && (
                <InputGroup className="max-sm:order-last sm:w-64">
                    <InputGroupAddon>
                        <FontAwesomeIcon icon={faMagnifyingGlass} />
                    </InputGroupAddon>
                    <InputGroupInput
                        type="search"
                        aria-label={`Search ${title.toLowerCase()}`}
                        placeholder="Search"
                        value={search}
                        onChange={(event) => onSearchChange(event.target.value)}
                    />
                </InputGroup>
            )}
            {children}
        </div>
    );
}
