const { load } = require("cheerio");
const norm = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, "");
function queryFor({ title = "", author = "" }) {
  const clean = (s) =>
    s.replace(/https?:\/\/\S+|\S+@\S+|\b[\w-]{32,}\b/gi, "").trim();
  const name = clean(title).slice(0, 100);
  if (norm(name).length < 8) return;
  return [clean(author).slice(0, 40), name].filter(Boolean).join(" ");
}
function candidates(xml, info) {
  const $ = load(xml, { xml: true });
  if (!$("rss channel").length) throw Error("invalid_search_response");
  const hits = new Map();
  $("item").each((_, item) => {
    const title = $(item).find("title").text().trim();
    const description = $(item).find("description").text();
    let u;
    try {
      u = new URL($(item).find("link").text());
    } catch {
      return;
    }
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      u.href === info.source ||
      /^(weixin\.qq\.com|channels\.weixin\.qq\.com)$/.test(u.hostname)
    )
      return;
    const key = norm(info.title);
    const author = norm(info.author || "");
    const authorSeen =
      !!author && norm(title + " " + description).includes(author);
    const exact = norm(title).includes(key);
    if (
      !exact &&
      !(
        authorSeen && norm(title + " " + description).includes(key.slice(0, 12))
      )
    )
      return;
    hits.set(u.href, { title, url: u.href, authorSeen, exact });
  });
  return [...hits.values()]
    .sort(
      (a, b) =>
        Number(b.authorSeen) - Number(a.authorSeen) ||
        Number(b.exact) - Number(a.exact),
    )
    .slice(0, 3);
}
async function webFallback(result, get) {
  if (result.media || result.alternate || result.localImport) return "";
  const query = queryFor(result);
  if (!query) {
    result.searchStatus = "insufficient_metadata";
    return "";
  }
  result.searchQuery = query;
  try {
    const { data } = await get(
      "https://www.bing.com/search?format=rss&q=" + encodeURIComponent(query),
      2,
    );
    result.candidates = candidates(data.toString(), result);
    result.searchStatus = result.candidates.length ? "candidates" : "no_match";
  } catch {
    result.searchStatus = "search_failed";
    result.errors.push(["web", "search_failed"]);
  }
  return result.candidates?.length
    ? "全网搜索候选（尚未核实）\n\n" +
        result.candidates.map((x) => "- " + x.url).join("\n")
    : (result.searchStatus === "search_failed"
        ? "网页搜索失败"
        : "未找到可靠匹配") +
        "，可继续检索：" +
        query;
}
module.exports = { webFallback, queryFor, candidates };
