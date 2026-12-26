import { businessKind } from "@/lib/industries";
import { can, type Actor } from "@/server/domain/_core/actor";
import { personalAiReady } from "@/server/domain/ai";
import { mainAiReady } from "@/server/domain/ai/main";
import { trainingProgress } from "@/server/domain/ai/training";
import { AskBox } from "./ask-box";

/** Shown only to somebody who has the AI, like everything else the AI does. */
export async function AskHome({ actor }: { actor: Actor }) {
  if (!(await personalAiReady(actor))) return null;
  return <AskBox kind={businessKind(actor.industries)} name={actor.organizationName} taught={can(actor, "settings.manage") ? await trainingProgress(actor) : null} main={await mainAiReady(actor)} />;
}
