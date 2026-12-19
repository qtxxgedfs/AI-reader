#!/usr/bin/env node
const { route } = require("./src/router");
const { archive } = require("./src/adapters/opencli");
const { get, parse, direct } = require("./src/adapters/direct");
async function read(source, local) {
  const platform =
    !local && process.env.AI_READER_DIRECT !== "1" && route(source);
  if (platform) {
    try {
      return await archive(source, platform);
    } catch (e) {
      if (platform === "zhihu") throw Error("Zhihu read failed: " + e.message);
      const result = await direct(source, local);
      return { ...result, engine: "direct", fallback: e.message };
    }
  }
  return direct(source, local);
}
module.exports = { get, read, parse };
if (require.main === module) {
  const arg = process.argv[2];
  if (arg === "--version") {
    console.log(require("./package.json").version);
  } else if (!arg || ["--help", "-h"].includes(arg)) {
    console.log(
      "Usage: ai-reader <public-url> [saved.html] | --mcp | --version",
    );
  } else if (arg === "--mcp") {
    require("./server.js");
  } else
    read(process.argv[2], process.argv[3])
      .then(({ body, ...r }) => console.log(JSON.stringify(r)))
      .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
      });
}
