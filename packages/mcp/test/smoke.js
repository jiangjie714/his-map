/**
 * Smoke test for the packaged MCP server.
 *
 * Spawns the bin exactly as an MCP client would (`node bin/...`) and drives the
 * stdio JSON-RPC handshake plus all three tools. Run with `npm test`.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const { spawn } = require('child_process');

const BIN = path.resolve(__dirname, '..', 'bin', 'jiangshan-atlas-mcp.js');

const REQUESTS = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } },
  },
  { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
  {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'inspect_place', arguments: { year: 819, place: '蓝关' } },
  },
  {
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'search_atlas', arguments: { query: '长安', limit: 3 } },
  },
];

function run() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`timeout after 60s\nstderr: ${err}`));
    }, 60000);

    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      const lines = out.split('\n').filter((l) => l.trim());
      const byId = {};
      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          if (msg.id != null) byId[msg.id] = msg;
        } catch (_) {
          /* ignore non-JSON noise */
        }
      }
      resolve({ byId, err, raw: out });
    });

    for (const req of REQUESTS) child.stdin.write(`${JSON.stringify(req)}\n`);
    child.stdin.end();
  });
}

run()
  .then(({ byId, err }) => {
    assert.ok(byId[1] && byId[1].result, `initialize failed: ${err}`);
    assert.strictEqual(byId[1].result.serverInfo.name, 'jiangshan-atlas-mcp');

    assert.ok(byId[2] && Array.isArray(byId[2].result.tools), 'tools/list failed');
    const names = byId[2].result.tools.map((t) => t.name).sort();
    assert.deepStrictEqual(names, ['inspect_person', 'inspect_place', 'search_atlas']);

    assert.ok(byId[3] && byId[3].result && !byId[3].result.isError, 'inspect_place errored');
    const placeText = byId[3].result.content.map((c) => c.text).join('\n');
    assert.ok(/蓝关|蓝田/.test(placeText), 'inspect_place did not resolve 蓝关');
    assert.ok(/https?:\/\//.test(placeText), 'inspect_place returned no deep-link URL');

    assert.ok(byId[4] && byId[4].result && !byId[4].result.isError, 'search_atlas errored');
    const searchText = byId[4].result.content.map((c) => c.text).join('\n');
    assert.ok(searchText.length > 0, 'search_atlas returned empty');

    console.log('smoke: OK (initialize, tools/list, inspect_place, search_atlas)');
  })
  .catch((e) => {
    console.error(`smoke: FAILED — ${e.message}`);
    process.exit(1);
  });
