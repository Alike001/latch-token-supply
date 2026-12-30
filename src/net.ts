// HTTP helpers: JSON-RPC and JSON GET, with one retry on throttling or a timeout.

const USER_AGENT = "latch-token-supply/1.0 (+https://github.com/Alike001/latch-token-supply)";

const retryable = (error: unknown) => /HTTP (408|429|5\d\d)|TimeoutError|TypeError|fetch failed/.test(String((error as Error).message));

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // Free public tiers throttle bursts: one retry after a short pause.
    if (!retryable(error)) throw error;
    await new Promise((r) => setTimeout(r, 400));
    return run();
  }
}

export function rpc<T>(url: string, method: string, params: unknown[], timeoutMs = 7000): Promise<T> {
  return withRetry(async () => {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": USER_AGENT },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new Error(`${new URL(url).host} ${method}: ${(error as Error).name}`);
    }
    if (!response.ok) throw new Error(`${new URL(url).host} ${method}: HTTP ${response.status}`);
    const body = (await response.json()) as { result?: T; error?: { message: string } };
    if (body.error || body.result === undefined) throw new Error(`${new URL(url).host} ${method}: ${body.error?.message ?? "no result"}`);
    return body.result;
  });
}

export function getJson<T>(url: string): Promise<T> {
  return withRetry(async () => {
    let response: Response;
    try {
      response = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(7000) });
    } catch (error) {
      throw new Error(`${new URL(url).host}: ${(error as Error).name}`);
    }
    if (response.status === 400) throw new Error(`${new URL(url).host}: HTTP 400 ${(await response.text()).slice(0, 80)}`);
    if (!response.ok) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
    return (await response.json()) as T;
  });
}

export function getText(url: string): Promise<string> {
  return withRetry(async () => {
    const response = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
    return response.text();
  });
}

/** Integer base units to a decimal string, exactly (no floating point): 1234500n, 6 → "1.2345". */
export function formatUnits(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const digits = (negative ? -raw : raw).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? digits.slice(digits.length - decimals).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
