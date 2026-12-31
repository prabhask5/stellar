"use client";

import { useRef, useState } from "react";
import { IconButton } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import { CopyIcon } from "@/components/ui/icons-more";
import { said } from "@/lib/client/messages";

/** Something to take along: a line with a button that copies it. */
export function Copies({ name, children }: { name: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(children);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // No clipboard without https: it is selected, to be copied by hand.
      if (code.current) getSelection()?.selectAllChildren(code.current);
      said("Selected. Copy it from here.");
    }
  };
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[14px] font-semibold leading-5">{name}</p>
      <div className="flex min-h-[50px] items-center rounded-button bg-[rgba(10,8,28,0.5)] pl-[15px] pr-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.13)]">
        <code
          ref={code}
          className="min-w-0 flex-1 select-all break-all py-2 font-mono text-[14px] leading-[1.5] text-fg"
        >
          {children}
        </code>
        <IconButton
          label={copied ? "Copied" : `Copy: ${name}`}
          variant="plain"
          onClick={() => void copy()}
        >
          {copied ? <CheckIcon size={20} className="text-success" /> : <CopyIcon size={20} />}
        </IconButton>
      </div>
    </div>
  );
}
