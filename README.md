# frePPLe MCP (AgenticShop)

This repository runs a frePPLe MCP server (`frepple-mcp.js`) with Node.js.

## Local run

```bash
npm install
npm start
```

Required environment variables:

- `FREPPLE_BASE` (example: `https://demo.frepple.com/api`)
- `FREPPLE_TOKEN` (your frePPLe API key)
- `FREPPLE_AUTH_SCHEME` (optional, default: `Bearer`)

## Render deployment

This repo includes `render.yaml` for a **Worker** service named `frepple-mcp`.

### Why Worker

This MCP server currently uses stdio transport and does not expose an HTTP port.
Render Worker is the best fit for this process type.

### Deploy steps

1. Push this folder to a GitHub/GitLab repo.
2. In Render, create a new Blueprint service from that repo.
3. Set environment variables in Render:
   - `FREPPLE_BASE`
   - `FREPPLE_TOKEN`
4. Deploy.

## Notes

- Do **not** commit API keys or secrets.
- `node_modules` is ignored by `.gitignore`.
