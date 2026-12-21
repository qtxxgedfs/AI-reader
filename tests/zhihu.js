const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../reader");
const { route } = require("../src/router");
const { answerTarget, readAnswer } = require("../src/adapters/zhihu-answer");

const id = "2118104563672671595";
const question = "2115879674416981763";
const url = "https://www.zhihu.com/question/" + question + "/answer/" + id;
const target = answerTarget(url);
const card =
  '<div class="AnswerItem"><span class="AuthorInfo-name">甲</span><div class="RichContent-inner"><p>首段</p><p>末段</p><div class="ContentItem-time">编辑于昨天 · 版权</div></div></div>';
const dom = card.replace(
  'class="AnswerItem"',
  'class="AnswerItem" data-id="' + id + '"',
);

test("Zhihu answer routes keep exact IDs and drop sharing parameters", () => {
  assert.deepEqual(answerTarget(url + "?share_code=private&x=1#comment"), {
    id,
    question,
    url,
  });
  for (const u of [url, "https://zhihu.com/answer/" + id + "/"]) {
    assert.equal(route(u), "zhihu-answer");
    assert.equal(answerTarget(u).id, id);
  }
  for (const u of [
    url + "/x",
    url.replace("https:", "http:"),
    url.replace("www.", "a@www."),
    url.replace(".com", ".com:444"),
    url.replace(".com", ".com.example"),
  ])
    assert.equal(answerTarget(u), undefined);
});

test("embedded Zhihu JSON preserves numeric IDs and includes only the requested answer", () => {
  const html =
    '<script id="js-initialData">{"initialState":{"entities":{"answers":{"' +
    id +
    '":{"id":' +
    id +
    ',"author":{"name":"作者"},"question":{"id":' +
    question +
    ',"title":"标题"},"content":"<p>第一段</p><p>第二段</p>","commentCount":0}}}}}</script>' +
    card;
  const a = parse(html, url);
  assert.equal(a.author, "作者");
  assert.equal(a.title, "标题");
  assert.equal(a.body, "第一段\n\n第二段");
  assert.equal(a.comments.status, "empty");
  assert.throws(() => parse(html, url.replace(question, "456")), /mismatch/);
  assert.throws(
    () => parse(html.replace('"id":' + id, '"id":' + (BigInt(id) + 1n)), url),
    /mismatch/,
  );
});

test("DOM scopes content, media and visible comments to the matched card", () => {
  const html =
    '<div class="RichText">问题描述</div>' +
    dom.replace(id, "88") +
    dom
      .replace(
        'data-id="' + id + '"',
        "data-zop='{&quot;itemId&quot;:" + id + "}'",
      )
      .replace(
        "末段",
        '结尾<img src="data:placeholder" data-original="https://example.org/1.jpg">',
      )
      .replace(
        "</div></div></div>",
        '</div></div><div class="CommentItemV2"><a class="UserLink-link">乙</a><span class="RichText">评论</span></div></div>',
      );
  const a = parse(html, url);
  assert.deepEqual(a.images, ["https://example.org/1.jpg"]);
  assert.match(a.body, /首段[\s\S]*结尾/);
  assert.doesNotMatch(a.body, /问题描述|末段|版权|评论/);
  assert.equal(a.date, "编辑于昨天");
  assert.deepEqual(a.comments.rows, [{ author: "乙", content: "评论" }]);
  assert.equal(parse(dom, url).comments.status, "unavailable");
});

test("do not archive another answer, an unverified card, a login prompt or a 40362 page", () => {
  for (const html of [
    card,
    dom.replace(id, "88"),
    '<div class="RichText">无关内容</div>',
    dom.replace("首段", "请登录后查看"),
    '{"error":{"code":40362}}',
  ])
    assert.throws(() => parse(html, url), /zhihu_/);
});

test("public reading page is verified before using the single unmarked card", async () => {
  const fetch = async (u) => ({ url: u, data: Buffer.from(card) });
  const result = await readAnswer(
    target,
    fetch,
    parse,
    false,
    assert.fail,
    assert.fail,
  );
  assert.equal(result.fetchedUrl, "https://www.zhihu.com/tardis/bd/ans/" + id);
  assert.equal(result.article.body, "首段\n\n末段");
  const saved =
    card +
    '<script>window.g_initialProps = {"renderHtml":{"question_token":"' +
    question +
    '","deeplink_url":"https://oia.zhihu.com/question/' +
    id +
    '?a=b"}}</script>';
  assert.equal(parse(saved, url).author, "甲");
  assert.throws(() => parse(saved.replace(id, "88"), url), /mismatch/);
});

test("public page redirect falls back to the original answer, respecting direct only", async () => {
  const fetch = async (u) =>
    u === url
      ? { data: Buffer.from(dom), url }
      : { data: Buffer.from(card), url: "https://www.zhihu.com/tardis/error" };
  const local = await readAnswer(
    target,
    fetch,
    parse,
    true,
    assert.fail,
    assert.fail,
  );
  assert.equal(local.engine, "direct");
  const browser = await readAnswer(
    target,
    fetch,
    parse,
    false,
    async (t) => {
      assert.deepEqual(t, target);
      return Buffer.from(dom);
    },
    async () => undefined,
  );
  assert.equal(browser.engine, "zhihu-browser");
  await assert.rejects(
    readAnswer(
      target,
      fetch,
      parse,
      false,
      async () => Buffer.from('{"error":{"code":40362}}'),
      async () => undefined,
    ),
    /40362/,
  );
});
