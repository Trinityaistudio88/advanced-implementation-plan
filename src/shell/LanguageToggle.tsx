import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

export function LanguageToggle() {
  const lang = useApp((s) => s.preferences.language);
  return (
    <div
      role="group"
      aria-label="Language / Idioma"
      className="flex rounded-full border border-border p-0.5 text-xs"
    >
      {(["en", "es"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => services.profile.updatePreferences({ language: l })}
          className={cn(
            "min-h-8 cursor-pointer rounded-full px-3 font-medium uppercase",
            lang === l ? "bg-foreground text-background" : "text-muted-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
