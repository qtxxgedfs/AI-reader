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
