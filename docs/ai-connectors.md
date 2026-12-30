# AI connectors

The CRM speaks remote MCP at `https://<crm>/api/mcp`. The owner turns it on in **Настройки → AI-ассистент**. It stays off until then.

The connector can search and change CRM records through the same checks as the screens. It cannot send SMS or email to a client, move money, change payment settings, or delete records.

## ChatGPT

1. Turn on AI-ассистент.
2. In ChatGPT, add a custom connector with the MCP URL `https://<crm>/api/mcp`.
3. ChatGPT registers itself and opens the CRM approval page.
4. Sign in with the owner account and approve. Leave write unchecked for read-only.
5. Connected clients, last use, scopes, and Revoke are on the same settings panel.

## Claude.ai

1. Turn on AI-ассистент.
2. Add a custom connector with `https://<crm>/api/mcp`.
3. Approve the CRM owner login the same way as ChatGPT.

## Claude Code

Claude Code can use the same OAuth connector, or a static bearer token:

```bash
claude mcp add --transport http rolanpro https://<crm>/api/mcp --header "Authorization: Bearer <token>"
```

Create the token in Settings → AI-ассистент → «Создать ключ для бота». The token is shown once.

## Grok Bot and other bearer clients

Send MCP JSON-RPC with `Authorization: Bearer <token>` to `https://<crm>/api/mcp`. Create and revoke that token in the same settings panel.

## Tools

Read: `find_crm_projects`, `get_crm_project`, `find_crm_clients`, `find_lead_or_deal`, `list_proposals`, `list_services`, `list_crm_team`, `list_crm_tasks`, `list_calls`.

Write, only when the owner allowed write for that client: `create_crm_client`, `create_crm_project`, `update_crm_project`, `add_crm_measurements`, `add_measurements_from_text`, `replace_crm_project_windows`, `edit_crm_project_window`, `set_crm_project_film`, `create_crm_proposal`, `update_crm_proposal`, `publish_crm_proposal`, `add_crm_project_expense`, `add_crm_task`, `add_stock_receipt`.

`add_measurements_from_text` and `add_measurements_from_photo` store draft rows only. A person confirms them in the measurement window. The capture switch ships off.

`create_crm_proposal` and `update_crm_proposal` prepare a draft. `publish_crm_proposal` publishes it with the same checks, total and server function as the CRM's «Собрать КП», and returns the client link; a КП that is already published only gives its link again. None of them sends the proposal to the client. `list_proposals` also shows the link of each published КП.
