import Link from "next/link";
import { ArrowRight, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="card mx-auto max-w-lg">
      <EmptyState
        icon={<SearchX size={18} />}
        title="Nothing here"
        action={
          <Link href="/" className="btn btn-primary">
            Check a wallet <ArrowRight size={15} />
          </Link>
        }
      >
        This report or run does not exist, or it was saved on another server before the shared database was set up.
      </EmptyState>
    </div>
  );
}
