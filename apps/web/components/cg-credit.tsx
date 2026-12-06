/** The attribution every block of Coingecko-sourced figures carries. */
export const CG_CREDIT = "Data by Coingecko API";

export function CgCredit({ className = "" }: { className?: string }) {
  return (
    <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className={`inline-block text-[0.7rem] text-faint underline-offset-2 hover:text-muted hover:underline ${className}`}>
      {CG_CREDIT}
    </a>
  );
}
