# Tab, agentified

Tab turns a freelancer's invoice into a [Solana Pay](https://docs.solanapay.com/) transfer
link and watches the chain for the payment. This folder is Tab with an agent embedded in
the page, built to the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
with the repo's `agentify-website` skill.

The assistant runs in the visitor's browser, on the visitor's own model key. It reads the
page's invoices, creates a new invoice with its payment link, checks the chain for
payment, and voids an unpaid invoice. Every one of those is the page's own function: the
assistant calls the same code the buttons call, so it cannot do anything the page cannot.

## Run it

```shell
node <path to the agentify-website skill>/scripts/serve_site.mjs . --port 8080
```

Open `http://127.0.0.1:8080/`. Any static server works, but this one sends the CORS header
the spec's discovery files need.

To use the assistant, add an AI provider key in **⚙ AI model settings** inside the chat.
On `localhost`, the runtime also keeps that key in a cookie that any local page can read,
so use a key with a low spending limit, and delete the saved setup when you are done.

## What is in here

| Path | What it is |
| --- | --- |
| `index.html` | The page: payout wallet, new invoice, the invoice list, the payment check, and the assistant section. |
| `script.js` | The page object (`App.page`): every operation, with its own checks. The buttons and the assistant both call it. |
| `site-actions.js` | The four operations as agent tools: `get_invoice_state` (read), `create_invoice` (write), `check_payments` (write), `void_invoice` (irreversible, so the visitor confirms it in a dialog). |
| `site.js` | Mounts the runtime in the page, and gives `void_invoice` its confirmation dialog. |
| `tab_invoices.hocon` | The network: one front agent, `tab_invoice_assistant`, and its grounding rules. |
| `tab_invoices.network.json` | Built from the `.hocon`. Do not edit it by hand. |
| `agent-manifest.json`, `agent-mcp.json`, `links.json`, `.well-known/` | The public bundle and discovery files the spec defines. |
| `bridge/` | Written by the build. This site shares no actions with other sites, so its bridge offers none. |
| `runtime/` | The browser runtime, copied unchanged from the skill. Apache 2.0; see `runtime/LICENSE.txt`. |
| `tests/` | Node tests: the network, the manifest, every action, the dialog, the page's own buttons. |

## Checks

```shell
node <skill>/scripts/build_network.mjs tab_invoices.hocon --manifest agent-manifest.json --check
node --test "tests/*.test.mjs"
```

Both pass. The build validates the network, the manifest and the discovery files; the
tests drive the real runtime and the real page with a scripted model, and never call a
model provider or the network.

## Honest notes

- The three invoices that load with the page are **synthetic sample data**. Their clients
  do not exist, and none of them has been paid. The page says so, and the assistant is
  told to say so.
- The payment check reads public Solana mainnet data through a public RPC endpoint. It
  looks at the payout wallet's last 25 transactions for a transfer whose memo carries the
  invoice reference. It is a real check with a real limit: an older payment can sit
  outside that window.
- Tab holds no keys and moves no funds. The payer signs in their own wallet.
- The `write` actions (`create_invoice`, `check_payments`) run without a confirmation
  dialog, which the spec does not allow for writes in general. `create_invoice` can be
  undone by voiding the invoice, and `check_payments` only copies what the chain shows.
  `void_invoice` is marked `irreversible` and always asks first.
- The code was written by an AI agent (Instinct) working from the site owner's direction
  and the spec's own recipe, and reviewed by the owner. The page's own business rules are
  in `script.js`, not in the agent's instructions.
