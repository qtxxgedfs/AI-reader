const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const home = path.join(process.env.LOCALAPPDATA || "", "AI-Reader", "edge");
const config = path.join(home, "pipe.txt");
const origin = "chrome-extension://meniciabenpbdmglggojbpbaabhekeok/";
const name = "com.aireader.zhihu";
const key = "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\" + name;
const allowed =
  /^https:\/\/www\.zhihu\.com\/(?:question\/\d+\/)?answer\/\d+\/?$/;
const limit = 16 * 1024 * 1024;

function install(remove) {
  if (process.platform !== "win32") throw Error("Windows only");
  if (remove) {
    execFileSync("reg.exe", ["delete", key, "/f"]);
    fs.rmSync(config, { force: true });
    return;
  }
  const ext = path.join(home, "extension");
  fs.mkdirSync(ext, { recursive: true });
  for (const file of ["manifest.json", "worker.js"])
    fs.copyFileSync(
      path.join(__dirname, "../edge", file),
      path.join(ext, file),
    );
  fs.copyFileSync(__filename, path.join(home, "host.js"));
  if (!fs.existsSync(config)) fs.writeFileSync(config, crypto.randomUUID());
  const cmd = path.join(home, "host.cmd");
  fs.writeFileSync(
    cmd,
    '@echo off\r\n"' + process.execPath + '" "%~dp0host.js" %*\r\n',
  );
  const manifest = path.join(home, "host.json");
  fs.writeFileSync(
    manifest,
    JSON.stringify({
      name,
      description: "AI Reader Zhihu",
      type: "stdio",
      path: cmd,
      allowed_origins: [origin],
    }),
  );
  execFileSync("reg.exe", [
    "add",
    key,
    "/ve",
    "/t",
    "REG_SZ",
    "/d",
    manifest,
    "/f",
  ]);
  console.log(
    "Edge > edge://extensions > Developer mode > Load unpacked:\n" + ext,
  );
}
function pipe() {
  const token = fs.readFileSync(config, "utf8");
  if (!/^[a-f0-9-]{36}$/.test(token)) throw Error("invalid_pipe");
  return "\\\\.\\pipe\\ai-reader-" + token;
}

function host(address, input, output) {
  const jobs = new Map();
  const server = net.createServer((socket) => {
    socket.setTimeout(35000, () => socket.destroy());
    socket.on("error", () => {});
    const id = crypto.randomUUID();
    socket.once("close", () => jobs.delete(id));
    let url = "";
    socket.on("data", (chunk) => {
      url += chunk;
      if (url.length > 256 || jobs.has(id)) return socket.destroy();
      if (!url.endsWith("\n")) return;
      url = url.slice(0, -1);
      if (!allowed.test(url) || jobs.size >= 4) return socket.destroy();
      jobs.set(id, socket);
      const data = Buffer.from(
        JSON.stringify({ id, url, until: Date.now() + 30000 }),
      );
      const len = Buffer.alloc(4);
      len.writeUInt32LE(data.length);
      output.write(Buffer.concat([len, data]));
    });
  });
  let buf = Buffer.alloc(0);
  input.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4) {
      const size = buf.readUInt32LE(0);
      if (size > limit) return input.destroy();
      if (buf.length < size + 4) return;
      const data = buf.subarray(4, 4 + size);
      buf = buf.subarray(4 + size);
      const { id } = JSON.parse(data);
      jobs.get(id)?.end(data);
      jobs.delete(id);
    }
  });
  input.once("close", () => {
    for (const socket of jobs.values()) socket.destroy();
    server.close();
  });
  return server.listen(address);
}

function request(address, url) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(address, () =>
      socket.write(url + "\n"),
    );
    const chunks = [];
    let bytes = 0;
    socket.setTimeout(34000, () => socket.destroy(Error("edge_timeout")));
    socket.on("error", reject);
    socket.on("data", (part) => {
      bytes += part.length;
      if (bytes > limit) socket.destroy(Error("edge_size_limit"));
      else chunks.push(part);
    });
    socket.on("end", () => {
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString());
        if (!result.html) throw Error(result.error || "edge_empty");
        resolve(Buffer.from(result.html));
      } catch (e) {
        reject(e);
      }
    });
  });
}

async function installedAnswer(url) {
  if (
    process.platform !== "win32" ||
    !fs.existsSync(config) ||
    process.env.AI_READER_EDGE_EXTENSION === "0"
  )
    return;
  const address = pipe();
  for (let i = 0; i < 21; i++) {
    try {
      return await request(address, url);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      if (!i) {
        const exe = [
          process.env["ProgramFiles(x86)"],
          process.env.ProgramFiles,
          process.env.LOCALAPPDATA,
        ]
          .filter(Boolean)
          .map((p) => path.join(p, "Microsoft/Edge/Application/msedge.exe"))
          .find((p) => fs.existsSync(p));
        if (!exe) throw Error("edge_missing");
        const child = spawn(exe, ["--no-startup-window"], {
          stdio: "ignore",
          detached: true,
          windowsHide: true,
        });
        child.on("error", () => {});
        child.unref();
      }
      await delay(400);
    }
  }
  throw Error("edge_extension_offline");
}

async function status() {
  if (process.platform !== "win32" || !fs.existsSync(config))
    throw Error("Run npm run edge:install first");
  await new Promise((resolve, reject) => {
    const socket = net.createConnection(pipe(), () => {
      socket.end();
      resolve();
    });
    socket.on("error", () =>
      reject(
        Error(
          "Offline. Enable or reload AI Reader - Zhihu at edge://extensions. Expected ID: " +
            origin.split("/")[2],
        ),
      ),
    );
  });
  console.log("AI Reader Edge native host connected");
}

if (require.main === module) {
  const arg = process.argv[2];
  if (arg === origin) host(pipe(), process.stdin, process.stdout);
  else if (arg === "status")
    status().catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
  else if (["install", "remove"].includes(arg)) install(arg === "remove");
  else throw Error("unknown_origin");
}
module.exports = { host, request, installedAnswer };
