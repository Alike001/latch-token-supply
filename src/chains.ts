// The chains this Miner reads, each from two independent providers, and the token contracts it accepts by symbol.

export class SupplyError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface Token {
  symbol: string;
  /** EVM contract address, or Solana mint. */
  address: string;
  /** What the issuer calls it, for the answer. */
  note?: string;
}

interface ChainBase {
  key: string;
  name: string;
  native: string;
  nativeDecimals: number;
  aliases: string[];
  /** Tokens accepted by symbol. Any other token must be given by contract address (EVM) or mint (Solana). */
  tokens: Token[];
}

export interface EvmChain extends ChainBase {
  family: "evm";
  chainId: number;
  rpcs: [string, string];
}

export interface BitcoinChain extends ChainBase {
  family: "bitcoin";
  /** Esplora REST APIs. */
  apis: [string, string];
}

export interface SolanaChain extends ChainBase {
  family: "solana";
  rpcs: [string, string];
  /** RPCs that serve SPL token-account lookups (getTokenAccountsByOwner); PublicNode's free tier refuses them. */
  tokenRpcs: string[];
}

export type Chain = EvmChain | BitcoinChain | SolanaChain;

// Token contracts are the issuers' own deployments (Circle USDC, Tether USDT, canonical WETH and bridges).
// Each one was checked on-chain for its symbol and decimals (scripts/check-tokens.mts), and every answer
// reads symbol() and decimals() from the contract itself, so a wrong entry fails loudly instead of misreporting.
const evm = (c: Omit<EvmChain, "family" | "nativeDecimals">): EvmChain => ({ family: "evm", nativeDecimals: 18, ...c });

