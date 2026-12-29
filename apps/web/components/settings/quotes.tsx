"use client";

import { type FormEvent, useMemo, useState } from "react";
import { inputClass } from "@/components/ui/field";
import { Key } from "@/components/ui/key";
import { useCollection } from "@/lib/client/data/hooks";
import { addQuote, deleteQuote } from "@/lib/client/data/settings";
import { Row, Rows, Say } from "./parts";

export function Quotes() {
  const { rows } = useCollection("sp_quotes");
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const mine = useMemo(
    () => rows.filter((q) => !q.is_builtin).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [rows],
  );
  const builtin = rows.length - mine.length;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    addQuote(text, author);
    setText("");
    setAuthor("");
  };

  return (
    <>
      <Say>
        The Goals page shows one of them: of {builtin || "the"} that are there, and of those you
        add.
      </Say>
      <form onSubmit={submit} className="glass flex flex-col gap-2.5 rounded-list p-4">
        <label htmlFor="quote-text" className="text-[14px] font-semibold leading-5">
          A line worth remembering
        </label>
        <textarea
          autoComplete="off"
          enterKeyHint="enter"
          autoCapitalize="sentences"
          id="quote-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          rows={2}
          className={`${inputClass} h-auto resize-none py-2.5 leading-snug`}
        />
        <label htmlFor="quote-author" className="mt-1 text-[14px] font-semibold leading-5">
          Who said it
        </label>
        <input
          autoComplete="off"
          enterKeyHint="done"
          id="quote-author"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          maxLength={120}
          placeholder="Nobody you remember"
          className={inputClass}
        />
        <Key main type="submit" className="mt-2" disabled={!text.trim()}>
          Add it
        </Key>
      </form>
      {mine.length > 0 && (
        <div className="mt-3.5">
          <Rows label="Your quotes">
            {mine.map((q) => (
              <Row
                key={q.id}
                item
                name={<span className="font-normal">“{q.text}”</span>}
                about={q.author || undefined}
                end={
                  <Key
                    small
                    aria-label={`Remove quote: ${q.text.slice(0, 40)}`}
                    onClick={() => deleteQuote(q.id)}
                  >
                    Remove
                  </Key>
                }
              />
            ))}
          </Rows>
        </div>
      )}
    </>
  );
}
