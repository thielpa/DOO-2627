import type { MatchSummary } from "../../lib/api";

type Language = MatchSummary["language"];

const languageNames: Record<Language, string> = {
  DE: "German",
  EN: "English",
};

export function LanguageTag({ language }: { language: Language }) {
  return (
    <span className="whitespace-nowrap rounded bg-blue-100 px-2 py-0.5 text-sm font-semibold text-blue-800">
      {languageNames[language]}
    </span>
  );
}
