import { Button } from "primereact/button";
import { InputText } from "primereact/inputtext";
import { useState } from "react";
import type { AnswerFields, QuestionView } from "../../lib/api";

interface Props {
  question: QuestionView;
  disabled: boolean;
  onAnswer: (answer: AnswerFields) => void;
}

export function AnswerInput({ question, disabled, onAnswer }: Props) {
  switch (question.kind) {
    case "MULTIPLE_CHOICE":
      return (
        <MultipleChoiceInput options={question.options} disabled={disabled} onAnswer={onAnswer} />
      );
    case "TEXT_ENTRY":
      return <TextEntryInput disabled={disabled} onAnswer={onAnswer} />;
    case "WORD_ORDER":
      return <WordOrderInput words={question.words} disabled={disabled} onAnswer={onAnswer} />;
  }
}

function MultipleChoiceInput({
  options,
  disabled,
  onAnswer,
}: {
  options: { id: string; text: string }[];
  disabled: boolean;
  onAnswer: (answer: AnswerFields) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map((option) => (
        <Button
          key={option.id}
          label={option.text}
          outlined
          disabled={disabled}
          onClick={() => onAnswer({ optionId: option.id })}
        />
      ))}
    </div>
  );
}

function TextEntryInput({
  disabled,
  onAnswer,
}: {
  disabled: boolean;
  onAnswer: (answer: AnswerFields) => void;
}) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onAnswer({ text });
      }}
    >
      <InputText
        aria-label="Your answer"
        className="flex-1"
        value={text}
        maxLength={200}
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" label="Submit" disabled={disabled || !text.trim()} />
    </form>
  );
}

function WordOrderInput({
  words,
  disabled,
  onAnswer,
}: {
  words: string[];
  disabled: boolean;
  onAnswer: (answer: AnswerFields) => void;
}) {
  const [placed, setPlaced] = useState<number[]>([]);
  const isComplete = placed.length === words.length;

  return (
    <div className="flex flex-col gap-3">
      <fieldset
        className="flex min-h-12 flex-wrap gap-2 rounded border-2 border-dashed border-gray-300 p-2"
        aria-label="Your sentence"
      >
        {placed.map((tile) => (
          <Button
            key={tile}
            label={words[tile]}
            size="small"
            disabled={disabled}
            onClick={() => setPlaced(placed.filter((t) => t !== tile))}
          />
        ))}
      </fieldset>
      <fieldset className="flex flex-wrap gap-2" aria-label="Words">
        {words.map((word, tile) =>
          placed.includes(tile) ? null : (
            <Button
              // biome-ignore lint/suspicious/noArrayIndexKey: equal words are told apart by position
              key={tile}
              label={word}
              size="small"
              outlined
              disabled={disabled}
              onClick={() => setPlaced([...placed, tile])}
            />
          ),
        )}
      </fieldset>
      <Button
        label="Submit"
        className="self-start"
        disabled={disabled || !isComplete}
        onClick={() => onAnswer({ words: placed.map((tile) => words[tile] as string) })}
      />
    </div>
  );
}
