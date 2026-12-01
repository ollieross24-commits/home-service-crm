"use client";
import { Suspense } from "react";
import { UrlSearchInput } from "@/components/ui/search-input";

export function ConversationSearch() {
  return (
    <Suspense>
      <UrlSearchInput placeholder="Search name, number or text" />
    </Suspense>
  );
}
