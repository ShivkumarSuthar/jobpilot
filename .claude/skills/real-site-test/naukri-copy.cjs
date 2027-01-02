/* A copy of Naukri's profile in a real browser, built from what is known of the real one (the user's screenshots 2027-01-02 and the names three public
   scripts use: lazyKeySkills, keySkillsEdit, suggesstedValues, crossIcon). Runs our page functions one after the other, as the panel does; the
   "user" presses only Save. It proves the order of things, not the real site: for that the recording is needed. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const EXT = path.join(__dirname, "../../../frontend/extension"), code = ["profile.js", "setup.js"].map((f) => fs.readFileSync(path.join(EXT, f), "utf8")).join("\n");
const source = (n) => { const at = code.search(new RegExp(`^function ${n}\\(`, "m")); return `(${code.slice(at, code.indexOf("\n}\n", at) + 2)})`; };
const HTML = `<!doctype html><title>Naukri</title><style>body{font:14px Arial;margin:0}header{position:sticky;top:0;background:#fff;z-index:1;padding:14px}.card{min-height:260px;margin:20px 320px;border:1px solid #ccc;padding:16px}.quick{position:fixed;left:20px;top:90px}
.lightbox{position:fixed;left:300px;top:40px;width:560px;max-height:640px;overflow:auto;background:#fff;border:1px solid #333;padding:30px;z-index:9}.shade{position:fixed;inset:0;background:#0008;z-index:8}.chip{display:inline-block;border:1px solid #333;border-radius:20px;padding:6px 12px;margin:4px}.edit{cursor:pointer}ul{list-style:none;padding:0}.crossIcon{position:absolute;right:20px;top:20px;width:24px;height:24px;font-size:0}.crossIcon:after{content:"x";font-size:16px}input,textarea{display:block;width:90%;padding:8px}</style>
<header>naukri <input placeholder="Search jobs here"></header><div class="quick quickLink"><b>Quick links</b><ul><li><span>Resume headline</span></li><li><span>Key skills</span></li><li><span>Employment</span> <a>Add</a></li><li><span>Education</span> <a>Add</a></li><li><span>Career profile</span></li></ul></div>
<main><h1 class="fullname">Aarav Sharma</h1><div class="card" id="lazyResumeHead"></div><div class="card" id="lazyKeySkills"></div><div class="card" id="lazyEmployment"></div><div class="card" id="lazyEducation"></div><div class="card" id="lazyITSkills"></div><div class="card" id="lazyProjects"></div><div class="card" id="lazyProfileSummary"></div><div class="card" id="lazyDesiredProfile"></div></main><div id="o"></div><script>
const S={skills:["Bootstrap","React Js","Javascript","Css","Marathi"],role:["Front End Developer"],loc:["New Delhi","Jaipur","Noida"],pay:""},log=[];addEventListener("click",e=>log.push([(e.target.id||e.target.className||e.target.textContent).toString().slice(0,30),e.isTrusted]),true);
const X="<i class='icon'>crossOneTheme</i>",pen=' <span class="edit icon">editOneTheme</span>',chips=a=>a.map(x=>'<span class="chip">'+x+X+"</span>").join("");
const V={lazyResumeHead:()=>'<div class="widgetHead"><span class="widgetTitle">Resume headline</span>'+pen+"</div><div>Full Stack Developer | React</div>",lazyKeySkills:()=>'<div class="widgetHead"><span class="widgetTitle">Key skills</span>'+pen+"</div><div>"+S.skills.map(x=>'<span class="chip">'+x+"</span>").join("")+"</div>",
lazyEmployment:()=>'<div class="widgetHead"><span class="widgetTitle">Employment</span><span class="add" role="button" id="add-employment">Add employment</span></div><div><span>Front End Developer</span>'+pen+"<p>viseven</p><p>Full-time | Oct 2022 to Jan 2024 (1 year 4 months)</p></div>",lazyEducation:()=>'<div class="widgetHead"><span class="widgetTitle">Education</span><span class="add" role="button">Add education</span></div><div><span>B.Tech</span><p>Mumbai University</p></div>',
lazyITSkills:()=>"<div><span>IT skills</span></div><table><tr><td>HTML</td></tr></table>",lazyProjects:()=>"<div><span>Projects</span></div><p>Shop site</p>",lazyProfileSummary:()=>'<div class="widgetHead"><span class="widgetTitle">Profile summary</span>'+pen+"</div><div>To gain knowledge.</div>",lazyDesiredProfile:()=>'<div class="widgetHead"><span class="widgetTitle">Career profile</span>'+pen+"</div><div><p>Job role</p><p>Front End Developer</p><p>Preferred work location</p><p>"+S.loc.join(", ")+"</p></div>"};
const io=new IntersectionObserver(l=>l.forEach(e=>{if(e.isIntersecting&&!e.target.textContent)setTimeout(()=>e.target.innerHTML=V[e.target.id](),700)}));document.querySelectorAll(".card").forEach(c=>io.observe(c));
const KNOWN=["TypeScript","Typesetting","MongoDB","Node.js","Delhi / NCR","New Delhi","Delhi","Bengaluru","Pune","Full Stack Developer","Full Stack Engineer"];
function suggest(i,u,into){let t;i.addEventListener("keyup",e=>{if(e.key==="Enter")return;clearTimeout(t);t=setTimeout(()=>{u.innerHTML=i.value?KNOWN.filter(k=>k.toLowerCase().startsWith(i.value.toLowerCase().slice(0,5))).map(k=>"<li>"+k+"</li>").join(""):""},250)});
i.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.keyCode===13&&i.value&&into.dataset.free){into.insertAdjacentHTML("beforeend",chips([i.value]));i.value="";u.innerHTML=""}});u.onclick=e=>{into.insertAdjacentHTML("beforeend",chips([e.target.textContent]));i.value="";u.innerHTML=""}}
const names=el=>[...el.children].map(c=>c.firstChild.data);
function open(html,save){o.innerHTML='<div class="shade"></div><div class="lightbox profileEditDrawer flipOpen"><div class="crossIcon"></div>'+html+'<p><button type="button">Cancel</button> <button id="save">Save</button></p></div>';document.getElementById("save").onclick=()=>{save();document.querySelectorAll(".card").forEach(c=>c.textContent&&(c.innerHTML=V[c.id]()));
o.innerHTML='<div class="shade"></div><div class="lightbox" id="ad"><div class="crossIcon" id="adx"></div><p>Profile updated successfully</p><h2>Power up your profile with Pro</h2><p>Get hired faster with Pro</p><p>Auto-Apply on Naukri</p><button id="explore">Explore now</button></div>';adx.onclick=()=>o.innerHTML=""}}
document.querySelector("main").addEventListener("click",e=>{if(e.target.matches(".add")){const w=e.target.closest(".card").id;return open(w==="lazyEmployment"?'<h2>Employment</h2><div><label>Current company name*</label><input id="co"></div><div><label>Current job title*</label><input id="ti"></div>':'<h2>Education</h2><div><label>University/Institute*</label><input id="sc"></div><div><label>Course*</label><input id="dg"></div>',()=>{S[w]=w==="lazyEmployment"?co.value+"|"+ti.value:sc.value+"|"+dg.value})}
if(!e.target.closest(".edit"))return;const c=e.target.closest(".card").id;
if(c==="lazyResumeHead")open('<h2>Resume headline</h2><textarea id="rh" aria-label="Resume headline">Old</textarea>',()=>{S.rh=rh.value});
if(c==="lazyProfileSummary")open('<h2>Profile summary</h2><textarea id="ps" aria-label="Profile summary">Old</textarea>',()=>{S.ps=ps.value});
if(c==="lazyKeySkills"){open('<h2>Key skills</h2><p>Add skills that best define your expertise</p><p>Skills</p><div id="c" data-free="1">'+chips(S.skills)+'</div><input id="i" placeholder="Add skills"><ul class="suggesstedValues" id="u"></ul><p>Or you can select from the suggested set of skills</p><div><span class="chip">Nestjs <i>+</i></span><span class="chip">Koa <i>+</i></span></div>',()=>S.skills=names(window.c));suggest(i,u,window.c)}
if(c==="lazyDesiredProfile"){open('<h2>Career profile</h2><p>Add details about your current and preferred job profile.</p><div><label>Role category*</label><input readonly value="Software Development"></div><div><label>Job role*</label><input id="jr" readonly value="Front End Developer"></div><div><label><input type="checkbox" checked> Full time</label></div><div><label>Preferred job role (Max 3)</label><input id="i1" placeholder="Enter your preferred job role"><ul class="suggesstedValues" id="u1"></ul><div id="c1">'+chips(S.role)+'</div></div><div><label>Preferred work location (Max 10)</label><input id="i2"><ul class="suggesstedValues" id="u2"></ul><div id="c2">'+chips(S.loc)+'</div></div><div><label>Preferred annual salary</label><div><input id="cur" readonly value="₹" style="width:30px"><input id="pay"></div></div>',()=>{S.role=names(c1);S.loc=names(c2);S.pay=pay.value});suggest(i1,u1,c1);suggest(i2,u2,c2)}});
</script>`;
(async () => {
  const kill = setTimeout(() => { console.log("TOO LONG"); process.exit(1); }, 112_000);
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] }), p = await b.newPage({ viewport: { width: 1360, height: 760 } });
  await p.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }) : r.abort()));
  await p.goto("https://www.naukri.com/mnjuser/profile");
  const call = (n, a) => p.evaluate(({ src, a }) => (0, eval)(src)(a), { src: source(n), a });
  const wait = (ms) => p.waitForTimeout(ms), bad = [], ok = (t, x, more = "") => { console.log(x ? "ok  " : "BAD ", t, more); if (!x) bad.push(t); };
  let t0 = Date.now(), r;
  for (; Date.now() - t0 < 9000;) { r = await call("readSetupPage", "naukri"); if (["skills", "employment", "education", "career", "summary", "headline"].every((k) => r.parts[k] !== null)) break; await wait(250); }
  ok("every part is read", r.parts.employment?.includes("viseven") && r.parts.education?.includes("Mumbai") && r.parts.summary?.includes("knowledge") && r.parts.career?.includes("Noida"), `${Date.now() - t0} ms ${JSON.stringify(r.parts).slice(0, 300)}`);
  const go = async (fn, arg, name) => { t0 = Date.now(); let x; while (Date.now() - t0 < 25_000) { const ad = await call("closeAd"); if (!ad) { x = await call(fn, arg); if (x?.filled) break; } await wait(250); } console.log("    ", name, `${Date.now() - t0} ms`, JSON.stringify(x)); return x; };
  const list = ["TypeScript", "MongoDB", "Javascript", "REST APIs", "AWS"];
  const red = () => p.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.style.outline).map((e) => e.id || e.textContent.slice(0, 20)).join());
  await go("profileStep", { key: "nskills", kind: "nskills", text: "", list, fill: true, open: true, last: true }, "key skills");
  ok("the red line is on Save", (await red()) === "save", await red());
  await p.click("#save"); await wait(300);
  ok("key skills are in, none twice", JSON.stringify(await p.evaluate(() => S.skills)) === JSON.stringify(["Bootstrap", "React Js", "Javascript", "Css", "Marathi", "TypeScript", "MongoDB", "REST APIs", "AWS"]), JSON.stringify(await p.evaluate(() => S.skills)));
  const boxes = (0, eval)(`(${code.slice(code.indexOf("const BOXES = {") + 14, code.indexOf("\n};\n", code.indexOf("const BOXES = {")) + 2)})`);
  const x = await go("setupPage", { key: "nacareer", site: "naukri", how: "", find: [], fields: [{ k: "role", kind: "chips", v: ["Full Stack Developer"] }, { k: "places", kind: "chips", v: ["Jaipur", "Delhi NCR", "Bengaluru", "Atlantis"] }, { k: "pay", kind: "text", v: "800000" }], box: boxes.nacareer }, "career profile");
  ok("the advert was closed, nothing in it pressed", !(await p.evaluate(() => log.some((l) => l[0] === "explore"))));
  ok("the unknown city is named", x?.lacks?.join() === "places" && (await p.inputValue("#i2")) === "", JSON.stringify(x?.lacks));
  ok("the red line is on Save", (await red()) === "save", await red());
  await p.click("#save"); await wait(200);
  const s = await p.evaluate(() => S);
  ok("career profile is in", JSON.stringify([s.role, s.loc, s.pay]) === JSON.stringify([["Front End Developer", "Full Stack Developer"], ["New Delhi", "Jaipur", "Noida", "Delhi / NCR", "Bengaluru"], "800000"]), JSON.stringify(s));
  ok("we never pressed Save", (await p.evaluate(() => log.filter((l) => l[0] === "save" && !l[1]).length)) === 0);
  /* Every part on a page just opened, as the panel does it: nothing below the first screen is there yet. */
  const f = (k, v, kind = "text") => ({ k, kind, v, must: true });
  for (const [id, fields, key, want] of [["nahead", [f("headline", "New headline")], "rh", "New headline"], ["najob0", [f("title", "React Developer", "pick"), f("company", "FinPay", "pick")], "lazyEmployment", "FinPay|React Developer"], ["naedu0", [f("school", "IIT", "pick"), f("degree", "B.Tech", "pick")], "lazyEducation", "IIT|B.Tech"], ["nasummary", [f("summary", "New summary")], "ps", "New summary"], ["nacareer", [f("role", ["Full Stack Developer"], "chips")], "role", '["Front End Developer","Full Stack Developer"]']]) {
    await p.goto("https://www.naukri.com/mnjuser/profile");
    await go("setupPage", { key: id, site: "naukri", how: /job|edu/.test(id) ? "add" : "", find: [], fields, box: boxes[id.replace(/\d$/, "")] }, id);
    await p.click("#save", { timeout: 2000 }).catch(() => {});
    const v = await p.evaluate((k) => S[k], key);
    ok(`${id} on a fresh page`, (typeof v === "string" ? v : JSON.stringify(v)) === want, JSON.stringify(v));
  }
  await p.goto("https://www.naukri.com/mnjuser/profile");
  await go("profileStep", { key: "nskills", kind: "nskills", text: "", list: ["TypeScript"], fill: true, open: true, last: true }, "key skills again");
  ok("nskills on a fresh page", (await red()) === "save");
  clearTimeout(kill); await b.close(); console.log(bad.length ? `${bad.length} BAD` : "all right"); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
