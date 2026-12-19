// The note is page data. Never execute embedded scripts.
function parseNote(html, $) {
  let title, author, date, root, video;
  const state = html
    .split("window.__INITIAL_STATE__=")[1]
    ?.split("</script>")[0];
  if (!state) throw Error("no_note");
  const j = JSON.parse(
    state
      .trim()
      .replace(/;$/, "")
      .replace(/:undefined([,}])/g, ":null$1"),
  );
  const note =
    j.noteData?.data?.noteData ||
    Object.values(j.note?.noteDetailMap || {})[0]?.note;
  if (!note) throw Error("no_note");
  title = note.title || note.desc?.slice(0, 35) || "笔记";
  author = note.user?.nickName || note.user?.nickname || "";
  date = note.time ? new Date(note.time).toISOString() : "";
  root = $("<div>").text(note.desc || "");
  for (const img of note.imageList || [])
    root.append(
      $("<img>").attr(
        "src",
        (img.url || img.urlDefault || "").replace(/^http:/, "https:"),
      ),
    );
  const streams = note.video?.media?.stream;
  video = (
    streams?.h264?.[0]?.masterUrl ||
    streams?.h265?.[0]?.masterUrl ||
    ""
  ).replace(/^http:/, "https:");
  if (note.type === "video" && !video) throw Error("video unavailable");

  return { title, author, date, root, video };
}
module.exports = { parseNote };
