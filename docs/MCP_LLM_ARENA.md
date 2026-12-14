# 《酒鬼女神的酒诡》 MCP LLM arena

Use Node 24.2+ with native TypeScript support (tested on Node 26). No package installation, API key or network listener is needed by this server. From the repository root, run `node src/mcp/server.ts`. Alternatively run `npm run --silent mcp`. It waits silently for JSON-RPC on stdin. The MCP client normally starts this process for you.

## Connect a client

Replace `C:/games/mamizou-trick` with the absolute checkout path. Use an absolute path to node.exe if your GUI cannot find Node. Merge the entry with your existing servers and reload the client.

```json
{
  "mcpServers": {
    "mamizou": {
      "command": "node",
      "args": ["C:/games/mamizou-trick/src/mcp/server.ts"],
      "env": { "PUKEY_ALLOW_ORACLE": "0" }
    }
  }
}
```

| Client | Where to put the JSON |
| --- | --- |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | Settings → Developer → Edit Config, typically `%APPDATA%/Claude/claude_desktop_config.json` on Windows |
| [Claude Code](https://code.claude.com/docs/en/mcp) | Project root `.mcp.json`, or use the CLI below |
| [Cursor](https://cursor.com/docs/context/mcp) | Project `.cursor/mcp.json` or user `~/.cursor/mcp.json` |
| [Antigravity](https://antigravity.google/docs/mcp) | MCP Servers → Manage MCP Servers → View raw config, then edit `mcp_config.json` |

For Claude Code, the equivalent command is

```sh
claude mcp add --transport stdio mamizou -- node "C:/games/mamizou-trick/src/mcp/server.ts"
```

For [Codex CLI](https://developers.openai.com/codex/mcp/), use

```sh
codex mcp add mamizou -- node "C:/games/mamizou-trick/src/mcp/server.ts"
codex mcp list
```

Alternatively, in `~/.codex/config.toml` use

```toml
[mcp_servers.mamizou]
command = "node"
args = ["C:/games/mamizou-trick/src/mcp/server.ts"]

[mcp_servers.mamizou.env]
PUKEY_ALLOW_ORACLE = "0"
```

Gemini, GPT, Claude, DeepSeek and local Ollama models can participate through a host that supports MCP stdio and model tool calls. Check that six tools appear. Read `pukey://rules/cards` even before launching the game. It lists all 13 engine entries with bilingual names, thresholds and effects. As explained in [the catalog](CARD_CATALOG.md), ICE_PICK is a legacy compatibility entry.

## Live play

Run the UE4SS bridge and enter a game. By default the server reads `%LOCALAPPDATA%\PUKEY_GODDESS_SHOT_TRICK\Saved\PukeyBridge\state.json`. If the host filters environment variables, set `PUKEY_STATE_PATH` to the absolute snapshot filename in the server environment. Commands go to `command.json` beside that file. Use a separate directory for replays and one writer per game.

1. Read `pukey://live/state` or call `pukey_get_state` with `{}`. Use the latest `legalActions` verbatim. Cup and hand indices start at zero and include consumed slots. A menu can have only partial state. If the list is empty, wait for a change.
2. Call `pukey_preview_action` for a single move. Pass an optional `state` from get_state or a bridge snapshot to freeze the observation. Branches give one-step effects and probabilities. For large trees, repeat with the same state and `offset` set to `nextOffset` until null. Probabilities refer to the whole tree. Rerolls report the cost and leave new options unknown.
3. Optionally call `pukey_consult_solver` with the same state and a mode. PUSH_WIN prioritizes winning, SHOWTIME favors spectacle and FARM_COINS includes banking via QUIT_TO_TITLE. The seeded search returns `bestAction` and `rankedActions` with winProb, overDrunkProb, expectedCoins and sampled. These are model estimates. Search is for table decisions only.
4. For live control, call `pukey_act` once with a current legal action. It rereads the file and rejects simulated state. It publishes an enabled command by file replacement. The numeric `commandId` confirms submission. The returned `lastExec` comes from the snapshot before submission. Use the wait loop below and check the execution message before sending another command.

Example tool arguments for preview or act, one per line, subject to the current legal list

```jsonl
{"action":{"type":"DRINK","cupIndex":0}}
{"action":{"type":"PLAY_CARD","cardId":"INSPECT","handIndex":0,"targets":[1]}}
{"action":{"type":"REROLL_DRINKS"}}
{"action":{"type":"REROLL_FAM_RULE"}}
{"action":{"type":"QUIT_TO_TITLE"}}
```

Only act accepts extra command fields, for example

```json
{"action":{"type":"DRINK","cupIndex":0},"coinFace":"RANDOM","fallbackCupIndex":0,"llmReasoning":"Lowest public risk"}
```

Coin timing accepts RANDOM, HEAVEN or HELL. Timing is a request with no guarantee of success. Use a short public note. **Enabling bridge automation can also trigger follow-up menu choices, discards and rerolls.** Closing the MCP process leaves the command file in place. To stop automation, disable other command writers and replace the bridge command file contents with `{"enabled":false}`.

## Live loop without client polling

1. Call `pukey_wait_for_turn({})`. When `ready` is true, use `currentState` directly. The server waits through goddess turns and COIN_RESULT. It accepts nonterminal PLAYER showdowns and the DRINK_DECK, FAM_RULE, DISCARD and COIN_FLIP screens. Set `allowExploration: true` to include EXPLORATION_OR_MENU.
2. Copy one entry from `legalActions`. For example, if the first cup is legal, call `pukey_act({"action":{"type":"DRINK","cupIndex":0},"waitNext":true})`. The server commits the command once, then waits. The response includes the command receipt, `ready`, `timedOut` and `nextState`. With the default `waitNext: false`, submission returns immediately.
3. When ready, use `nextState` for the next decision and repeat step 2. A choice screen can have no supported command. In that case let the bridge or player handle it and call `pukey_wait_for_turn` with `sinceSignature` set to that state's `signature`.

Both waits default to 25,000 ms and clamp `timeoutMs` to 0 to 60,000. Zero checks once. The bridge checks locally every 250 ms. Standalone waits accept `pollIntervalMs` clamped to 50 to 2,000. The signature covers public gameplay fields and excludes timestamp and lastExec. Pass `sinceTimestamp`, `sinceSignature` or both to require a change in at least one supplied value. A timestamp change alone can wake the wait, so check execution before acting again.

On timeout, `ready` is false and `timedOut` is true. The latest observation is in `currentState` (or `nextState` for act), possibly null if unreadable. **Do not resubmit the command.** Retry the standalone wait with the original markers. After an act timeout, copy `sinceTimestamp` and `sinceSignature` from the receipt.

## Between rounds

Call `pukey_advise_upgrade` with the available offers and your own context. No live bridge is required.

```json
{
  "context": {"coins":10,"candles":2,"maxDrunkenness":100,"hand":[{"id":"INSPECT","level":1}],"mode":"PUSH_WIN"},
  "options": [
    {"kind":"UPGRADE_CARD","cardId":"INSPECT","fromLevel":1,"toLevel":2,"cost":5},
    {"kind":"STAT_UPGRADE","stat":"MAX_DRUNKENNESS","amount":10,"cost":8}
  ]
}
```

Compare the affordable entries in `rankedOptions` by score and effect. The tool makes no purchase.

## Fair matches and replay

The default normalization ignores the bridge oracle, including its cup positions and RNG seed. Public clues, pending multipliers and the remaining multiset stay visible. Only a server environment value of exactly `PUKEY_ALLOW_ORACLE=1` enables use of an enabled bridge oracle. This affects resources, previews and search too. Label those runs separately. Tool arguments cannot switch modes.

For competition, give agents MCP-only access. Shell access, raw snapshots or control over the server environment could bypass the information boundary. For a pure LLM round, disable solver calls in the host. For offline evaluation, disable act too.

* Set `PUKEY_STATE_PATH` to a saved snapshot in an isolated folder. Give each model the same public observation and preview budget. Record its move before revealing the solver ranking.
* Run the same state through each solver mode. Compare legal move rate, agreement with the top move and the gap in predicted win probability for moves ranked in that mode. Mark unranked moves separately.
* For outcome comparisons, run repeated games with matched starting conditions. Report win rate, overdrunk rate, coin change and decision latency separately for unaided models, assisted models and solver play. A single snapshot measures agreement only.

## Protocol and tests

The server negotiates 2024-11-05 or 2025-03-26, defaults to the latter, and returns JSON text in MCP content plus structuredContent. Standard stdio uses one JSON message per line. A Content-Length header followed by a blank line selects byte-counted framing for that message. Notifications receive no reply.

Run `node --test tests/mcp.test.ts`. For in-memory tests, `handleMcpRequest(request, { snapshot, commandId })` produces a response without I/O. For act it includes the proposed command. The stdio adapter uses `handleBridgeRequest(request, env)` to read the snapshot, assign an ID and commit the command before returning success.

## Command ownership

Use one controller at a time. Astra and MCP each serialize atomic replacements of the same single-slot `command.json`. If both publish, the last completed replacement wins and an unread command can be lost. Stop Astra auto-play before calling `pukey_act`. On cold start the bridge ignores the old mailbox until a fresh command arrives.

The stdio transport accepts JSON lines or Content-Length frames up to 1 MiB with headers up to 8 KiB. A framing violation ends the input stream. Match replies by JSON-RPC ID because waits can finish after subsequent requests.
