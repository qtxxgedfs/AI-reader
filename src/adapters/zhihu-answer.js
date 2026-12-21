const { chromium } = require("playwright-core");

function answerTarget(source) {
  const u = new URL(source);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !["zhihu.com", "www.zhihu.com"].includes(u.hostname)
  )
    return;
  const m = /^\/(?:question\/(\d+)\/)?answer\/(\d+)\/?$/.exec(u.pathname);
  if (!m) return;
  return {
    id: m[2],
    question: m[1],
    url: "https://www.zhihu.com" + u.pathname,
  };
}

// Zhihu's IDs often exceed Number.MAX_SAFE_INTEGER. Preserve the JSON digits.
function pageData(value) {
  if (!value) return;
  try {
    return JSON.parse(value, (_, v, context) =>
      typeof v === "number" && !Number.isSafeInteger(v) ? context.source : v,
    );
  } catch {
    return undefined;
  }
}

function itemId(item) {
  const link =
    item.find('meta[itemprop="url"]').attr("content") ||
    item.find('.ContentItem-time a[href*="/answer/"]').attr("href");
  return (
    item.attr("data-answer-id") ||
    item.attr("data-id") ||
    pageData(item.attr("data-zop"))?.itemId ||
    link?.match(/\/answer\/(\d+)(?:[/?#]|$)/)?.[1]
  );
}

function visibleComments($, item, reported) {
  const rows = [];
  item.find(".CommentItem,.CommentItemV2").each((_, e) => {
    const node = $(e);
    const content = node
      .find(".CommentItem-content,.CommentItemV2-content,.RichText")
      .first()
      .text()
      .trim();
    if (content)
      rows.push({
        author: node
          .find(".UserLink-link,.CommentItem-author")
          .first()
          .text()
          .trim(),
        content,
      });
  });
  return {
    reported,
    status: rows.length ? "sample" : reported === 0 ? "empty" : "unavailable",
    rows,
  };
}

function parseAnswer($, target, publicPage = false) {
  const { id, question } = target;
  const state = pageData($("#js-initialData").text())?.initialState?.entities;
  const a = state?.answers?.[id];
  const questionId = a?.question?.id;
  if (
    (a?.id != null && String(a.id) !== id) ||
    (question && questionId != null && String(questionId) !== question)
  )
    throw Error("zhihu_answer_mismatch");

  // Some saved public pages identify their single answer only in the share link.
  const props = $("script:not([src])")
    .toArray()
    .map((el) => $(el).text())
    .find((text) => text.includes("window.g_initialProps"))
    ?.replaceAll("\\u002F", "/");
  const token = props?.match(/"question_token"\s*:\s*"(\d+)"/)?.[1];
  const sharedId = props?.match(
    /"deeplink_url"\s*:\s*"https:\/\/oia\.zhihu\.com\/question\/(\d+)\?/,
  )?.[1];
  if (question && token && token !== question)
    throw Error("zhihu_answer_mismatch");
  const items = $(".AnswerItem");
  let item = items.filter((_, el) => String(itemId($(el))) === id).first();
  // The public reading page serves a single card without a data-id.
  if (!item.length && items.length === 1 && !itemId(items)) {
    const canonical =
      $('link[rel="canonical"]').attr("href") ||
      $('meta[property="og:url"]').attr("content");
    const canonicalId = canonical?.match(/\/answer\/(\d+)(?:[/?#]|$)/)?.[1];
    const pageId = canonicalId || sharedId;
    if (pageId === id || (publicPage && !pageId)) item = items;
  }

  const displayedDate = item
    .find(".ContentItem-time")
    .first()
    .text()
    .split("·")[0]
    .trim();
  const root =
    typeof a?.content === "string" && a.content.trim()
      ? $("<div>").html(a.content)
      : item.find(".RichContent-inner,.CopyrightRichText-richText").first();
  if (!root.length) {
    const text = $("body").clone().find("script,style").remove().end().text();
    if (/40362/.test(text)) throw Error("zhihu_access_restricted (40362)");
    if (
      /暂时限制本次访问|请求存在异常|登录后查看|安全验证|完成验证|验证码/.test(
        text,
      )
    )
      throw Error("zhihu_access_restricted");
    throw Error(
      items.length ? "zhihu_answer_mismatch" : "zhihu_answer_missing",
    );
  }
  root
    .find(
      ".ContentItem-time,.RichContent-actions,.RichContent-cover,.Comments-container",
    )
    .remove();
  if (
    /^(请)?登录后(查看|阅读)|登录(后)?(查看|阅读)(完整回答|全文)$/.test(
      root.text().trim(),
    )
  )
    throw Error("zhihu_access_restricted");
  root.find("img[data-original]").each((_, e) => {
    $(e).attr("data-src", $(e).attr("data-original"));
  });
  return {
    root,
    title:
      a?.question?.title ||
      state?.questions?.[questionId || question]?.title ||
      $(".QuestionHeader-title").first().text().trim() ||
      $("title").text().trim() ||
      id,
    author:
      a?.author?.name || item.find(".AuthorInfo-name").first().text().trim(),
    date:
      Number.isInteger(a?.createdTime) &&
      a.createdTime > 0 &&
      a.createdTime < 1e11
        ? new Date(a.createdTime * 1000).toISOString()
        : displayedDate,
    comments: visibleComments($, item, a?.commentCount),
  };
}

async function renderAnswer(target) {
  const browser = await chromium.launch({
    channel: "msedge",
    executablePath: process.env.AI_READER_EDGE || undefined,
    chromiumSandbox: true,
  });
  try {
    const page = await browser.newPage();
    await page.goto(target.url, {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    // A temporary document can be replaced before the answer is rendered.
    await page
      .waitForFunction(
        () =>
          document.querySelector(
            "#js-initialData,.AnswerItem .RichContent-inner",
          ) ||
          /40362|暂时限制本次访问|登录后查看|安全验证/.test(
            document.body?.innerText || "",
          ),
        undefined,
        { timeout: 8000 },
      )
      .catch((e) => {
        if (e.name !== "TimeoutError") throw e;
      });
    if (answerTarget(page.url())?.id !== target.id)
      throw Error("zhihu_answer_redirect");
    return Buffer.from(await page.content());
  } finally {
    await browser.close();
  }
}

async function readAnswer(
  target,
  get,
  parse,
  directOnly,
  render = renderAnswer,
  extension = require("../edge-native").installedAnswer,
) {
  // No share parameters, cookies or external mirror. Reject redirects to error pages.
  const publicUrl = "https://www.zhihu.com/tardis/bd/ans/" + target.id;
  try {
    const { data, url } = await get(publicUrl);
    if (url === publicUrl)
      return {
        data,
        article: parse(data.toString(), target.url, true),
        engine: "zhihu-public",
        fetchedUrl: url,
      };
  } catch (e) {
    if (e.message === "zhihu_answer_mismatch" || e instanceof TypeError)
      throw e;
  }
  let extensionError;
  if (!directOnly) {
    try {
      const data = await extension(target.url);
      if (data)
        return {
          data,
          article: parse(data.toString(), target.url),
          engine: "edge-extension",
        };
    } catch (e) {
      extensionError = e.message;
    }
  }
  try {
    let data;
    if (directOnly) {
      const result = await get(target.url);
      if (answerTarget(result.url)?.id !== target.id)
        throw Error("zhihu_answer_redirect");
      data = result.data;
    } else data = await render(target);
    return {
      data,
      article: parse(data.toString(), target.url),
      engine: directOnly ? "direct" : "zhihu-browser",
    };
  } catch (e) {
    if (extensionError)
      e.message += " (Edge extension: " + extensionError + ")";
    if (
      /zhihu_access_restricted|HTTP 40[13]|zhihu_answer_redirect/.test(
        e.message,
      )
    )
      throw Error(
        e.message + ": 知乎未向访客提供该回答，请提供已保存的回答网页 HTML。",
      );
    throw e;
  }
}
module.exports = { answerTarget, parseAnswer, readAnswer };
