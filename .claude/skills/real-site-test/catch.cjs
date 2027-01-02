// Takes in what the recorder saves: dist/real-pages/<time>/001-linkedin.html + .jpg + index.jsonl. dist/ is never in git. Runs until stopped.
const fs = require("fs"), path = require("path"), http = require("http");
const dir = path.join(__dirname, "../../../dist/real-pages", new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"));
let n = 0;
http.createServer((q, r) => {
  const from = q.headers.origin || "";
  if (q.url === "/hello" && from.startsWith("chrome-extension://")) { console.log("the recorder is on"); return r.end(); }
  if (q.method !== "POST" || q.url !== "/save" || !from.startsWith("chrome-extension://")) { r.statusCode = 403; return r.end(); } // never a website
  const parts = []; let size = 0;
  q.on("data", (c) => { size += c.length; if (size > 4e7) q.destroy(); else parts.push(c); });
  q.on("end", () => {
    try {
      const m = JSON.parse(Buffer.concat(parts).toString("utf8")), site = new URL(m.url).hostname.match(/linkedin|naukri|indeed|mail\.google/)[0].replace("mail.google", "gmail");
      fs.mkdirSync(dir, { recursive: true });
      const name = `${String(++n).padStart(3, "0")}-${site}${m.frame ? "-frame" : ""}`;
      fs.writeFileSync(path.join(dir, `${name}.html`), m.html);
      if (m.shot) fs.writeFileSync(path.join(dir, `${name}.jpg`), Buffer.from(m.shot.split(",")[1], "base64"));
      fs.appendFileSync(path.join(dir, "index.jsonl"), `${JSON.stringify({ name, url: m.url, title: m.title, sign: m.sign, scripts: m.scripts, at: new Date().toISOString() })}\n`);
      console.log(name, m.url.split("?")[0], `${Math.round(m.html.length / 1024)} KB`);
      r.end("ok");
    } catch (e) { console.log("not saved:", e.message); r.statusCode = 400; r.end(); }
  });
}).listen(8790, "127.0.0.1", () => console.log("waiting for pages ->", dir));
