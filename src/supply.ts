// Total supply of a token, read from the chain itself at one stated block from two independent nodes:
// ERC-20 totalSupply(), SPL getTokenSupply, SOL getSupply, and BTC from the block subsidy schedule at the tip height.
import { type BitcoinChain, CHAINS, type Chain, type EvmChain, findChain, type SolanaChain, SupplyError, type Token } from "./chains.js";
import { formatUnits, getText, rpc } from "./net.js";

const SELECTOR = { totalSupply: "0x18160ddd", decimals: "0x313ce567", symbol: "0x95d89b41" };
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface Request {
  token: string;
  chain?: string;
}

export type Target =
  | { kind: "evm"; chain: EvmChain; contract: string; listed: Token | null; chainGiven: boolean; expectSymbol?: string; fromList?: boolean }
  | { kind: "spl"; chain: SolanaChain; mint: string; listed: Token | null; chainGiven: boolean; expectSymbol?: string; fromList?: boolean }
  | { kind: "sol"; chain: SolanaChain }
  | { kind: "btc"; chain: BitcoinChain }
  | { kind: "all-usdc" };

/** "USDC on Base", "base USDC", "USDT (Arbitrum)", "0xA0b8… ethereum", "chain 8453 USDC": the chain part and the token part. */
export function splitTokenAndChain(input: string): { token: string; chain: string | null } {
  const text = input.trim().replace(/[()[\],:?!]|\.$/g, " ").replace(/\s+/g, " ").trim();
  const filler = (w: string) => /^(on|the|token|tokens|of|supply|total|in|network|chain|mainnet|what|is|current|how|many|are|there|exist|now|today|s)$/i.test(w);
  const isChain = (phrase: string) => {
    if (EVM_ADDRESS.test(phrase) || SOLANA_ADDRESS.test(phrase)) return false;
    try {
      findChain(phrase);
      return true;
    } catch {
      return false;
    }
  };
  // "X on Y": whatever follows the last "on" is the chain, so "ARB on Arbitrum" reads ARB as the token.
  const on = /^(.*\S)\s+on\s+(.+)$/i.exec(text);
  if (on) on[2] = on[2].split(" ").filter((w) => !/^(now|today|right|currently|please)$/i.test(w)).join(" ");
  // Unknown chain names still come back as the chain, so findChain refuses them by name instead of reading Ethereum.
  if (on && !EVM_ADDRESS.test(on[2].trim()) && (isChain(on[2].trim()) || /^[a-z][a-z0-9 -]{1,30}$/i.test(on[2].trim()))) return { token: on[1].split(" ").filter((w) => !filler(w)).join(" "), chain: on[2].trim() };
  const words = text.split(" ").filter((w) => !/^(on|the|token|tokens|of|supply|total|in|what|is|current|how|many|are|there|exist|now|today|s)$/i.test(w));
  // Otherwise the longest run of words that names a chain, scanning from the end, where the chain usually is.
  for (let size = Math.min(4, words.length - 1); size >= 1; size--) {
    for (let i = words.length - size; i >= 0; i--) {
      const phrase = words.slice(i, i + size).join(" ");
      const rest = [...words.slice(0, i), ...words.slice(i + size)].filter((w) => !filler(w));
      if (rest.length && isChain(phrase)) return { token: rest.join(" "), chain: phrase };
    }
  }
  return { token: words.filter((w) => !filler(w)).join(" "), chain: null };
}

const NATIVE_REFUSALS: Record<string, string> = {
  ETH: "ETH has no supply contract; its issuance and burn are not recorded in one on-chain counter. Ask for WETH for the wrapped token's supply.",
  BNB: "BNB has no supply contract on BNB Smart Chain; its supply is managed by burns on BNB Beacon Chain.",
  POL: "POL is an ERC-20 on Ethereum: ask for it by contract address on Ethereum.",
};

