"use client";

import { useState } from "react";

export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          // Clipboard is unavailable over plain http on some browsers.
          window.prompt("Copy:", value);
        }
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}
