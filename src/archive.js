const fs = require("node:fs"),
  path = require("node:path");
function prepare(platform, folder) {
  const dir = path.join(__dirname, "..", "library", platform, folder);
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  return dir;
}
function save(info, body, markdown) {
  fs.writeFileSync(path.join(info.dir, "article.md"), markdown);
  fs.writeFileSync(
    path.join(info.dir, "metadata.json"),
    JSON.stringify(info, null, 2),
  );
  return { ...info, body };
}
module.exports = { prepare, save };
