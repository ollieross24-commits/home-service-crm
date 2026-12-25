"use client";
import { useEffect } from "react";
import { keepClick } from "@/lib/ad-clicks";

/** On every public page an ad can lead to. Draws nothing. */
export function KeepClick() {
  useEffect(keepClick, []);
  return null;
}
