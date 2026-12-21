const { prepare, save } = require("../archive");
const { parseNote } = require("./xiaohongshu");
const { answerTarget, parseAnswer, readAnswer } = require("./zhihu-answer");
const fs = require("fs"),
  path = require("path"),
  dns = require("dns").promises,
  ip = require("ipaddr.js");
const cheerio = require("cheerio"),
  Turndown = require("turndown");
const ua =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
async function get(url, limit = 16, hops = 5) {
  const u = new URL(url);
  if (
    !/^https?:$/.test(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !hops
  )
    throw Error("URL rejected");
  const { address, family } = await dns.lookup(u.hostname, { family: 4 });
  if (ip.process(address).range() !== "unicast")
    throw Error("private address rejected");
  const r = await new Promise((resolve, reject) =>
    require(u.protocol.slice(0, -1))
      .get(
        u,
        {
          agent: false,
          lookup: (h, o, cb) => cb(null, address, family),
          family: 4,
          signal: AbortSignal.timeout(limit > 50 ? 150000 : 25000),
          headers: { "user-agent": ua, "accept-encoding": "identity" },
        },
        resolve,
      )
      .on("error", reject),
  );
  if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
    r.destroy();
    return get(new URL(r.headers.location, u), limit, hops - 1);
  }
  if (r.statusCode !== 200) {
    r.destroy();
    throw Error("HTTP " + r.statusCode);
  }
  let n = 0,
    parts = [];
  for await (const chunk of r) {
    if ((n += chunk.length) > limit * 1048576) throw Error("size limit");
    parts.push(chunk);
  }
  return { data: Buffer.concat(parts), url: u.href };
}
function parse(html, url, publicPage = false) {
  const $ = cheerio.load(html),
    u = new URL(url),
    meta = (k) => $('meta[property="' + k + '"]').attr("content") || "";
  let title = meta("og:title") || $("title").first().text().trim(),
    author = "",
    account = "",
    date = "",
    platform = "web",
    comments,
    root,
    video = "";
  if (u.hostname === "mp.weixin.qq.com") {
    platform = "wechat";
    root = $("#js_content");
    account = $("#js_name").text().trim();
    author =
      $("#js_author_name").text().trim() ||
      $("meta[name=author]").attr("content") ||
      "";
    date = html.match(/create_time:\s*'([^']+)'/)?.[1] || "";
  } else {
    if (/(^|\.)xiaohongshu\.com$/.test(u.hostname)) {
      platform = "xiaohongshu";
      ({ title, author, date, root, video } = parseNote(html, $));
    } else if (/(^|\.)zhihu\.com$/.test(u.hostname)) {
      platform = "zhihu";
      const target = answerTarget(url);
      if (target) {
        ({ title, author, date, root, comments } = parseAnswer(
          $,
          target,
          publicPage,
        ));
      } else {
        root = $(".Post-RichText,.RichContent-inner,.RichText").first();
        author = meta("article:author");
      }
    } else root = $("article,main,[role=main]").first();
  }
  if (platform === "web" && !root.length && $("body p").text().length > 400)
    root = $("body");
  if (!root.length || (!root.text().trim() && !root.find("img").length))
    throw Error(
      /环境异常|完成验证|验证码|captcha/i.test(html)
        ? "verify_required"
        : "no_article",
    );
  root.find("script,style,noscript,iframe,nav,button,footer,form").remove();
  root.find("section").each((i, e) => {
    e.name = "div";
  });
  const images = [];
  root.find("img").each((i, e) => {
    let src = $(e).attr("data-src") || $(e).attr("src");
    if (!src || src.startsWith("data:")) return $(e).remove();
    try {
      src = new URL(src, u).href;
    } catch {
      return $(e).remove();
    }
    images.push(src);
    $(e).attr("src", "asset-" + images.length + "-pending");
  });
  return {
    platform,
    title,
    author,
    account,
    date,
    images,
    ...(comments && { comments }),
    video,
    body: new Turndown({ headingStyle: "atx" }).turndown(root.html()),
  };
}
async function direct(source, local, findVideo = true) {
  const target = answerTarget(source);
  if (target) source = target.url;
  let page;
  if (local) page = { data: fs.readFileSync(local), url: source };
  else if (target)
    page = await readAnswer(
      target,
      get,
      parse,
      process.env.AI_READER_DIRECT === "1",
    );
  else page = await get(source);
  const { data, url, article, engine = "direct", fetchedUrl } = page;
  const html = article ? "" : data.toString();
  let a;
  try {
    a = article || parse(html, url);
    if (!target && !local && !a.video && /<meta\b[^>]+og:type/i.test(html)) {
      const $ = cheerio.load(html);
      if (
        /^video(\.|$)/i.test(
          $('meta[property="og:type"]').attr("content") || "",
        )
      ) {
        a.previewOnly = true;
        a.author ||= $('meta[name="author"]').attr("content") || "";
      }
    }
  } catch (e) {
    if (local || !findVideo || e.message !== "no_article") throw e;
    const $ = cheerio.load(html);
    const meta = (k) =>
      $('meta[property="' + k + '"]')
        .attr("content")
        ?.trim();
    const title = meta("og:title");
    if (!title || !/^video(\.|$)/i.test(meta("og:type") || "")) throw e;
    a = {
      platform: "web",
      title,
      author:
        meta("article:author") || $("meta[name=author]").attr("content") || "",
      images: [],
      body: meta("og:description") || title,
      previewOnly: true,
    };
  }
  const { body, images, video, ...info } = a;
  if (!body.trim() && !video) throw Error("empty article");
  const dir = prepare(
    a.platform,
    (a.title || "article").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 60) +
      "-" +
      require("crypto")
        .createHash("sha256")
        .update(source)
        .digest("hex")
        .slice(0, 10),
  );
  fs.writeFileSync(path.join(dir, "original.html"), data);
  let md = body,
    next = 0;
  const errors = [],
    files = [];
  async function worker() {
    while (next < images.length) {
      const i = next++,
        src = images[i];
      let dest = src;
      try {
        const { data: b } = await get(src, 24);
        const ext =
          { ffd8: "jpg", 8950: "png", 4749: "gif", 5249: "webp" }[
            b.toString("hex", 0, 2)
          ] || (b.toString("ascii", 4, 8) === "ftyp" ? "avif" : "");
        if (!ext) throw Error("invalid image");
        dest = "images/" + (i + 1) + "." + ext;
        fs.writeFileSync(path.join(dir, dest), b);
        files.push(dest);
      } catch (e) {
        errors.push([i + 1, e.message]);
      }
      md = md.replace("asset-" + (i + 1) + "-pending", () => dest);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (a.comments) {
    fs.writeFileSync(
      path.join(dir, "comments.json"),
      JSON.stringify(a.comments, null, 2),
    );
    const { rows, ...summary } = a.comments;
    info.comments = { ...summary, captured: rows.length };
    if (rows.length)
      md +=
        "\n\n## 页面可见评论\n\n" +
        rows
          .map(
            (row) =>
              "- " +
              (row.author || "匿名") +
              "：" +
              row.content.replace(/\s*\n/g, " "),
          )
          .join("\n");
  }
  let media = "";
  if (video) {
    try {
      const { data: b } = await get(video, 256);
      if (b.toString("ascii", 4, 8) !== "ftyp") throw Error("invalid mp4");
      media = "video.mp4";
      fs.writeFileSync(path.join(dir, media), b);
      md += "\n\n[本地视频](video.mp4)";
    } catch (e) {
      errors.push(["video", e.message]);
    }
  }
  if (media) {
    const cp = require("child_process");
    const duration = Number(
      cp
        .spawnSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            path.join(dir, media),
          ],
          { timeout: 8000 },
        )
        .stdout?.toString(),
    );
    if (duration > 0 && duration < 7200) {
      const frames = cp.spawnSync(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-y",
          "-i",
          path.join(dir, media),
          "-vf",
          "fps=" + 9 / duration + ",scale=320:-2,tile=3x3",
          "-frames:v",
          "1",
          path.join(dir, "frames.jpg"),
        ],
        { timeout: 40000 },
      );
      if (frames.status === 0) md += "\n\n![九帧预览](frames.jpg)";
      else errors.push(["frames", "preview failed"]);
    }
  }
  const result = {
    engine,
    ...(fetchedUrl && { fetchedUrl }),
    localImport: !!local,
    media,
    ...info,
    source,
    dir,
    downloaded: files.length,
    total: images.length,
    errors,
  };
  if (findVideo && !local && !media && (video || a.previewOnly)) {
    result.previewOnly = true;
    md +=
      "\n\n仅获取预览，未取得视频。\n\n" +
      (await require("../web-fallback").webFallback(result, get));
  }
  return save(
    result,
    md,
    "# " +
      a.title +
      "\n\n" +
      [a.account, a.author, a.date].filter(Boolean).join(" · ") +
      "\n\n[原文](" +
      source +
      ")\n\n" +
      md +
      "\n",
  );
}
module.exports = { get, parse, direct };