export function resolveTarget(request: Request): Target {
  const raw = request.token.trim();
  if (!raw) throw new SupplyError(400, "token_required", "Pass token: a symbol or contract address and its chain, e.g. token=USDC on Base");
  let { token, chain: chainText } = splitTokenAndChain(raw);
  if (request.chain?.trim()) chainText = request.chain.trim();
  // A contract given beside its symbol ("LDO (0x5A98…)"): read the contract, and check it carries that symbol.
  let expectSymbol: string | undefined;
  const parts = token.split(" ");
  const address = parts.find((w) => EVM_ADDRESS.test(w)) ?? (parts.length > 1 ? parts.find((w) => SOLANA_ADDRESS.test(w) && /\d/.test(w)) : undefined);
  if (address && parts.length > 1) {
    expectSymbol = parts.filter((w) => w !== address).join(" ");
    token = address;
  }
  const symbol = token.toUpperCase();

  if (chainText && /^(all|all chains|every chain|everywhere|cross[- ]chain)$/i.test(chainText)) {
    if (symbol === "USDC") return { kind: "all-usdc" };
    throw new SupplyError(422, "cross_chain_not_supported", `Supply across chains is given for USDC only, where Circle issues natively on each chain. Bridged ${token} on other chains is backed by tokens locked on its home chain, so adding them up would count the same tokens twice.`);
  }

  if (!chainText) {
    if (symbol === "BTC" || symbol === "BITCOIN") return { kind: "btc", chain: findChain("bitcoin") as BitcoinChain };
    if (symbol === "SOL" || symbol === "SOLANA") return { kind: "sol", chain: findChain("solana") as SolanaChain };
  }
  if (!chainText && !EVM_ADDRESS.test(token) && !SOLANA_ADDRESS.test(token)) {
    // A symbol listed on one chain only (ARB, OP) needs no chain; a chain's own coin has no contract.
    const homes = CHAINS.filter((c) => c.family === "evm" && c.key !== "sepolia" && c.tokens.some((t) => t.symbol === symbol));
    if (homes.length === 1) chainText = homes[0].key;
    else if (!homes.length) {
      const native = CHAINS.find((c) => c.native.toUpperCase() === symbol);
      if (native) {
        throw new SupplyError(422, "native_coin_no_contract", NATIVE_REFUSALS[symbol] ?? `${native.native} is ${native.name}'s own coin and has no supply contract to read.`);
      }
    }
  }
  const chain: Chain = chainText ? findChain(chainText) : EVM_ADDRESS.test(token) || !SOLANA_ADDRESS.test(token) ? CHAINS[0] : findChain("solana");
  const chainGiven = Boolean(chainText);

  if (chain.family === "bitcoin") {
    if (symbol !== "BTC" && symbol !== "BITCOIN" && symbol !== "") throw new SupplyError(422, "no_tokens_on_bitcoin", `Bitcoin has no ${token} token; ask for BTC`);
    return { kind: "btc", chain };
  }
  if (chain.family === "solana") {
    if (symbol === "SOL" || symbol === "SOLANA" || symbol === "") return { kind: "sol", chain };
    const listed = chain.tokens.find((t) => t.symbol === symbol || t.address === token) ?? null;
    if (listed) return { kind: "spl", chain, mint: listed.address, listed, chainGiven, expectSymbol };
    if (SOLANA_ADDRESS.test(token)) return { kind: "spl", chain, mint: token, listed: null, chainGiven, expectSymbol };
    throw notListed(token, chain);
  }
  if (NATIVE_REFUSALS[symbol] && symbol === chain.native.toUpperCase()) throw new SupplyError(422, "native_coin_no_contract", NATIVE_REFUSALS[symbol]);
  if (symbol === chain.native.toUpperCase()) {
    throw new SupplyError(422, "native_coin_no_contract", `${chain.native} is ${chain.name}'s own coin and has no supply contract to read.`);
  }
  const listed = chain.tokens.find((t) => t.symbol === symbol || t.address.toLowerCase() === token.toLowerCase()) ?? null;
  if (listed) return { kind: "evm", chain, contract: listed.address, listed, chainGiven, expectSymbol };
  if (EVM_ADDRESS.test(token)) return { kind: "evm", chain, contract: token, listed: null, chainGiven, expectSymbol };
  throw notListed(token, chain);
}

// --- token-list fallback -----------------------------------------------------------------------------------------

/** The Uniswap Labs default token list: where a symbol not in the checked list is looked up. Refreshed daily. */
export const TOKEN_LIST_URL = "https://tokens.uniswap.org";
const SOLANA_LIST_CHAIN_ID = 501000101; // the list's id for Solana

export interface ListToken {
  chainId: number;
  address: string;
  symbol: string;
  decimals: number;
}

let listCache: { until: number; tokens: Promise<ListToken[]> } | null = null;

