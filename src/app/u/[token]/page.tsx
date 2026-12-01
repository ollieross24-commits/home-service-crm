import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { unsubscribeInfo } from "@/server/domain/marketing";
import { Card, CardBody } from "@/components/ui/card";
import { UnsubscribeButton } from "./unsubscribe-button";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = await unsubscribeInfo(token);
  if (!info) notFound();
  const what = info.channel === "email" ? "emails" : "texts";
  return (
    <div className="min-h-dvh bg-background px-3 py-10">
      <Card className="mx-auto max-w-md">
        <CardBody className="space-y-3 py-8 text-center">
          <h1 className="text-xl font-semibold">{info.orgName}</h1>
          {info.subscribed ? (
            <>
              <p className="text-muted-foreground">Stop receiving promotional {what} from {info.orgName}?</p>
              <UnsubscribeButton token={token} what={what} />
            </>
          ) : (
            <p className="text-muted-foreground">You&apos;re unsubscribed. You won&apos;t get promotional {what} from {info.orgName}. You&apos;ll still get messages about work you book, like appointment reminders and invoices.</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
