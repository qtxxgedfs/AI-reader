const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
const entry = require.resolve("../reader");
const cwd = require("node:os").tmpdir();
test("CLI resolves outside repository", () => {
  const run = (arg) =>
    execFileSync(process.execPath, [entry, arg], {
      cwd,
      encoding: "utf8",
    }).trim();
  assert.equal(run("--version"), require("../package.json").version);
  assert.match(run("--help"), /--mcp/);
});
test("CLI --mcp advertises read_article outside repository", async () => {
  const c = new Client({ name: "external-test", version: "1" });
  try {
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [entry, "--mcp"],
        cwd,
      }),
    );
    assert.equal(c.getServerVersion().version, require("../package.json").version);
    const { tools } = await c.listTools();
    assert(
      tools.some(
        (t) =>
          t.name === "read_article" && t.inputSchema.required.includes("url"),
      ),
    );
  } finally {
    await c.close();
  }
});
