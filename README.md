# Latch Token Supply

A [Telegraph](https://anjoman.ai) Miner for `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`: the total supply of a token in whole tokens, **read from the chain itself at one stated block from two independent nodes**, with their agreement reported.

An agent that is about to accept a stablecoin, size a position, or check an issuer's claim needs the supply the chain records, not a figure copied from an aggregator. It also needs to know it read the right contract: many contracts call themselves "USDC". This Miner maps a symbol to a contract from a curated list checked on-chain, or from the Uniswap Labs default list with the contract's own symbol checked, and names the contract and block in every answer.

- **Live:** https://latch-token-supply.vercel.app
- **Hosting:** Vercel serverless (Node.js 22).

## What it reads

| Asset | How | Nodes |
|---|---|---|
| ERC-20 on 14 EVM chains and Sepolia | `totalSupply()` and `decimals()` at one block both nodes have | PublicNode and dRPC |
| SPL tokens on Solana | `getTokenSupply`, finalized | Solana Labs and Tatum's public gateway |
| SOL | `getSupply` total (includes staked and non-circulating SOL), finalized | Solana Labs only: no other keyless node serves `getSupply` |
| BTC | Issued by the subsidy schedule up to the tip height both indexers have reached | mempool.space and Blockstream |

The EVM chains are Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, BNB Smart Chain, Avalanche C-Chain, Gnosis, Linea, Scroll, Mantle, Celo, Sonic and Unichain. Each node must report the expected chain id before it is used, and the block read is the lower of the two heads, one block back.

Symbols are accepted for the issuers' own deployments: USDC, USDT, DAI, WETH, WBTC, LINK, UNI, ARB and OP, where each is listed. Checking those contracts on-chain turned up two traps that a symbol lookup would fall into:

- USDT on Arbitrum and Polygon is now Tether's USDT0, whose contract symbol is `USD₮0`. The answer gives both names.
- Sepolia has two "USDC" contracts. Circle's is listed; Telegraph's test USDC is read by its address.

Any other symbol is looked up in the [Uniswap Labs default token list](https://tokens.uniswap.org) for that chain (Ethereum when no chain is given), and the contract's own `symbol()` must match before its supply is given. A contract given by address beside a symbol ("LDO (0x5A98…) on ethereum") is checked the same way, so a look-alike is refused instead of reported. `scripts/check-tokens.mts` checks the curated list again.

## Across chains

`chain=all` sums Circle's native USDC on Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, Avalanche C-Chain and Solana, and lists each chain's figure and block in `per_chain`. It is given for USDC only. Circle mints USDC natively on each chain, but bridged tokens such as USDT0 are backed by tokens locked on their home chain, so adding those up would count the same tokens twice. Binance-Peg USDC is left out for the same reason. If any chain fails to answer, no total is given.

## Try it

```bash
curl -s "https://latch-token-supply.vercel.app/supply?token=USDC%20on%20Base" | jq -r .answer
curl -s "https://latch-token-supply.vercel.app/supply?token=USDT&chain=arbitrum" | jq '{total_supply, token_contract, block}'
curl -s "https://latch-token-supply.vercel.app/supply?token=BTC" | jq -r .answer
curl -s "https://latch-token-supply.vercel.app/supply?token=USDC&chain=all" | jq '{total_supply, per_chain}'
curl -s "https://latch-token-supply.vercel.app/supply?token=WETH&detail=full" | jq '{readings, providers_agree}'
```

`token` takes a symbol or contract address with its chain in one string ("USDC on Base", "USDT (Arbitrum One)", "What is the total supply of WETH on OP Mainnet?"), or the chain in `chain`. A symbol with no chain is read on Ethereum, or on the one chain where it is listed (ARB, OP), and the answer says which chain was read. `&detail=full` adds each node's reading.

## Refusals

| Case | Response |
|---|---|
| No token | `400 token_required` |
| Symbol in neither list for that chain | `404 token_not_listed`: pass the contract address |
| Contract's own symbol is not the one named | `422 symbol_mismatch` |
| Address is not a token contract | `404 not_a_token` |
| ETH, BNB or another chain's own coin | `422 native_coin_no_contract`: no on-chain supply counter to read |
| Chain not covered (Tron, TON, …) | `422 chain_not_supported` |
| `chain=all` for anything but USDC | `422 cross_chain_not_supported` |
| No node answered | `502 rpc_unavailable` |

## Limits

- **Total, not circulating.** `totalSupply()` counts tokens held by the issuer's treasury and in burn addresses.
- **BTC is the issuance schedule.** It counts coins that can never move, such as the genesis block's 50 BTC.
- **Solana's two nodes can read different finalized slots.** The answer then says they differ and reports the first.

## Run it

```bash
npm install
npm test          # parsing, refusals, BTC issuance and two-node EVM reads against a fake node
npm run serve     # http://localhost:3000/supply?token=USDC%20on%20Base
```

`miner.yaml` is the Telegraph registration manifest.

## On Telegraph

- **Miner 7853** on the Telegraph network (Ethereum Sepolia testnet), floor price $0.01 test USDC.
- Live endpoint: [https://latch-token-supply.vercel.app/supply](https://latch-token-supply.vercel.app/supply), hosted on Vercel.
- Validation by Telegraph's own validator:
  - `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`: **Approved**, passed 3 of 4 graded questions; needed 3 (2026-12-30 15:43 UTC).
  Check it yourself: `curl https://devnode.telegraphprotocol.com/api/miners/7853/validation`
- Bought through Telegraph MCP: receipt `0xdf244e84…c3a59b`, recorded in [`evidence/part2-mcp/2026-12-31T05-35-36-818Z-miners-paid.json`](https://github.com/Alike001/latch/blob/main/evidence/part2-mcp/2026-12-31T05-35-36-818Z-miners-paid.json).
- Part of [Latch](https://github.com/Alike001/latch), Telegraph Season II Part 2. The demo video and every Miner's results are in [`docs/PART2_SUBMISSION.md`](https://github.com/Alike001/latch/blob/main/docs/PART2_SUBMISSION.md).

## Licence

MIT
