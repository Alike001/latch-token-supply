import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { findChain, SupplyError } from "../src/chains.js";
import * as net from "../src/net.js";
import { formatUnits } from "../src/net.js";
import { bitcoinIssued, decodeString, type ListToken, pickFromList, resolveTarget, splitTokenAndChain, tokenSupply } from "../src/supply.js";

// rpc makes network calls; it is replaced per test. formatUnits and the rest are the real code.
vi.mock("../src/net.js", async (original) => ({ ...(await original<typeof import("../src/net.js")>()), rpc: vi.fn(), getText: vi.fn() }));

const code = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return (e as SupplyError).code;
  }
  return "ok";
};

describe("splitTokenAndChain", () => {
  it.each([
    ["USDC on Base", "USDC", "Base"],
    ["base USDC", "USDC", "base"],
    ["USDT (Arbitrum One)", "USDT", "Arbitrum One"],
    ["USDC on BNB Smart Chain", "USDC", "BNB Smart Chain"],
    ["chain 8453 USDC", "USDC", "8453"],
    ["ARB on arbitrum", "ARB", "arbitrum"],
    ["total supply of WETH on OP Mainnet", "WETH", "OP Mainnet"],
    ["0x514910771AF9Ca656af840dff83E8264EcF986CA on ethereum", "0x514910771AF9Ca656af840dff83E8264EcF986CA", "ethereum"],
    ["USDC", "USDC", null],
    ["What is the total supply of USDC on Base?", "USDC", "Base"],
    ["How many WBTC tokens exist on Ethereum now?", "WBTC", "Ethereum"],
  ])("%s", (input, token, chain) => {
    expect(splitTokenAndChain(input)).toEqual({ token, chain });
  });
});

