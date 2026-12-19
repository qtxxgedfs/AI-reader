const { read } = require("./reader");
const { z } = require("zod");
const schema = {
  url: z.string().url().max(8192),
  findVideo: z
    .boolean()
    .optional()
    .describe(
      "Defaults to true. Search public video metadata on Bilibili or Bing when incomplete. Set false to disable.",
    ),
};
async function main() {
  if (process.argv[2] === "http") {
    const http = require("node:http");
    http
      .createServer(async (req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        function send(status, data) {
          res.writeHead(status);
          res.end(JSON.stringify(data));
        }
        if (
          req.headers.host !== "127.0.0.1:8791" ||
          req.headers.origin ||
          req.method !== "POST" ||
          req.url !== "/read" ||
          req.headers["content-type"]?.split(";")[0] !== "application/json"
        )
          return send(403, { error: "local POST JSON only" });
        try {
          let body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 16384) return send(413, { error: "too large" });
          }
          const { url, findVideo } = z.object(schema).parse(JSON.parse(body));
          send(200, await read(url, undefined, findVideo));
        } catch (e) {
          send(400, { error: e.message });
        }
      })
      .listen(8791, "127.0.0.1", () =>
        console.log("http://127.0.0.1:8791/read"),
      );
  } else {
    const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
    const {
      StdioServerTransport,
    } = require("@modelcontextprotocol/sdk/server/stdio.js");
    const server = new McpServer({
      name: "ai-reader",
      version: require("./package.json").version,
    });
    server.registerTool(
      "read_article",
      {
        description:
          "Read a public WeChat, Xiaohongshu, Zhihu or web article URL and archive locally. Return Markdown, media paths and partial download errors.",
        inputSchema: schema,
      },
      async ({ url, findVideo }) => {
        try {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(await read(url, undefined, findVideo)),
              },
            ],
          };
        } catch (e) {
          return {
            isError: true,
            content: [{ type: "text", text: e.message }],
          };
        }
      },
    );
    await server.connect(new StdioServerTransport());
  }
}
main();
