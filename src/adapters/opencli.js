const { prepare, save } = require("../archive");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawn, execFile } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const cli = path.join(
  __dirname,
  "..",
  "..",
  "node_modules/@jackwener/opencli/package.json",
);
function pin(md, id) {
  const date = md.match(
    new RegExp(
      "\\[(编辑于|发布于)([^\\]]+)\\]\\(https://www\\.zhihu\\.com/pin/" +
        id +
        "(?:\\?[^)]*)?\\)",
    ),
  );
  const user = md.match(
    /^\[([^\[\]\n]+)\]\(https:\/\/www\.zhihu\.com\/people\/[^)]+\)/m,
  );
  if (!user || !date) throw Error("pin_identity_unconfirmed");
  const section = md.slice(user.index + user[0].length, date.index);
  const parts = section.split(/人赞同了该想法|还没有人赞同该想法/);
  let body = parts.at(-1).trim();
  if (parts.length === 1) {
    const first = md.split("\n")[0].replace(/^# /, "").split("|")[0].trim();
    const start = body.indexOf(first);
    if (!first || start < 0) throw Error("pin_boundary_unknown");
    body = body.slice(start);
  }
  if (!body) throw Error("pin_empty");
  return {
    author: user[1],
    date: date[1] + date[2],
    body,
    title: body
      .split("\n")[0]
      .replace(/\s*\|$/, "")
      .slice(0, 60),
  };
}
async function archive(source, platform) {
  const exe = [
    process.env.AI_READER_EDGE,
    ...[
      process.env["ProgramFiles(x86)"],
      process.env.ProgramFiles,
      process.env.LOCALAPPDATA,
    ]
      .filter(Boolean)
      .map((p) => path.join(p, "Microsoft/Edge/Application/msedge.exe")),
  ].find((p) => p && fs.existsSync(p));
  if (!exe) throw Error("edge_missing");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-reader-"));
  const profile = path.join(temp, "profile"),
    out = path.join(temp, "out");
  const edge = spawn(
    exe,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let failed = false;
  edge.on("error", () => (failed = true));
  const stopped = new Promise((r) => edge.once("close", r));
  try {
    const file = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 75 && !failed && !fs.existsSync(file); i++)
      await delay(200);
    if (!fs.existsSync(file)) throw Error("edge_start_failed");
    const port = fs.readFileSync(file, "utf8").split(/\s/)[0];
    const env = {
      ...process.env,
      OPENCLI_CDP_ENDPOINT: "http://127.0.0.1:" + port,
    };
    delete env.OPENCLI_CDP_INIT_SCRIPT;
    const args =
      platform === "wechat" ? ["weixin", "download"] : ["web", "read"];
    for (let i = 0; i < 2; i++) {
      try {
        await require("node:util").promisify(execFile)(
          process.execPath,
          [
            path.join(path.dirname(cli), "dist/src/main.js"),
            ...args,
            "--url",
            source,
            "--output",
            out,
          ],
          { env, windowsHide: true, timeout: 75000 },
        );
        break;
      } catch (e) {
        if (
          !i &&
          /target navigated or closed|execution context was destroyed/i.test(
            e.stdout + e.stderr,
          )
        ) {
          await delay(800);
          continue;
        }
        throw Error(
          "opencli_" +
            (e.killed
              ? "timeout"
              : e.stdout?.match(/"code":"(\w+)"/)?.[1] || "failed"),
        );
      }
    }
    const rel = fs
      .readdirSync(out, { recursive: true })
      .find((n) => n.endsWith(".md"));
    if (!rel) throw Error("no_markdown");
    const filePath = path.join(out, rel),
      raw = fs.readFileSync(filePath, "utf8");
    const id = new URL(source).pathname.split("/")[2];
    const data =
      platform === "zhihu"
        ? pin(raw, id)
        : {
            title: raw.split("\n")[0].replace(/^# /, ""),
            author:
              raw.match(/^> (?:公众号|作者|Author)[:：]\s*(.+)/m)?.[1] || "",
            date:
              raw.match(/^> (?:发布时间|Published)[:：]\s*(.+)/m)?.[1] || "",
            body: raw,
          };
    const { body, ...meta } = data;
    if (platform === "wechat") {
      meta.account = meta.author;
      meta.author = "";
    }
    if (body.length < 10 || /环境异常，完成验证/.test(body))
      throw Error("incomplete");
    const dir = prepare(
      platform,
      "opencli-" +
        (platform === "zhihu"
          ? id
          : require("crypto")
              .createHash("sha256")
              .update(source)
              .digest("hex")
              .slice(0, 12)),
    );
    const errors = [],
      refs = new Set(
        [...body.matchAll(/!\[[^\]]*\]\((images\/[\w.-]+)\)/g)].map(
          (m) => m[1],
        ),
      );
    for (const ref of refs) {
      try {
        fs.copyFileSync(
          path.join(path.dirname(filePath), ref),
          path.join(dir, ref),
        );
      } catch {
        errors.push(ref);
      }
    }
    const info = {
      engine: "opencli",
      platform,
      source,
      dir,
      ...meta,
      media: "",
      errors,
      total: refs.size,
      downloaded: refs.size - errors.length,
    };
    return save(
      info,
      body,
      platform === "zhihu"
        ? meta.author +
            " · " +
            meta.date +
            "\n\n[知乎原文](https://www.zhihu.com/pin/" +
            id +
            ")\n\n" +
            body
        : raw,
    );
  } finally {
    edge.kill();
    await Promise.race([stopped, delay(1500, undefined, { ref: false })]);
    try {
      fs.rmSync(temp, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 150,
      });
    } catch {
      console.error("Temporary profile cleanup failed:", temp);
    }
  }
}
module.exports = { archive, pin };