describe("resolveTarget", () => {
  it("maps listed symbols to the issuer's contract", () => {
    expect(resolveTarget({ token: "USDC on Base" })).toMatchObject({ kind: "evm", contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" });
    expect(resolveTarget({ token: "USDT", chain: "polygon" })).toMatchObject({ kind: "evm", contract: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F" });
    expect(resolveTarget({ token: "USDC on Solana" })).toMatchObject({ kind: "spl", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" });
  });

  it("defaults a multi-chain symbol to Ethereum, and a one-chain symbol to its chain", () => {
    expect(resolveTarget({ token: "USDC" })).toMatchObject({ kind: "evm", chainGiven: false, contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" });
    expect(resolveTarget({ token: "OP" })).toMatchObject({ kind: "evm", contract: "0x4200000000000000000000000000000000000042" });
    expect(resolveTarget({ token: "ARB" })).toMatchObject({ kind: "evm", contract: "0x912CE59144191C1204E64559FE8253a0e49E6548" });
  });

  it("reads native supply where the chain keeps one, and refuses where it does not", () => {
    expect(resolveTarget({ token: "BTC" }).kind).toBe("btc");
    expect(resolveTarget({ token: "SOL" }).kind).toBe("sol");
    expect(code(() => resolveTarget({ token: "ETH" }))).toBe("native_coin_no_contract");
    expect(code(() => resolveTarget({ token: "BNB" }))).toBe("native_coin_no_contract");
    expect(code(() => resolveTarget({ token: "AVAX on avalanche" }))).toBe("native_coin_no_contract");
  });

  it("refuses unlisted symbols, since a symbol is not an identity", () => {
    expect(code(() => resolveTarget({ token: "PEPE on ethereum" }))).toBe("token_not_listed");
    expect(code(() => resolveTarget({ token: "USDC on Tron" }))).toBe("chain_not_supported");
    expect(code(() => resolveTarget({ token: "" }))).toBe("token_required");
  });

  it("sums across chains only for Circle's native USDC", () => {
    expect(resolveTarget({ token: "USDC", chain: "all chains" }).kind).toBe("all-usdc");
    expect(code(() => resolveTarget({ token: "USDT", chain: "all" }))).toBe("cross_chain_not_supported");
  });
});

describe("bitcoinIssued", () => {
  it("follows the subsidy schedule exactly", () => {
    expect(formatUnits(bitcoinIssued(0), 8)).toBe("50");
    // Blocks 0..839,999 are the first four eras: 10.5M + 5.25M + 2.625M + 1.3125M.
    expect(formatUnits(bitcoinIssued(839_999), 8)).toBe("19687500");
    expect(formatUnits(bitcoinIssued(840_000), 8)).toBe("19687503.125");
    // The schedule never reaches 21 million.
    expect(bitcoinIssued(10_000_000) < 21_000_000n * 100_000_000n).toBe(true);
  });
});

describe("decodeString", () => {
  it("reads ABI strings and bytes32 symbols", () => {
    const abi = `0x${"20".padStart(64, "0")}${"4".padStart(64, "0")}${Buffer.from("USDC").toString("hex").padEnd(64, "0")}`;
    expect(decodeString(abi)).toBe("USDC");
    expect(decodeString(`0x${Buffer.from("MKR").toString("hex").padEnd(64, "0")}`)).toBe("MKR");
  });
});

describe("tokenSupply on EVM", () => {
  afterEach(() => vi.mocked(net.rpc).mockReset());

  // A fake node: chain id, head, symbol, decimals, totalSupply and the block header. `supply` may differ per host.
  function node(supply: (host: string) => bigint) {
    const symbol = `0x${"20".padStart(64, "0")}${"4".padStart(64, "0")}${Buffer.from("USDC").toString("hex").padEnd(64, "0")}`;
    vi.mocked(net.rpc).mockImplementation(async (url: string, method: string, params: unknown[]) => {
      const host = new URL(url).host;
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_blockNumber") return host.includes("drpc") ? "0x100" : "0x101";
      if (method === "eth_getBlockByNumber") return { timestamp: "0x6950b2a0" };
      const data = (params[0] as { data: string }).data;
      if (data === "0x95d89b41") return symbol;
      if (data === "0x313ce567") return `0x${"6".padStart(64, "0")}`;
      if (data === "0x18160ddd") return `0x${supply(host).toString(16)}`;
      throw new Error(`unexpected ${method}`);
    });
  }

  it("reads both nodes at the same block and reports agreement", async () => {
    node(() => 4_251_019_652_632_736n);
    const a = await tokenSupply({ token: "USDC on Base" });
    expect(a.total_supply_exact).toBe("4251019652.632736");
    expect(a.block).toBe(0xff); // the lower head, one block back
    expect(a.providers_agree).toBe(true);
    expect(a.answer).toContain("both agree");
    const blocks = vi.mocked(net.rpc).mock.calls.filter((c) => c[1] === "eth_call").map((c) => c[2][1]);
    expect(new Set(blocks)).toEqual(new Set(["0xff"]));
  });

  it("says so when the nodes disagree", async () => {
    node((host) => (host.includes("drpc") ? 2n : 1n));
    const a = await tokenSupply({ token: "USDC on Base" });
    expect(a.providers_agree).toBe(false);
    expect(a.answer).toContain("they differ");
  });

  it("states the default chain when none was given", async () => {
    vi.mocked(net.rpc).mockImplementation(async (_url: string, method: string, params: unknown[]) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_blockNumber") return "0x10";
      if (method === "eth_getBlockByNumber") return { timestamp: "0x6950b2a0" };
      const data = (params[0] as { data: string }).data;
      return data === "0x313ce567" ? `0x${"6".padStart(64, "0")}` : data === "0x18160ddd" ? "0x1" : "0x";
    });
    const a = await tokenSupply({ token: "USDC" });
    expect(a.chain).toBe("ethereum");
    expect(a.answer).toContain("No chain was given, so Ethereum mainnet was read");
  });
});

describe("token-list fallback", () => {
  // test/tokenlist.fixture.json: entries of the Uniswap Labs default token list, recorded 2026-12-30.
  const list = JSON.parse(readFileSync(new URL("./tokenlist.fixture.json", import.meta.url), "utf8")).tokens as ListToken[];

  it("finds a symbol on the chain asked", () => {
    expect(pickFromList(list, "EURC", findChain("base"))).toMatchObject({ address: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42" });
    expect(pickFromList(list, "eurc", findChain("solana"))).toMatchObject({ address: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr" });
  });

  it("with no chain prefers Ethereum", () => {
    expect(pickFromList(list, "SHIB", null)).toMatchObject({ chain: { key: "ethereum" }, address: "0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE" });
  });

  it("returns nothing for a symbol it does not have there", () => {
    expect(pickFromList(list, "SHIB", findChain("base"))).toBeNull();
    expect(pickFromList(list, "NOPE", null)).toBeNull();
  });

  it("reads the contract given beside a symbol, and keeps the symbol to check", () => {
    expect(resolveTarget({ token: "LDO (0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32) on ethereum" })).toMatchObject({
      kind: "evm",
      contract: "0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32",
      expectSymbol: "LDO",
    });
  });
});

describe("symbol check", () => {
  afterEach(() => vi.mocked(net.rpc).mockReset());

  it("refuses a contract that is not the token named beside it", async () => {
    const usdc = `0x${"20".padStart(64, "0")}${"4".padStart(64, "0")}${Buffer.from("USDC").toString("hex").padEnd(64, "0")}`;
    vi.mocked(net.rpc).mockImplementation(async (_url: string, method: string, params: unknown[]) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_blockNumber") return "0x10";
      if (method === "eth_getBlockByNumber") return { timestamp: "0x6950b2a0" };
      const data = (params[0] as { data: string }).data;
      return data === "0x95d89b41" ? usdc : data === "0x313ce567" ? `0x${"6".padStart(64, "0")}` : "0x1";
    });
    await expect(tokenSupply({ token: "USDT (0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48) on ethereum" })).rejects.toMatchObject({ code: "symbol_mismatch" });
    await expect(tokenSupply({ token: "PEPE (0x1111111111111111111111111111111111111111) on ethereum" })).rejects.toMatchObject({ code: "symbol_mismatch" });
    await expect(tokenSupply({ token: "USDC (0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48) on ethereum" })).resolves.toMatchObject({ token_symbol: "USDC" });
  });
});
