const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { host, request } = require("../src/edge-native");
const { answerTarget, readAnswer } = require("../src/adapters/zhihu-answer");
const { parse } = require("../reader");
const url = "https://www.zhihu.com/question/123/answer/456";
test("native host rejects other URLs and correlates fragmented, out-of-order replies", async (t) => {
  const address =
    process.platform === "win32"
      ? "\\\\.\\pipe\\" + randomUUID()
      : require("path").join(require("os").tmpdir(), randomUUID());
  const input = new PassThrough(),
    output = new PassThrough();
  const server = host(address, input, output);
  t.after(() => {
    input.destroy();
    server.close();
  });
  await once(server, "listening");
  const jobs = [];
  output.on("data", (frame) => {
    assert.equal(frame.readUInt32LE(0), frame.length - 4);
    jobs.push(JSON.parse(frame.subarray(4)));
    if (jobs.length === 2) {
      for (const job of jobs.reverse()) {
        const data = Buffer.from(
          JSON.stringify({ id: job.id, html: job.url + "正文" }),
        );
        const header = Buffer.alloc(4);
        header.writeUInt32LE(data.length);
        input.write(header.subarray(0, 2));
        input.write(header.subarray(2));
        input.write(data);
      }
    }
  });
  for (const bad of [
    url + "?token=x",
    url.replace("zhihu.com", "zhihu.com.example"),
    "file:///test",
    url + "\n" + url,
  ])
    await assert.rejects(request(address, bad));
  assert.equal(jobs.length, 0);
  const results = await Promise.all([
    request(address, url),
    request(address, url + "7"),
  ]);
  assert.deepEqual(
    results.map((r) => r.toString()),
    [url + "正文", url + "7正文"],
  );
});
test("extension validates answer, strips share data and falls back on mismatch", async () => {
  const target = answerTarget(url + "?share_code=secret");
  const miss = async () => ({ url: "https://www.zhihu.com/tardis/error" });
  const card = (id) =>
    Buffer.from(
      '<div class="AnswerItem" data-id="' +
        id +
        '"><div class="RichContent-inner">正文</div></div>',
    );
  const r = await readAnswer(
    target,
    miss,
    parse,
    false,
    assert.fail,
    async (u) => {
      assert.equal(u, url);
      return card(456);
    },
  );
  assert.equal(r.engine, "edge-extension");
  assert.equal(r.article.body, "正文");
  const fallback = await readAnswer(
    target,
    miss,
    parse,
    false,
    async () => card(456),
    async () => card(123),
  );
  assert.equal(fallback.engine, "zhihu-browser");
});
