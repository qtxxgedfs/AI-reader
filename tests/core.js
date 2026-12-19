const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { get, parse } = require("../reader");
test("reject verification", () =>
  assert.throws(
    () => parse("<p>环境异常</p>", "https://mp.weixin.qq.com/s/demo"),
    /verify_required/,
  ));
test("local destinations", async () => {
  for (const u of [
    "http://127.0.0.1",
    "file:///windows",
    "http://169.254.169.254",
  ])
    await assert.rejects(get(u));
});
test("zhihu static", () =>
  assert.equal(
    parse('<div class="RichText">想法内容</div>', "https://www.zhihu.com/pin/1")
      .body,
    "想法内容",
  ));
test("web", () =>
  assert.equal(
    parse("<article><h2>步骤</h2></article>", "https://example.org").body,
    "## 步骤",
  ));
test("xhs photos", () => {
  const noteData = {
    title: "图文",
    desc: "测试",
    imageList: [{ url: "https://example.org/a.jpg" }],
  };
  const state = JSON.stringify({ noteData: { data: { noteData } } });
  assert.equal(
    parse(
      "<script>window.__INITIAL_STATE__=" + state + "</script>",
      "https://www.xiaohongshu.com/explore/1",
    ).images.length,
    1,
  );
});
const { route, pin } = require("../opencli");
test("OpenCLI accepts only scoped origins and paths", () => {
  assert.equal(route("https://www.zhihu.com/pin/123?native=1"), "zhihu");
  assert.equal(route("https://www.zhihu.com.bad.example/pin/123"), undefined);
  assert.equal(route("https://mp.weixin.qq.com/s/demo"), "wechat");
  assert.equal(
    route("https://www.xiaohongshu.com/discovery/item/1"),
    undefined,
  );
});
test("pin attribution, boundaries and wrong ID", () => {
  const md =
    "# 测试\n\n登录\n[作者](https://www.zhihu.com/people/demo)\n个人签名\n1 人赞同了该想法\n\n正文\n\n![cover](images/1.jpg)\n[编辑于2026-12-17](https://www.zhihu.com/pin/123)\n评论";
  const result = pin(md, "123");
  assert.equal(result.author, "作者");
  assert.equal(result.body, "正文\n\n![cover](images/1.jpg)");
  assert.throws(() => pin(md, "124"));
  assert.throws(() => pin("请登录", "123"));
});
test("XHS video stays on the direct path even for enabled web hosts", (t) => {
  const old = process.env.AI_READER_WEB_HOSTS;
  t.after(() => {
    if (old === undefined) delete process.env.AI_READER_WEB_HOSTS;
    else process.env.AI_READER_WEB_HOSTS = old;
  });
  process.env.AI_READER_WEB_HOSTS = "www.xiaohongshu.com";
  const url = "https://www.xiaohongshu.com/discovery/item/1";
  assert.equal(route(url), undefined);
  const video = {
    media: {
      stream: { h264: [{ masterUrl: "http://example.org/movie.mp4" }] },
    },
  };
  const state = JSON.stringify({
    note: {
      noteDetailMap: { one: { note: { type: "video", desc: "demo", video } } },
    },
  });
  const article = parse(
    "<script>window.__INITIAL_STATE__=" + state + "</script>",
    url,
  );
  assert.equal(article.video, "https://example.org/movie.mp4");
  assert.equal(article.body, "demo");
});
const { newSession, isolatedEnv } = require("../src/browser-session");
const fs = require("node:fs"),
  path = require("node:path");
function sessionFor(t) {
  const s = newSession();
  t.after(() => fs.rmSync(s.temp, { recursive: true, force: true }));
  fs.mkdirSync(s.profile);
  return s;
}
test("separate requests get separate profiles and no inherited OpenCLI settings", async (t) => {
  const a = sessionFor(t),
    b = sessionFor(t);
  assert.notEqual(a.profile, b.profile);
  assert(a.args.includes("--user-data-dir=" + a.profile));
  assert(a.args.includes("--disable-extensions"));
  const id = "/devtools/browser/abcd-1234";
  fs.writeFileSync(
    path.join(a.profile, "DevToolsActivePort"),
    "12345\r\n" + id,
  );
  const env = await isolatedEnv(
    a,
    async (port) => "ws://127.0.0.1:" + port + id,
    {
      OPENCLI_CDP_ENDPOINT: "http://localhost:9999",
      opencli_profile: "personal",
      OPENCLI_CONFIG_DIR: "personal",
      OPENCLI_CDP_INIT_SCRIPT: "script.js",
      NODE_OPTIONS: "--require=other",
    },
  );
  assert.deepEqual(env, {
    OPENCLI_CDP_ENDPOINT: "http://127.0.0.1:12345",
    OPENCLI_CONFIG_DIR: path.join(a.temp, "opencli"),
  });
});
test("missing, malformed or mismatched temporary browser fails closed", async (t) => {
  const s = sessionFor(t),
    file = path.join(s.profile, "DevToolsActivePort");
  await assert.rejects(isolatedEnv(s), /ENOENT/);
  fs.writeFileSync(file, "99999\n/devtools/browser/abcd");
  await assert.rejects(isolatedEnv(s), /invalid_browser_endpoint/);
  fs.writeFileSync(file, "12345\n/devtools/browser/abcd");
  await assert.rejects(
    isolatedEnv(s, async () => "ws://127.0.0.1:12345/devtools/browser/ffff"),
    /browser_identity_mismatch/,
  );
});
