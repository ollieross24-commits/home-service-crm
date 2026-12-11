"use client";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

// The theme script only does its job in the server's HTML, where it runs before the first paint. Next renders its 404
// pages on the client without hydrating, and React warns about any script it creates there, so on the client the tag
// is marked as data. next-themes sets the theme from its own effect either way, and already tells the server and
// client copies of the tag apart (its nonce) with suppressHydrationWarning.
const clientScriptProps = typeof window === "undefined" ? undefined : { type: "application/json" };

export function ThemeProvider(props: ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider scriptProps={clientScriptProps} {...props} />;
}
