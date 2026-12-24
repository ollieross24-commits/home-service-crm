import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicChat } from "@/server/domain/webchat";
import { ChatWindow } from "./chat-window";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await publicChat((await params).slug);
  return { title: c ? `Chat with ${c.name}` : "Chat", robots: { index: false } };
}

/** The chat window. It opens in a frame on the business's website, and works on its own as a link too. */
export default async function ChatPage({ params, searchParams }: Props) {
  const { page } = await searchParams;
  const c = await publicChat((await params).slug);
  if (!c) notFound();
  return <ChatWindow chat={c} page={typeof page === "string" ? page : null} />;
}
