import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { stopInfo } from "@/server/domain/outbound/messages";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { stopAction } from "./actions";

export const metadata: Metadata = { title: "Stop emails", robots: { index: false } };

export default async function StopPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = await stopInfo(token);
  if (!info) notFound();
  return (
    <main className="min-h-dvh bg-background px-3 py-10">
      <Card className="mx-auto max-w-md">
        <CardBody className="space-y-4 py-8 text-center">
          <h1 className="text-xl font-semibold">{info.orgName ?? "You're off the list"}</h1>
          {info.stopped ? (
            <p className="text-muted-foreground">You won&apos;t get any more emails{info.orgName ? ` from ${info.orgName}` : ""}.</p>
          ) : (
            <>
              <p className="text-muted-foreground">Stop all emails from {info.orgName}?</p>
              <form action={stopAction.bind(null, token)}>
                <Button size="lg" type="submit">
                  Stop emails
                </Button>
              </form>
            </>
          )}
        </CardBody>
      </Card>
    </main>
  );
}
