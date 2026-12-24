# Q-JTX Architecture Diagrams

> **Research diagrams; not shipped.** These images are exploratory roadmap
> and positioning material. They describe third-party projects and possible
> future integrations, not features of the programs in this repository. The
> poa programs today use SHA-256 hashes and standard Solana Ed25519 signers
> only; nothing here is post-quantum, and no integration shown is live. See
> `docs/THREAT-MODEL-PQ.md` for what the programs actually enforce.

Research diagrams exploring how OPTX attestations might relate to Helius
Privacy Rings (Light Protocol), Blueshift post-quantum primitives, Quantus
settlement, and Solana's published post-quantum roadmap. They are not a
description of a shipped or quantum-resistant stack.

## Diagrams

- `quantus-vs-qrl.jpg` — Side-by-side comparison of Quantus (live pure-money PQ) vs QRL 2.0 (future programmable).
- `jtx-positioned.jpg` — JTX sitting between Quantus and QRL, riding Solana today.
- `jtx-quantum-l1-stack.jpg` — Exploratory stack sketch with OPTX alongside Rings, Blueshift, Quantus, and Solana (concept, not shipped).
- `helius-rings-view-tags.jpg` — Helius Rings + Light Protocol view tag mechanics (confidential vs anonymous).
- `optx-fits-together.jpg` — Concept for how an OPTX attestation could serve as a view tag (research, not shipped).
- `where-jtx-lives.jpg` — Positioning diagram.

All diagrams are drawn from public research notes on Helius Rings (built on Light Protocol ZK), Blueshift Winterwallet/Falcon, Quantus NEAR Intents, and Solana post-quantum timelines. Third-party names refer to those projects' own work; no partnership or integration is implied.

This folder is the public reference for the integrations. Private components (Knots 22 detection graph, full tokenomics, seedless recovery) stay outside this lighthouse repo.

JTX circulating supply (Jupiter VRFD): [circulating-supply.md](circulating-supply.md).
