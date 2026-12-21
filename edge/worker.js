const target =
  /^https:\/\/www\.zhihu\.com\/(?:question\/\d+\/)?answer\/(\d+)\/?$/;
let port;
function connect() {
  if (port) return;
  port = chrome.runtime.connectNative("com.aireader.zhihu");
  port.onDisconnect.addListener(() => {
    console.warn(chrome.runtime.lastError?.message || "Disconnected");
    port = null;
    chrome.alarms.create("retry", { delayInMinutes: 1 });
  });
  const current = port;
  let queue = Promise.resolve();
  current.onMessage.addListener((job) => {
    queue = queue
      .then(async () => {
        if (current !== port || Date.now() > job.until) return;
        let reply;
        try {
          reply = await read(job.url);
        } catch {
          reply = { error: "edge_page_unavailable" };
        }
        if (current === port) current.postMessage({ id: job.id, ...reply });
      })
      .catch(console.warn);
  });
}
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.onAlarm.addListener(connect);
connect();

async function read(url) {
  const id = target.exec(url)?.[1];
  if (!id) throw Error();
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const page = await chrome.tabs.get(tab.id);
      if (page.status !== "complete") continue;
      if (target.exec(page.url)?.[1] !== id) return { error: "edge_redirect" };
      const result = await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          func: extract,
          args: [id],
        })
        .catch(() => []);
      if (result[0]?.result) return result[0].result;
    }
    return { error: "edge_answer_timeout" };
  } finally {
    const page = await chrome.tabs.get(tab.id).catch(() => null);
    if (
      page &&
      !page.active &&
      target.exec(page.pendingUrl || page.url)?.[1] === id
    )
      await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// Runs in an isolated world. Return only the matched answer, never the whole page.
function extract(id) {
  if (
    location.origin !== "https://www.zhihu.com" ||
    !location.pathname.match(/\/answer\/(\d+)\/?$/) ||
    location.pathname.match(/\/answer\/(\d+)\/?$/)[1] !== id
  )
    return;
  const cards = [...document.querySelectorAll(".AnswerItem")];
  const item = cards.find((card) => {
    const link =
      card.querySelector('meta[itemprop="url"]')?.content ||
      card.querySelector(".ContentItem-time a")?.href;
    const itemId =
      link?.match(/\/answer\/(\d+)(?:[/?#]|$)/)?.[1] ||
      card.dataset.zop?.match(/"itemId"\s*:\s*"?(\d+)/)?.[1] ||
      card.dataset.answerId ||
      card.dataset.id;
    return itemId === id;
  });
  if (!item) {
    if (
      !cards.length &&
      /40362|暂时限制本次访问|安全验证/.test(document.body.innerText)
    )
      return { error: "zhihu_access_restricted" };
    return;
  }
  const expand = [...item.querySelectorAll("button")].find((b) =>
    b.textContent.trim().startsWith("阅读全文"),
  );
  if (expand) {
    if (!expand.dataset.aiReaderClicked) {
      expand.dataset.aiReaderClicked = "1";
      expand.click();
    }
    return;
  }
  const body = item.querySelector(".RichContent-inner")?.cloneNode(true);
  if (!body || (!body.textContent.trim() && !body.querySelector("img"))) return;
  body
    .querySelectorAll("script,style,iframe,form,button,noscript")
    .forEach((e) => e.remove());
  for (const el of body.querySelectorAll("*")) {
    for (const attr of [...el.attributes])
      if (
        !["href", "src", "alt", "data-src", "data-original"].includes(attr.name)
      )
        el.removeAttribute(attr.name);
  }
  const root = document.createElement("div");
  root.className = "AnswerItem";
  root.dataset.id = id;
  function add(parent, cls, text) {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = text || "";
    parent.append(el);
    return el;
  }
  add(
    root,
    "QuestionHeader-title",
    document.querySelector(".QuestionHeader-title")?.textContent ||
      document.title,
  );
  for (const cls of ["AuthorInfo-name", "ContentItem-time"])
    add(root, cls, item.querySelector("." + cls)?.textContent);
  root.append(body);
  for (const c of item.querySelectorAll(".CommentItem,.CommentItemV2")) {
    const row = add(root, "CommentItem");
    add(row, "UserLink-link", c.querySelector(".UserLink-link")?.textContent);
    add(
      row,
      "CommentItem-content",
      c.querySelector(".CommentItem-content,.CommentItemV2-content,.RichText")
        ?.textContent,
    );
  }
  return { html: root.outerHTML };
}