export const CHAINS: Chain[] = [
  evm({
    key: "ethereum", name: "Ethereum mainnet", chainId: 1, native: "ETH",
    rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
    aliases: ["eth", "ethereum mainnet", "mainnet", "ether", "l1", "erc20"],
    tokens: [
      { symbol: "USDC", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
      { symbol: "USDT", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7" },
      { symbol: "DAI", address: "0x6B175474E89094C44Da98b954EedeAC495271d0F" },
      { symbol: "WETH", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" },
      { symbol: "WBTC", address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599" },
      { symbol: "LINK", address: "0x514910771AF9Ca656af840dff83E8264EcF986CA" },
      { symbol: "UNI", address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984" },
    ],
  }),
  evm({
    key: "base", name: "Base", chainId: 8453, native: "ETH",
    rpcs: ["https://base-rpc.publicnode.com", "https://base.drpc.org"],
    aliases: ["base mainnet"],
    tokens: [
      { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
      { symbol: "WETH", address: "0x4200000000000000000000000000000000000006" },
    ],
  }),
  evm({
    key: "arbitrum", name: "Arbitrum One", chainId: 42161, native: "ETH",
    rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
    aliases: ["arbitrum one", "arb", "arbitrum mainnet"],
    tokens: [
      { symbol: "USDC", address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831" },
      { symbol: "USDT", address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", note: "Tether's USDT0, contract symbol USD₮0" },
      { symbol: "WETH", address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1" },
      { symbol: "ARB", address: "0x912CE59144191C1204E64559FE8253a0e49E6548" },
    ],
  }),
  evm({
    key: "optimism", name: "OP Mainnet", chainId: 10, native: "ETH",
    rpcs: ["https://optimism-rpc.publicnode.com", "https://optimism.drpc.org"],
    aliases: ["op mainnet", "op", "optimism mainnet"],
    tokens: [
      { symbol: "USDC", address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85" },
      { symbol: "USDT", address: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58" },
      { symbol: "WETH", address: "0x4200000000000000000000000000000000000006" },
      { symbol: "OP", address: "0x4200000000000000000000000000000000000042" },
    ],
  }),
  evm({
    key: "polygon", name: "Polygon PoS", chainId: 137, native: "POL",
    rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
    aliases: ["polygon pos", "matic", "polygon mainnet"],
    tokens: [
      { symbol: "USDC", address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", note: "Circle's native USDC" },
      { symbol: "USDT", address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", note: "Tether's USDT0" },
      { symbol: "WETH", address: "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619" },
    ],
  }),
  evm({
    key: "bsc", name: "BNB Smart Chain", chainId: 56, native: "BNB",
    rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org"],
    aliases: ["bnb chain", "bnb smart chain", "binance smart chain", "binance", "bep20"],
    tokens: [
      { symbol: "USDT", address: "0x55d398326f99059fF775485246999027B3197955", note: "Binance-Peg USDT, 18 decimals" },
      { symbol: "USDC", address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", note: "Binance-Peg USDC, 18 decimals" },
    ],
  }),
  evm({
    key: "avalanche", name: "Avalanche C-Chain", chainId: 43114, native: "AVAX",
    rpcs: ["https://avalanche-c-chain-rpc.publicnode.com/ext/bc/C/rpc", "https://avalanche.drpc.org"],
    aliases: ["avax", "avalanche c-chain", "avalanche c chain", "c-chain"],
    tokens: [
      { symbol: "USDC", address: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E" },
      { symbol: "USDT", address: "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7" },
    ],
  }),
  evm({ key: "gnosis", name: "Gnosis Chain", chainId: 100, native: "xDAI", rpcs: ["https://gnosis-rpc.publicnode.com", "https://gnosis.drpc.org"], aliases: ["gnosis chain", "xdai"], tokens: [] }),
  evm({ key: "linea", name: "Linea", chainId: 59144, native: "ETH", rpcs: ["https://linea-rpc.publicnode.com", "https://linea.drpc.org"], aliases: ["linea mainnet"], tokens: [] }),
  evm({ key: "scroll", name: "Scroll", chainId: 534352, native: "ETH", rpcs: ["https://scroll-rpc.publicnode.com", "https://scroll.drpc.org"], aliases: ["scroll mainnet"], tokens: [] }),
  evm({ key: "mantle", name: "Mantle", chainId: 5000, native: "MNT", rpcs: ["https://mantle-rpc.publicnode.com", "https://mantle.drpc.org"], aliases: ["mantle mainnet"], tokens: [] }),
  evm({ key: "celo", name: "Celo", chainId: 42220, native: "CELO", rpcs: ["https://celo-rpc.publicnode.com", "https://celo.drpc.org"], aliases: ["celo mainnet"], tokens: [] }),
  evm({ key: "sonic", name: "Sonic", chainId: 146, native: "S", rpcs: ["https://sonic-rpc.publicnode.com", "https://sonic.drpc.org"], aliases: ["sonic mainnet"], tokens: [] }),
  evm({
    key: "sepolia", name: "Ethereum Sepolia (testnet)", chainId: 11155111, native: "ETH",
    rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"],
    aliases: ["ethereum sepolia", "sepolia testnet", "eth sepolia"],
    tokens: [
      { symbol: "USDC", address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", note: "Circle's Sepolia test USDC" },
    ],
  }),
  evm({ key: "unichain", name: "Unichain", chainId: 130, native: "ETH", rpcs: ["https://unichain-rpc.publicnode.com", "https://unichain.drpc.org"], aliases: ["unichain mainnet"], tokens: [] }),
  {
    family: "bitcoin", key: "bitcoin", name: "Bitcoin", native: "BTC", nativeDecimals: 8,
    apis: ["https://mempool.space/api", "https://blockstream.info/api"],
    aliases: ["btc", "bitcoin mainnet"], tokens: [],
  },
  {
    family: "solana", key: "solana", name: "Solana", native: "SOL", nativeDecimals: 9,
    rpcs: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"],
    tokenRpcs: ["https://api.mainnet-beta.solana.com"],
    aliases: ["sol", "solana mainnet", "spl"],
    tokens: [
      { symbol: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
      { symbol: "USDT", address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
    ],
  },
];

const ELSEWHERE = /\b(ton|tron|trx|cardano|ada|xrp|ripple|cosmos|atom|near|aptos|sui|polkadot|dot|stellar|xlm|litecoin|ltc|dogecoin|doge|hyperliquid|starknet|zksync)\b/;

export function findChain(input: string): Chain {
  const text = input.trim().toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ");
  const id = /^(?:chain ?id ?)?(\d{1,7})$/.exec(text);
  if (id) {
    const byId = CHAINS.find((c) => c.family === "evm" && c.chainId === Number(id[1]));
    if (byId) return byId;
  }
  const stripped = text.replace(/\b(network|chain|mainnet|l2)\b/g, "").trim();
  const hit = CHAINS.find(
    (c) => c.key === text || c.key === stripped || c.aliases.includes(text) || c.aliases.includes(stripped) || c.name.toLowerCase() === text,
  );
  if (hit) return hit;
  const names = CHAINS.map((c) => c.name).join(", ");
  if (ELSEWHERE.test(text)) throw new SupplyError(422, "chain_not_supported", `${input} is not covered. Supported: ${names}`);
  throw new SupplyError(404, "unknown_chain", `Unknown chain "${input}". Supported: ${names}`);
}

/** Guess the chain from the address when the caller gives none. */
export function chainFromAddress(address: string): Chain | null {
  if (/^0x[0-9a-fA-F]{40}$/.test(address) || /\.eth$/i.test(address)) return CHAINS[0];
  if (/^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(address)) return findChain("bitcoin");
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return findChain("solana");
  return null;
}
