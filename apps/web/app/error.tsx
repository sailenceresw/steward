"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/ui";

/** Shown when a page fails on the server or in the browser. No stack trace reaches the screen. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="card mx-auto max-w-lg">
      <EmptyState
        icon={<TriangleAlert size={18} />}
        title="This page could not load"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-primary" onClick={reset}>
              <RefreshCw size={15} /> Try again
            </button>
            <Link href="/" className="btn">
              Check a wallet
            </Link>
          </div>
        }
      >
        A data provider may be slow or rate limiting requests. Nothing was sold or signed. Try again in a minute.
        {error.digest ? <span className="mt-2 block font-mono text-xs text-faint">Reference {error.digest}</span> : null}
      </EmptyState>
    </div>
  );
}
