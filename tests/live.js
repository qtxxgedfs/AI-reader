const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
const assert = require("node:assert/strict");
const url = process.env.AI_READER_TEST_URL;
assert(url, "Set AI_READER_TEST_URL to a public article with images");
function verify(r) {
  assert(r.body.trim().length > 0);
  assert(r.downloaded > 0);
  assert(!r.errors.length);
}
async function run() {
  const client = new Client({ name: "test", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["server.js"],
      }),
    );
    const result = await client.callTool({
      name: "read_article",
      arguments: { url },
    });
    verify(JSON.parse(result.content[0].text));
    console.log("MCP OK");
  } finally {
    await client.close();
  }
  const p = require("child_process").spawn(process.execPath, [
    "server.js",
    "http",
  ]);
  try {
    await require("events").once(p.stdout, "data");
    const result = await fetch("http://127.0.0.1:8791/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
    verify(await result.json());
    console.log("HTTP OK");
  } finally {
    p.kill();
  }
}
run();
