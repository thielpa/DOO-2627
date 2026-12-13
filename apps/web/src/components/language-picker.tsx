import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Message } from "primereact/message";
import { api, unwrap } from "../lib/api";

const languageQueryKey = ["player-language"];

export function LanguagePicker() {
  const queryClient = useQueryClient();
  const language = useQuery({
    queryKey: languageQueryKey,
    queryFn: () => unwrap(api.api.me.language.$get()),
  });
  const chooseLanguage = useMutation({
    mutationFn: (selected: "DE" | "EN") =>
      unwrap(api.api.me.language.$put({ json: { language: selected } })),
    onSuccess: (value) => queryClient.setQueryData(languageQueryKey, value),
  });

  return (
    <div className="flex flex-col gap-2 self-start">
      <label htmlFor="active-language" className="font-medium">
        Practice language
      </label>
      <select
        id="active-language"
        className="rounded border border-gray-300 bg-white px-3 py-2"
        value={language.data?.language ?? "DE"}
        disabled={language.isPending || chooseLanguage.isPending}
        onChange={(event) => chooseLanguage.mutate(event.currentTarget.value as "DE" | "EN")}
      >
        <option value="DE">German</option>
        <option value="EN">English</option>
      </select>
      {language.isError && <Message severity="error" text={language.error.message} />}
      {chooseLanguage.isError && <Message severity="error" text={chooseLanguage.error.message} />}
      {chooseLanguage.isSuccess && (
        <span role="status">Practice language updated.</span>
      )}
    </div>
  );
}
