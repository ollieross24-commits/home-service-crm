"use client";
import { useEffect } from "react";
import { reportOpenedAction } from "./actions";

/** Mail scanners fetch links too, but they don't stay and read. */
export function Opened({ token }: { token: string }) {
  useEffect(() => {
    const t = setTimeout(() => void reportOpenedAction(token), 2500);
    return () => clearTimeout(t);
  }, [token]);
  return null;
}
