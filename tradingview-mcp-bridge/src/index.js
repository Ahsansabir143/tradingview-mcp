/**
 * Entry point — initialises the store, starts the HTTP webhook server,
 * then starts the MCP server over stdio.
 *
 * MCP uses stdio for communication with Claude Desktop, so all diagnostic
 * output MUST go to stderr (console.error), never stdout.
 */

import { initStore } from './store.js';
import { startHttpServer } from './http.js';
import { startMcpServer } from './server.mcp.js';

initStore();
startHttpServer();
await startMcpServer(); // blocks on stdio transport
