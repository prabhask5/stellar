"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { calm, play, SPRING } from "@/lib/client/motion";

/** A number that rolls to its new value, digit by digit, up when it grows and down when it shrinks. */
export function Roll({ value }: { value: string | number }) {
  const text = String(value);
  const ref = useRef<HTMLSpanElement>(null);
  // Plain text while it rests (one word for a screen reader), one element per digit while it rolls.
  const [rested, setRested] = useState(text);
  const rolling = rested !== text;
  useLayoutEffect(() => {
    if (!rolling) return;
    if (calm() || !ref.current || ref.current.closest("[data-waiting]")) {
      setRested(text);
      return;
    }
    const up = parseFloat(text) >= parseFloat(rested);
    [...ref.current.children].forEach((digit, i) => {
      if (rested[rested.length - text.length + i] === text[i]) return;
      play(
        digit,
        [
          { transform: `translateY(${up ? 65 : -65}%)`, opacity: 0, filter: "blur(4px)" },
          { transform: "none", opacity: 1, filter: "none" },
        ],
        { duration: 480, delay: i * 35, easing: SPRING, fill: "backwards" },
      );
    });
    const rest = setTimeout(() => setRested(text), 480 + text.length * 35);
    return () => clearTimeout(rest);
    // `rested` is what it rolls from; it only changes when this has finished.
  }, [text, rolling]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rolling) return <>{text}</>;
  return (
    <span ref={ref} className="inline-block whitespace-pre">
      {[...text].map((c, i) => (
        <span key={text.length - i} className="inline-block">
          {c}
        </span>
      ))}
    </span>
  );
}
