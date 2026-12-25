import { Barlow_Condensed, Bitter } from "next/font/google";

/** Headline faces for landing pages. Only fetched by a page that uses them. */
const sign = Barlow_Condensed({ subsets: ["latin"], weight: ["600"], display: "swap", preload: false });
const slab = Bitter({ subsets: ["latin"], weight: ["600"], display: "swap", preload: false });

export const HEADLINE = {
  plain: { face: "font-semibold tracking-[-0.02em]", hero: "text-[34px] leading-[1.08] @3xl:text-[52px]", head: "text-figure leading-tight @3xl:text-[30px]" },
  sign: { face: sign.className, hero: "text-[44px] leading-[0.98] @3xl:text-[72px]", head: "text-[32px] leading-none @3xl:text-[42px]" },
  slab: { face: slab.className, hero: "text-[33px] leading-[1.12] @3xl:text-[50px]", head: "text-figure leading-tight @3xl:text-[31px]" },
} as const;
