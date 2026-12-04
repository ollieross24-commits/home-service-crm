import "server-only";
import type { Tx } from "@/server/db/client";
import type { SetupFacts } from "@/lib/onboarding";

/** First-week progress for each trade the business runs. Filled in as each trade's module records work. */
export async function tradeSetupFacts(_tx: Tx, _organizationId: string, _industries: readonly string[]): Promise<Partial<SetupFacts>> {
  return {};
}
