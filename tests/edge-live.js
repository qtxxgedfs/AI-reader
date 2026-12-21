// Windows only, after npm run edge:install. Close any other AI Reader extension instance first.
const { chromium } = require("playwright-core");
const path = require("node:path");
const assert = require("node:assert/strict");
const { installedAnswer } = require("../src/edge-native");
const { parse } = require("../reader");
const { setTimeout: delay } = require("node:timers/promises");
(async () => {
  const dir = path.join(process.env.LOCALAPPDATA, "AI-Reader/edge/extension");
  const b = await chromium.launchPersistentContext("", {
    channel: "msedge",
    chromiumSandbox: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  try {
    const worker =
      b.serviceWorkers()[0] ||
      (await b.waitForEvent("serviceworker", { timeout: 6000 }));
    console.log(worker.url());
    worker.on("console", (msg) => console.log(msg.text()));
    await delay(1500);
    const url = "https://www.zhihu.com/question/123/answer/456";
    let loaded = false;
    await b.route(url, (r) => {
      loaded = true;
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<title>测试</title><div class="AnswerItem" data-id="789"><div class="RichContent-inner">其他</div></div><div class="AnswerItem" data-id="456"><span class="AuthorInfo-name">作者</span><div class="RichContent-inner">预览</div><button onclick="this.previousElementSibling.textContent=12345;this.remove()">阅读全文</button></div>',
      });
    });
    const count = b.pages().length;
    const data = await installedAnswer(url);
    assert(loaded && data);
    assert.equal(parse(data.toString(), url).body, "12345");
    assert.equal(b.pages().length, count);
    console.log(
      "Native Messaging + background tab + expanded answer + cleanup OK",
    );
    if (process.env.AI_READER_TEST_URL) {
      const result = await require("../reader").read(
        process.env.AI_READER_TEST_URL,
      );
      console.log(
        result.engine,
        result.author,
        result.body.length,
        result.errors,
      );
    }
  } finally {
    await b.close();
  }
})();