export function loadTokenList(): Promise<ListToken[]> {
  if (listCache && listCache.until > Date.now()) return listCache.tokens;
  const tokens = getText(TOKEN_LIST_URL).then((t) => (JSON.parse(t) as { tokens: ListToken[] }).tokens);
  listCache = { until: Date.now() + 24 * 3_600_000, tokens };
  tokens.catch(() => (listCache = null));
  return tokens;
}

const listChainId = (c: Chain) => (c.family === "evm" ? c.chainId : c.family === "solana" ? SOLANA_LIST_CHAIN_ID : -1);

/** Find a symbol in the token list: on the chain asked, or with no chain on Ethereum, or on the one chain it is on. */
export function pickFromList(tokens: ListToken[], symbol: string, chain: Chain | null): { chain: Chain; address: string } | null {
  const same = tokens.filter((t) => t.symbol.toUpperCase() === symbol.toUpperCase());
  const supported = CHAINS.filter((c) => c.key !== "sepolia" && listChainId(c) > 0);
  let pick: { chain: Chain; hits: ListToken[] } | null = null;
  if (chain) pick = { chain, hits: same.filter((t) => t.chainId === listChainId(chain)) };
  else {
    const byChain = supported.map((c) => ({ chain: c, hits: same.filter((t) => t.chainId === listChainId(c)) })).filter((x) => x.hits.length);
    pick = byChain.find((x) => x.chain.key === "ethereum") ?? (byChain.length === 1 ? byChain[0] : null);
  }
  if (!pick || pick.hits.length !== 1) return null;
  return { chain: pick.chain, address: pick.hits[0].address };
}

async function fromTokenList(request: Request, original: SupplyError): Promise<Target> {
  const { token, chain: chainText } = splitTokenAndChain(request.token);
  const named = request.chain?.trim() || chainText;
  const chain = named ? findChain(named) : null;
  let tokens: ListToken[];
  try {
    tokens = await loadTokenList();
  } catch {
    throw original;
  }
  const hit = pickFromList(tokens, token, chain);
  if (!hit) throw original;
  if (hit.chain.family === "evm") return { kind: "evm", chain: hit.chain, contract: hit.address, listed: null, chainGiven: Boolean(chain), expectSymbol: token, fromList: true };
  if (hit.chain.family === "solana") return { kind: "spl", chain: hit.chain, mint: hit.address, listed: null, chainGiven: Boolean(chain), expectSymbol: token, fromList: true };
  throw original;
}

function notListed(token: string, chain: Chain): SupplyError {
  const known = chain.tokens.map((t) => t.symbol).join(", ") || "none";
  // A symbol is not an identity: many contracts call themselves "USDC". Unlisted ones must be given by address.
  return new SupplyError(
    404,
    "token_not_listed",
    `${token} is not a listed token on ${chain.name} (listed: ${known}). Pass its ${chain.family === "solana" ? "mint" : "contract"} address and chain instead.`,
  );
}

// --- readers -----------------------------------------------------------------------------------------------------

export interface Reading {
  provider: string;
  raw: bigint;
}

export interface Read {
  chain: Chain;
  contract: string | null;
  symbol: string;
  decimals: number;
  raw: bigint;
  block: number;
  as_of: string | null;
  readings: Reading[];
  errors: string[];
  note?: string;
}

const word = (hex: string) => hex.replace(/^0x/, "").padStart(64, "0");
const hexBlock = (n: number) => `0x${n.toString(16)}`;

/** Decode an ABI string return, or a bytes32 one (older tokens such as MKR). */
export function decodeString(hex: string): string {
  const bytes = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (bytes.length === 32) return bytes.toString("utf8").replace(/\0+$/, "");
  if (bytes.length < 64) return "";
  const length = Number(BigInt(`0x${bytes.subarray(32, 64).toString("hex")}`));
  return bytes.subarray(64, 64 + length).toString("utf8");
}

