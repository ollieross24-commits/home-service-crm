import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getWebChat } from "@/server/domain/webchat";
import { appUrl } from "@/lib/app-url";
import { WebChatForm } from "./web-chat-form";

export const metadata: Metadata = { title: "Website chat" };

export default async function WebChatPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const { slug, ...initial } = await getWebChat(actor);
  return (
    <WebChatForm
      initial={initial}
      canEdit={can(actor, "settings.manage")}
      name={actor.organizationName}
      code={`<script src="${appUrl()}/chat.js" data-chat="${slug}" async></script>`}
      link={`${appUrl()}/chat/${slug}`}
    />
  );
}
