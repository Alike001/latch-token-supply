import type { IncomingMessage, ServerResponse } from "node:http";

import { CHAINS, SupplyError } from "./chains.js";
import { type Answer, tokenSupply } from "./supply.js";

export const ABOUT = {
  name: "Latch Token Supply",
  intent: "TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL",
  description:
    "Total supply of a token in whole tokens, read from the chain itself at one stated block from two independent nodes, " +
    "with their agreement reported: ERC-20 totalSupply() on 14 EVM chains and Sepolia (PublicNode and dRPC), SPL " +
    "getTokenSupply and SOL getSupply on Solana, and BTC from the subsidy schedule at the tip both mempool.space and " +
    "Blockstream have reached. Symbols map to a curated list of issuer contracts checked on-chain, then to the Uniswap Labs " +
    "default token list with the contract's own symbol() checked; any token can be given by contract or mint address. " +
    "chain=all sums Circle's native USDC across the listed chains.",
  endpoint: "GET /supply?token=<symbol or contract, and its chain>&chain=<optional>",
  chains: CHAINS.map((c) => ({ chain: c.key, name: c.name, tokens: c.tokens.map((t) => t.symbol) })),
  examples: ["/supply?token=USDC on Base", "/supply?token=USDT&chain=ethereum", "/supply?token=BTC", "/supply?token=USDC&chain=all"],
  source_code: "https://github.com/Alike001/latch-token-supply",
};

/** The answer a buyer reads. ?detail=full adds each provider's reading. */
export function compact(a: Answer) {
  const { readings: _r, provider_errors: _e, read_at: _t, ...rest } = a;
  return rest;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method_not_allowed" });
  if (url.pathname === "/health") return send(res, 200, { ok: true, node: process.version });
  const isSupply = url.pathname === "/supply" || url.pathname === "/api/supply";
  const isRoot = url.pathname === "/" || url.pathname === "/api" || url.pathname === "/api/index";
  if (!isSupply && !isRoot) return send(res, 404, { error: "not_found", see: "/" });
  const token = (url.searchParams.get("token") ?? url.searchParams.get("asset") ?? url.searchParams.get("symbol") ?? "").trim();
  const chain = (url.searchParams.get("chain") ?? url.searchParams.get("network") ?? "").trim();
  if (isRoot && !token) return send(res, 200, ABOUT);
  if (token.length > 160 || chain.length > 60) return send(res, 400, { error: "input_too_long" });
  try {
    const answer = await tokenSupply({ token, chain });
    const body = url.searchParams.get("detail") === "full" ? answer : compact(answer);
    // The question as received and the answer sent, so a validation run can be checked afterwards.
    console.log(JSON.stringify({ query: url.search, answer: body }));
    send(res, 200, body);
  } catch (error) {
    if (error instanceof SupplyError) {
      console.log(JSON.stringify({ query: url.search, status: error.status, error: error.code }));
      return send(res, error.status, { error: error.code, message: error.message, token, chain });
    }
    const message = String((error as Error).message ?? error);
    console.error(error);
    // Anything else that names an upstream host is a provider failure (502), not a bug in this service.
    if (/\.(com|org|info|space|io)\b/.test(message)) return send(res, 502, { error: "upstream_error", message, token, chain });
    send(res, 500, { error: "internal_error" });
  }
}