async function evmRead(chain: EvmChain, contract: string): Promise<Read> {
  // Both providers must serve this chain; a misrouted endpoint is dropped, never trusted.
  const heads = await Promise.allSettled(
    chain.rpcs.map(async (url) => {
      const [id, head] = await Promise.all([rpc<string>(url, "eth_chainId", []), rpc<string>(url, "eth_blockNumber", [])]);
      if (Number(BigInt(id)) !== chain.chainId) throw new Error(`${new URL(url).host} serves chain ${Number(BigInt(id))}, not ${chain.chainId}`);
      return { url, head: Number(BigInt(head)) };
    }),
  );
  const live = heads.flatMap((h) => (h.status === "fulfilled" ? [h.value] : []));
  const errors = heads.flatMap((h) => (h.status === "rejected" ? [String((h.reason as Error).message)] : []));
  if (!live.length) throw new SupplyError(502, "rpc_unavailable", `No RPC provider for ${chain.name} answered: ${errors.join("; ")}`);
  // One block both providers have: the lower head, one block back.
  const blockNumber = Math.min(...live.map((l) => l.head)) - 1;
  const block = hexBlock(blockNumber);
  const call = (url: string, data: string) => rpc<string>(url, "eth_call", [{ to: contract, data }, block]);

  const [symbolHex, decimalsHex] = await Promise.all([call(live[0].url, SELECTOR.symbol).catch(() => ""), call(live[0].url, SELECTOR.decimals).catch(() => "")]);
  if (!decimalsHex || decimalsHex === "0x") {
    throw new SupplyError(404, "not_a_token", `${contract} on ${chain.name} does not answer decimals(): it is not an ERC-20 token contract`);
  }
  const reads = await Promise.allSettled(
    live.map(async ({ url }) => {
      const result = await call(url, SELECTOR.totalSupply);
      if (!result || result === "0x") throw new Error(`${new URL(url).host}: totalSupply() returned nothing`);
      return { provider: new URL(url).host, raw: BigInt(result) };
    }),
  );
  const readings = reads.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  errors.push(...reads.flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message)] : [])));
  if (!readings.length) throw new SupplyError(502, "rpc_unavailable", `No provider returned totalSupply(): ${errors.join("; ")}`);
  const header = await rpc<{ timestamp: string }>(live[0].url, "eth_getBlockByNumber", [block, false]);
  return {
    chain,
    contract: contract.toLowerCase(),
    symbol: decodeString(symbolHex) || "unknown",
    decimals: Number(BigInt(decimalsHex)),
    raw: readings[0].raw,
    block: blockNumber,
    as_of: new Date(Number(BigInt(header.timestamp)) * 1000).toISOString(),
    readings,
    errors,
  };
}

// PublicNode's free Solana tier refuses supply calls ("indexed requests"). Token supply is read from Solana Labs and
// Tatum's public gateway; getSupply (SOL) is served keyless only by Solana Labs, and takes several seconds.
export const SOLANA_SUPPLY_RPCS = { token: ["https://api.mainnet-beta.solana.com", "https://solana-mainnet.gateway.tatum.io"], sol: ["https://api.mainnet-beta.solana.com"] };

async function solanaRead(chain: SolanaChain, mint: string | null): Promise<Read> {
  const results = await Promise.allSettled(
    (mint ? SOLANA_SUPPLY_RPCS.token : SOLANA_SUPPLY_RPCS.sol).map(async (url) => {
      if (mint) {
        const r = await rpc<{ context: { slot: number }; value: { amount: string; decimals: number } }>(url, "getTokenSupply", [mint, { commitment: "finalized" }]);
        return { url, slot: r.context.slot, raw: BigInt(r.value.amount), decimals: r.value.decimals };
      }
      const r = await rpc<{ context: { slot: number }; value: { total: number } }>(url, "getSupply", [{ commitment: "finalized", excludeNonCirculatingAccountsList: true }], 11000);
      return { url, slot: r.context.slot, raw: BigInt(r.value.total), decimals: chain.nativeDecimals };
    }),
  );
  const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const errors = results.flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message)] : []));
  if (!ok.length) {
    if (errors.some((e) => /not a Token mint|Invalid param|could not find/i.test(e))) throw new SupplyError(404, "not_a_token", `${mint} is not an SPL token mint`);
    throw new SupplyError(502, "rpc_unavailable", `No Solana RPC provider answered: ${errors.join("; ")}`);
  }
  const first = ok[0];
  const time = await rpc<number | null>(first.url, "getBlockTime", [first.slot]).catch(() => null);
  return {
    chain,
    contract: mint,
    symbol: mint ? "SPL token" : "SOL",
    decimals: first.decimals,
    raw: first.raw,
    block: first.slot,
    as_of: time ? new Date(time * 1000).toISOString() : null,
    // Finalized reads from two nodes can sit at different slots; each is reported with its own value.
    readings: ok.map((o) => ({ provider: new URL(o.url).host, raw: o.raw })),
    errors,
    note: mint ? undefined : "SOL total supply from getSupply, which includes staked and non-circulating SOL",
  };
}

