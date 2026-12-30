// Check every listed token contract on-chain: its symbol() and decimals(). Run: npx tsx scripts/check-tokens.mts
import { CHAINS } from "../src/chains.js";
async function call(url: string, to: string, data: string) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) });
  return ((await r.json()) as { result?: string }).result ?? "";
}
function str(hex: string) {
  const b = Buffer.from(hex.slice(2), "hex");
  if (b.length === 32) return b.toString("utf8").replace(/\0+$/, "");
  const len = Number(BigInt("0x" + b.subarray(32, 64).toString("hex")));
  return b.subarray(64, 64 + len).toString("utf8");
}
for (const c of CHAINS) {
  if (c.family !== "evm") continue;
  for (const t of c.tokens) {
    const sym = str(await call(c.rpcs[0], t.address, "0x95d89b41"));
    const dec = Number(BigInt(await call(c.rpcs[0], t.address, "0x313ce567")));
    console.log(c.key.padEnd(10), t.symbol.padEnd(5), "->", JSON.stringify(sym), dec, sym.toUpperCase().includes(t.symbol) ? "OK" : "CHECK");
  }
}
for (const m of ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]) {
  const r = await fetch("https://solana-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [m, { encoding: "jsonParsed" }] }) });
  const v = ((await r.json()) as any).result?.value?.data?.parsed?.info;
  console.log("solana", m.slice(0, 6), "decimals", v?.decimals, "supply", v?.supply?.slice(0, 6), "mintAuthority", v?.mintAuthority);
}
