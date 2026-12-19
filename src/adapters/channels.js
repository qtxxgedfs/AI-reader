const { chromium } = require("playwright-core");
const { prepare, save } = require("../archive");
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const path = require("node:path");
const fs = require("node:fs");
function channelId(source) {
  const u = new URL(source);
  if (u.protocol !== "https:" || u.username || u.password || u.port) return;
  if (u.hostname === "weixin.qq.com")
    return /^\/sph\/([\w-]{1,100})\/?$/.exec(u.pathname)?.[1];
  if (
    u.hostname === "channels.weixin.qq.com" &&
    u.pathname === "/finder-preview/pages/sph" &&
    /^[\w-]{1,100}$/.test(u.searchParams.get("id") || "")
  )
    return u.searchParams.get("id");
}
async function preview(id) {
  const b = await chromium.launch({
    channel: "msedge",
    executablePath: process.env.AI_READER_EDGE || undefined,
    chromiumSandbox: true,
  });
  try {
    const p = await b.newPage();
    await p.goto("https://weixin.qq.com/sph/" + id, {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    const author = (
      await p.locator(".author-name").first().innerText({ timeout: 12000 })
    ).trim();
    const description = (
      await p.locator(".feed-desc-wrap").first().innerText({ timeout: 5000 })
    ).trim();
    if (channelId(p.url()) !== id || !author || !description)
      throw Error("invalid_preview");
    return {
      author,
      description,
      title: description.split("#")[0].trim() || description,
    };
  } finally {
    await b.close();
  }
}
const norm = (s) => s.normalize("NFKC").replace(/[\s\p{P}]/gu, "");
function match({ author, title }, rows) {
  if (!author || norm(title).length < 8) return;
  const hits = rows.filter(
    (x) =>
      /^BV[a-zA-Z0-9]{10}$/.test(x.bvid) &&
      x.author?.trim() === author &&
      typeof x.title === "string" &&
      norm(x.title.replace(/<\/?em\b[^>]*>/gi, "")) === norm(title),
  );
  if (hits.length === 1) return hits[0].bvid;
}
async function search(info) {
  const q = info.title.split(/[，。！？,!?]/)[0];
  if (norm(info.title).length < 8) throw Error("short_title");
  const url =
    "https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=" +
    encodeURIComponent((q.length >= 8 ? q : info.title).slice(0, 80));
  const r = await fetch(url, {
    headers: { Referer: "https://www.bilibili.com/" },
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!r.ok || !r.headers.get("content-type")?.includes("json"))
    throw Error("bilibili_http_" + r.status);
  const data = await r.json();
  if (data.code !== 0 || !Array.isArray(data.data?.result))
    throw Error("bilibili_search_failed");
  const id = match(info, data.data.result);
  if (!id) throw Error("no_unique_match");
  return id;
}
async function download(dir, url) {
  const opts = { cwd: dir, windowsHide: true, timeout: 180000 };
  await run(
    "yt-dlp",
    [
      "--ignore-config",
      "--no-playlist",
      "--no-progress",
      "--socket-timeout",
      "10",
      "--retries",
      "2",
      "--max-filesize",
      "256M",
      "-f",
      "bv[height<=720][vcodec^=avc]+ba/b[height<=720]",
      "--merge-output-format",
      "mp4",
      "-o",
      "video.%(ext)s",
      url,
    ],
    opts,
  );
  const { stdout } = await run(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,duration",
      "-of",
      "json",
      "video.mp4",
    ],
    opts,
  );
  const streams = JSON.parse(stdout).streams;
  const times = ["video", "audio"].map((t) =>
    Number(streams.find((s) => s.codec_type === t)?.duration),
  );
  if (
    !times.every((t) => t > 0 && t < 7200) ||
    Math.abs(times[0] - times[1]) > 5
  )
    throw Error("invalid_streams");
  await run(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-y",
      "-i",
      "video.mp4",
      "-vf",
      "fps=" + 9 / times[0] + ",scale=320:-2,tile=3x3",
      "-frames:v",
      "1",
      "frames.jpg",
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-f",
      "null",
      "-",
    ],
    opts,
  );
  if (!fs.existsSync(path.join(dir, "frames.jpg"))) throw Error("no_frames");
  return times[0];
}
async function channels(source, findVideo) {
  const id = channelId(source);
  if (!id) throw Error("invalid_channel_link");
  const info = await preview(id);
  const result = {
    ...info,
    source,
    engine: "channels-preview",
    errors: [],
    media: "",
    downloaded: 0,
    total: findVideo ? 1 : 0,
  };
  let folder = "preview-" + id;
  if (findVideo) {
    try {
      const bv = await search(info);
      folder = "sph-" + id + "-" + bv;
      result.alternate = "https://www.bilibili.com/video/" + bv;
      result.duration = await download(
        prepare("channels", folder),
        result.alternate,
      );
      result.engine = "channels-bilibili";
      result.media = "video.mp4";
      result.downloaded = 1;
    } catch (e) {
      result.errors.push([
        "video",
        e.message.startsWith("Command failed")
          ? "media_command_failed: " + e.cmd?.split(" ")[0]
          : e.message.slice(0, 160),
      ]);
    }
  }
  result.previewOnly = !result.media;
  const extra = findVideo
    ? await require("../web-fallback").webFallback(
        result,
        require("./direct").get,
      )
    : "";
  result.dir = prepare("channels", folder);
  const body = [
    info.description,
    info.author,
    "[微信预览](" + source + ")",
    result.alternate &&
      "[B站候选（作者名和标题匹配）](" + result.alternate + ")",
    result.media
      ? "[本地视频](video.mp4) · [抽帧](frames.jpg)"
      : "仅获取预览，未取得视频",
    extra,
  ]
    .filter(Boolean)
    .join("\n\n");
  return save(result, body, body + "\n");
}
module.exports = { channelId, match, channels };
