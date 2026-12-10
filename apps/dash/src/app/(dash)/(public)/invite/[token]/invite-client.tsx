"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SignInForm from "@/components/auth/sign-in-form";
import SignUpForm from "@/components/auth/sign-up-form";
import Loader from "@/components/common/loader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { authClient } from "@/lib/auth-client";
import { toast } from "@/lib/toast";

interface InviteClientProps {
    token: string;
    passwordSignUpAllowed: boolean;
    invitation: {
        organizationName: string;
        email: string;
        id: string;
    };
}

async function acceptInvitation(
    token: string,
    router: ReturnType<typeof useRouter>,
) {
    await authClient.organization.acceptInvitation(
        { invitationId: token },
        {
            onSuccess: () => {
                toast.success({ title: "Joined organization successfully" });
                router.push("/");
            },
            onError: (ctx) => {
                toast.error({ title: ctx.error.message });
            },
        },
    );
}

export default function InviteClient({
    token,
    passwordSignUpAllowed,
    invitation,
}: InviteClientProps) {
    const { data: session, isPending: isSessionPending } =
        authClient.useSession();
    const router = useRouter();

    const [activeTab, setActiveTab] = useState(
        passwordSignUpAllowed ? "register" : "login",
    );

    const acceptInvite = () => acceptInvitation(token, router);

    useEffect(() => {
        if (session) {
            void acceptInvitation(token, router);
        }
    }, [session, token, router]);

    if (isSessionPending || session) {
        return <Loader />;
    }

    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-muted/50 p-4">
            <div className="w-full max-w-md space-y-6">
                <div className="text-center">
                    <h1 className="font-bold text-2xl">
                        Join {invitation.organizationName}
                    </h1>
                    <p className="text-muted-foreground text-sm">
                        You have been invited to join this organization.
                    </p>
                </div>

                <Tabs
                    value={activeTab}
                    onValueChange={setActiveTab}
                    className="w-full"
                >
                    {passwordSignUpAllowed && (
                        <TabsList className="grid w-full grid-cols-2">
                            <TabsTrigger value="register">Register</TabsTrigger>
                            <TabsTrigger value="login">Login</TabsTrigger>
                        </TabsList>
                    )}
                    <div className="mt-6">
                        <TabsContent value="login" className="m-0">
                            <SignInForm
                                showRegister={false}
                                showDiscordLogin={false}
                                showGithubLogin={false}
                                onSuccess={acceptInvite}
                                email={invitation.email}
                                emailReadOnly
                            />
                        </TabsContent>
                        <TabsContent value="register" className="m-0">
                            <SignUpForm
                                showLogin={false}
                                showDiscordLogin={false}
                                showGithubLogin={false}
                                onSuccess={acceptInvite}
                                email={invitation.email}
                                emailReadOnly
                            />
                        </TabsContent>
                    </div>
                </Tabs>
            </div>
        </div>
    );
}