/** Satoshis issued by the block subsidy up to and including block `height` (50 BTC, halving every 210,000 blocks). */
export function bitcoinIssued(height: number): bigint {
  let total = 0n;
  let subsidy = 50n * 100_000_000n;
  let remaining = BigInt(height) + 1n; // blocks 0..height
  while (remaining > 0n && subsidy > 0n) {
    const era = remaining < 210_000n ? remaining : 210_000n;
    total += era * subsidy;
    remaining -= era;
    subsidy /= 2n;
  }
  return total;
}

async function bitcoinRead(chain: BitcoinChain): Promise<Read> {
  const results = await Promise.allSettled(
    chain.apis.map(async (api) => {
      const height = Number(await getText(`${api}/blocks/tip/height`));
      if (!Number.isInteger(height) || height < 800_000) throw new Error(`${new URL(api).host}: implausible height ${height}`);
      return { api, height };
    }),
  );
  const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const errors = results.flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message)] : []));
  if (!ok.length) throw new SupplyError(502, "rpc_unavailable", `No Bitcoin indexer answered: ${errors.join("; ")}`);
  // The lower tip both indexers have reached.
  const height = Math.min(...ok.map((o) => o.height));
  const hash = await getText(`${ok[0].api}/block-height/${height}`);
  const block = JSON.parse(await getText(`${ok[0].api}/block/${hash.trim()}`)) as { timestamp: number };
  return {
    chain,
    contract: null,
    symbol: "BTC",
    decimals: 8,
    raw: bitcoinIssued(height),
    block: height,
    as_of: new Date(block.timestamp * 1000).toISOString(),
    readings: ok.map((o) => ({ provider: new URL(o.api).host, raw: bitcoinIssued(height) })),
    errors,
    note: `BTC issued by the subsidy schedule up to block ${height}, as both indexers report the tip at or past it. It counts coins that can never move (the genesis block's 50 BTC, lost keys)`,
  };
}

// --- answer -------------------------------------------------------------------------------------------------------

export interface ChainPart {
  chain: string;
  contract: string;
  total_supply: number;
  total_supply_exact: string;
  block: number;
}

export interface Answer {
  token: string;
  token_symbol: string;
  chain: string;
  chain_name: string;
  token_contract: string | null;
  total_supply: number;
  total_supply_exact: string;
  decimals: number;
  block: number | null;
  as_of: string | null;
  providers_agree: boolean | null;
  readings: { provider: string; total_supply: string }[];
  provider_errors: string[];
  per_chain?: ChainPart[];
  answer: string;
  source: string;
  read_at: string;
}

