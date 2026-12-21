const { answerTarget } = require("./adapters/zhihu-answer");
function route(source) {
  const u = new URL(source);
  if (u.protocol !== "https:" || u.port || u.username || u.password) return;
  if (/(^|\.)xiaohongshu\.com$/.test(u.hostname)) return;
  if (
    u.hostname === "mp.weixin.qq.com" &&
    /^\/s(?:\/[-\w]+)?$/.test(u.pathname)
  )
    return "wechat";
  if (answerTarget(source)) return "zhihu-answer";
  if (u.hostname === "www.zhihu.com" && /^\/pin\/\d+\/?$/.test(u.pathname))
    return "zhihu";
  if (
    (process.env.AI_READER_WEB_HOSTS || "www.w3.org")
      .split(",")
      .includes(u.hostname)
  )
    return "web";
}
module.exports = { route };
