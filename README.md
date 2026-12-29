# VollyAI

排球比賽的即時標註、錄影回看、AI 分析、教練平板與大螢幕導播。

AI 模型不在這裡：分析由 [volleyball-analysis-engine](https://github.com/henry753951/volleyball-analysis-engine)
負責，兩邊用 `packages/contracts` 和 `sdk/` 定義的格式溝通。

- 要改東西：先看 [AGENTS.md](AGENTS.md)，一頁講完東西放哪、怎麼做完整
- 為什麼這樣設計：[docs/adr](docs/adr)
- 在自己電腦跑起來：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- 發新版：[docs/RELEASE.md](docs/RELEASE.md)
- 主機維運：[docs/K3S_SINGLE_NODE_DEPLOYMENT_RUNBOOK.md](docs/K3S_SINGLE_NODE_DEPLOYMENT_RUNBOOK.md)

```bash
bun install
cp .env.example .env
bun run dev:infra   # PostgreSQL, Redis, MinIO, OvenMediaEngine
bun run dev         # 伺服器、網頁、兩個背景程式
```