const n = (s: string) => Number(s);
const pretty = (s: string) => {
  const [whole, frac = ""] = s.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${frac ? `.${frac}` : ""}`;
};

async function allUsdc(): Promise<Answer> {
  const deployments = CHAINS.flatMap((c) =>
    c.family === "evm" && c.key !== "bsc" && c.key !== "sepolia"
      ? c.tokens.filter((t) => t.symbol === "USDC").map((t) => ({ chain: c, address: t.address }))
      : [],
  );
  const solana = findChain("solana") as SolanaChain;
  const settled = await Promise.allSettled([
    ...deployments.map((d) => evmRead(d.chain as EvmChain, d.address)),
    solanaRead(solana, solana.tokens.find((t) => t.symbol === "USDC")!.address),
  ]);
  const parts = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  const errors = settled.flatMap((s) => (s.status === "rejected" ? [String((s.reason as Error).message)] : []));
  if (errors.length) throw new SupplyError(502, "rpc_unavailable", `Not every chain answered, so no total is given: ${errors.join("; ")}`);
  const raw = parts.reduce((sum, p) => sum + p.raw, 0n); // every native USDC has 6 decimals
  const exact = formatUnits(raw, 6);
  const names = parts.map((p) => p.chain.name);
  return {
    token: "USDC",
    token_symbol: "USDC",
    chain: "all",
    chain_name: `${parts.length} chains`,
    token_contract: null,
    total_supply: n(exact),
    total_supply_exact: exact,
    decimals: 6,
    block: null,
    as_of: parts.map((p) => p.as_of ?? "").sort()[0] || null,
    providers_agree: parts.every((p) => p.readings.every((r) => r.raw === p.readings[0].raw)),
    readings: [],
    provider_errors: [],
    per_chain: parts.map((p) => ({ chain: p.chain.key, contract: p.contract!, total_supply: n(formatUnits(p.raw, 6)), total_supply_exact: formatUnits(p.raw, 6), block: p.block })),
    answer:
      `${pretty(exact)} USDC issued by Circle across ${names.join(", ")}, each read from its own contract. ` +
      "Circle's native USDC on other chains (Stellar, Sui, Aptos, Noble and more) is not included, and bridged USDC is left out so nothing is counted twice.",
    source: "Each chain's USDC contract via PublicNode and dRPC; Solana via Solana Labs and Tatum",
    read_at: new Date().toISOString(),
  };
}

export async function tokenSupply(request: Request): Promise<Answer> {
  let target: Target;
  try {
    target = resolveTarget(request);
  } catch (error) {
    if (!(error instanceof SupplyError) || error.code !== "token_not_listed") throw error;
    target = await fromTokenList(request, error);
  }
  if (target.kind === "all-usdc") return allUsdc();
  const read =
    target.kind === "evm" ? await evmRead(target.chain, target.contract) : target.kind === "spl" ? await solanaRead(target.chain, target.mint) : target.kind === "sol" ? await solanaRead(target.chain, null) : await bitcoinRead(target.chain);

  const listed = target.kind === "evm" || target.kind === "spl" ? target.listed : null;
  const expect = target.kind === "evm" || target.kind === "spl" ? target.expectSymbol : undefined;
  // A contract that does not carry the symbol asked for gets no figure: it may be a look-alike.
  const names = [read.symbol, listed?.symbol].filter((x): x is string => Boolean(x)).map((x) => x.toUpperCase());
  const checkable = read.chain.family === "evm" || listed;
  if (expect && checkable && !names.includes(expect.toUpperCase())) {
    throw new SupplyError(422, "symbol_mismatch", `${read.contract} on ${read.chain.name} is ${listed?.symbol ?? read.symbol}, not ${expect}, so its supply is not given as ${expect}'s`);
  }
  const fromList = (target.kind === "evm" || target.kind === "spl") && target.fromList;
  const listNote = fromList
    ? read.chain.family === "evm"
      ? " The contract comes from the Uniswap Labs default token list, and its symbol() was checked on-chain."
      : " The mint comes from the Uniswap Labs default token list."
    : "";
  const symbol = listed?.symbol ?? (expect && !EVM_ADDRESS.test(expect) ? (read.chain.family === "evm" ? read.symbol : expect.toUpperCase()) : read.symbol);
  const exact = formatUnits(read.raw, read.decimals);
  const agree = read.readings.length > 1 ? read.readings.every((r) => r.raw === read.readings[0].raw) : null;
  const providers = read.readings.map((r) => r.provider);
  const unit = read.chain.family === "solana" ? "slot" : "block";
  const agreement =
    agree === true
      ? "both agree"
      : agree === false
        ? read.chain.family === "solana"
          ? "they read at different finalized slots and differ; the first is reported"
          : "they differ; the first is reported"
        : target.kind === "sol"
          ? "one node: no other keyless Solana RPC serves getSupply"
          : "the second provider did not answer";
  const contractNote = listed?.note ? ` (${listed.note})` : read.chain.family === "evm" && read.symbol !== symbol ? ` (contract symbol ${read.symbol})` : "";
  const defaulted = (target.kind === "evm" || target.kind === "spl") && !target.chainGiven ? ` No chain was given, so ${read.chain.name} was read; pass a chain for another.` : "";
  const where = read.contract ? `${symbol}${contractNote} on ${read.chain.name}, contract ${read.contract}` : `${symbol}`;

  return {
    token: request.token.trim(),
    token_symbol: symbol,
    chain: read.chain.key,
    chain_name: read.chain.name,
    token_contract: read.contract,
    total_supply: n(exact),
    total_supply_exact: exact,
    decimals: read.decimals,
    block: read.block,
    as_of: read.as_of,
    providers_agree: agree,
    readings: read.readings.map((r) => ({ provider: r.provider, total_supply: formatUnits(r.raw, read.decimals) })),
    provider_errors: read.errors,
    answer:
      `Total supply of ${where}: ${pretty(exact)} at ${unit} ${read.block}${read.as_of ? ` (${read.as_of})` : ""}. ` +
      `Read from ${providers.join(" and ")}; ${agreement}.${read.note ? ` ${read.note}.` : ""}${listNote}${defaulted}`,
    source: `${read.chain.name} (${providers.join(", ")})`,
    read_at: new Date().toISOString(),
  };
}
