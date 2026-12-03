// The token that lets this browser control a run. The server keeps only its hash.
const key = (runId: string) => `steward.run.${runId}`;

export function saveRunToken(runId: string, token: string): void {
  try {
    localStorage.setItem(key(runId), token);
  } catch {
    // Storage blocked: the run still exists, but this browser cannot control it after a reload.
  }
}

export function loadRunToken(runId: string): string | null {
  try {
    return localStorage.getItem(key(runId));
  } catch {
    return null;
  }
}
