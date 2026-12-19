const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

function newSession() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-reader-"));
  const profile = path.join(temp, "profile");
  return {
    temp,
    profile,
    out: path.join(temp, "out"),
    args: [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-extensions",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
  };
}

function browserIdentity(port) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port,
        path: "/json/version",
        agent: false,
        signal: AbortSignal.timeout(3000),
      },
      (res) => {
        let body = "";
        res.on("error", reject);
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(body).webSocketDebuggerUrl);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
  });
}

// Verify the browser UUID as well as its port before every OpenCLI process.
async function isolatedEnv(
  session,
  identify = browserIdentity,
  parent = process.env,
) {
  const [port, id] = fs
    .readFileSync(path.join(session.profile, "DevToolsActivePort"), "utf8")
    .trim()
    .split(/\r?\n/);
  if (
    !/^[1-9]\d{0,4}$/.test(port) ||
    Number(port) > 65535 ||
    !/^\/devtools\/browser\/[a-f0-9-]+$/i.test(id || "")
  )
    throw Error("invalid_browser_endpoint");
  const host = "127.0.0.1:" + port;
  if ((await identify(Number(port))) !== "ws://" + host + id)
    throw Error("browser_identity_mismatch");
  const env = Object.fromEntries(
    Object.entries(parent).filter(
      ([key]) => !/^OPENCLI_|^NODE_OPTIONS$|^NODE_PATH$/i.test(key),
    ),
  );
  return {
    ...env,
    OPENCLI_CONFIG_DIR: path.join(session.temp, "opencli"),
    OPENCLI_CDP_ENDPOINT: "http://" + host,
  };
}
module.exports = { newSession, isolatedEnv };
