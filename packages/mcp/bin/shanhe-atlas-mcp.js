#!/usr/bin/env node
/**
 * npm bin entry for `jiangshan-atlas-mcp`.
 *
 * The MCP server is assembled into `dist/scripts/mcp_server.js` by
 * `scripts/sync_payload.js`. We require it and call its exported `serveStdio()`
 * so the published package runs the identical implementation as the repo.
 */
'use strict';

const path = require('path');

const server = require(path.join(__dirname, '..', 'dist', 'scripts', 'mcp_server.js'));
server.serveStdio();
