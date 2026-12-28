import { useCallback } from "react";
import type { L, Lang } from "@/domain/types";
import { useApp } from "@/store/store";
import { es } from "./es";

/**
 * Centralized localization.
 * English is the source language: every interface string is written once in English
 * and looked up in the Spanish dictionary (src/i18n/es.ts). A test checks that no
 * string used in the interface is missing from that dictionary.
 */
const DICTIONARIES: Record<Lang, Record<string, string>> = { en: {}, es };

export type Vars = Record<string, string | number>;

export function translate(lang: Lang, text: string, vars?: Vars): string {
  const found = DICTIONARIES[lang][text];
  // Development aid: lists strings that still lack a translation (read by the browser check).
  if (found === undefined && lang !== "en" && import.meta.env.DEV) {
    const g = globalThis as { __i18nMissing?: Set<string> };
    (g.__i18nMissing ??= new Set()).add(text);
  }
  let out = found ?? text;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

export function localize(value: L | undefined, lang: Lang): string {
  if (value === undefined) return "";
  return typeof value === "string" ? value : value[lang];
}

export function useI18n() {
  const lang = useApp((s) => s.preferences.language);
  const t = useCallback((text: string, vars?: Vars) => translate(lang, text, vars), [lang]);
  const tx = useCallback((value: L | undefined) => localize(value, lang), [lang]);
  return { lang, t, tx };
}

export function formatDate(iso: string, lang: Lang, opts?: Intl.DateTimeFormatOptions): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(
    lang === "es" ? "es" : "en-US",
    opts ?? { month: "short", day: "numeric" },
  ).format(d);
}

export function formatRelative(iso: string, lang: Lang, now: number = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 60000);
  const rtf = new Intl.RelativeTimeFormat(lang === "es" ? "es" : "en", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(diff, "minute");
  if (abs < 60 * 24) return rtf.format(Math.round(diff / 60), "hour");
  return rtf.format(Math.round(diff / 1440), "day");
}
