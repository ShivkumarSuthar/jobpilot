/* After applying: the people who hire, a mail that is really sent (from the user's own Gmail), and the follow-up.
   Every search, address and text is a normal job API; the first mail always goes out with the user's own press. */
import { app, ar, el, link, site } from "./lib.js";

export function teamView(item, t, { act, confirm, redraw, rates }) {
  const id = item.job_id;
  const load = () => act(async () => { t.people = await app(`/jobs/${id}/people`); });
  if (t.people === undefined) {
    t.people = null; // loading: saved results cost nothing
    app(`/jobs/${id}/people`).then((p) => { t.people = p; redraw(); }, () => { t.people = { result: null, failed: true }; redraw(); });
  }
  const box = el("section", { className: "stack" }, el("h2", { textContent: "Tell the hiring team you applied" }));
  if (item.mailed) box.append(el("p", { className: "good", textContent: `Mail sent to ${item.mailed.to.join(", ")}` }), followup(item, t, { act }));
  if (!t.people) { box.append(el("p", { className: "muted", textContent: "Loading…" })); return box; }
  if (t.people.failed) { box.append(el("p", { textContent: "The saved results didn't load." }), el("div", { className: "row" }, el("button", { textContent: "Try again", onclick: load }))); return box; }
  const found = [...(t.people.result?.recruiters || []), ...(t.people.result?.managers || [])];
  const all = found.filter((p, n) => found.findIndex((x) => x.url === p.url) === n); // one person can be in both lists
  if (!t.people.result) {
    box.append(el("p", { className: "muted", textContent: t.people.configured ? `We search for recruiters and hiring managers at ${item.company}.` : "Recruiter search isn't set up on this site yet." }));
    if (t.people.configured) box.append(el("div", { className: "row" }, el("button", { className: "main", textContent: "Find people", onclick: async () => {
      if (await confirm("Find the hiring team?", `This uses ${rates("people")}. Results already saved for this company are free.`, "Find people")) act(async () => { t.people = await app(`/jobs/${id}/people`, "POST"); });
    } })));
    return box;
  }
  if (!all.length) box.append(el("p", { className: "muted", textContent: "We didn't find anyone at this company." }));
  if (all.length && !item.mailed) box.append(el("p", { className: "muted small", textContent: "Pick the one person who fits best. People change jobs, so check their profile first." }));
  if (all.length) box.append(el("ul", { className: "list" }, all.slice(0, 8).map((p) => person(item, p, t, { act, confirm, rates }))));
  if (t.draft) box.append(mailForm(item, t, { act }));
  if (t.note) box.append(noteForm(t));
  return box;
}

function person(item, p, t, { act, confirm, rates }) {
  const first = p.name.split(" ")[0];
  p.none ||= p.email_status === "none";
  const write = (to) => act(async () => {
    const [mail, account] = await Promise.all([item.hr_email || app(`/jobs/${item.job_id}`).then((j) => j.hr_email), app("/mail/account")]);
    const text = mail || (await app(`/jobs/${item.job_id}/email`, "POST")).hr_email;
    t.note = null;
    t.draft = { to, name: p.name, subject: text.subject, body: text.body, account };
  });
  const findEmail = async () => {
    if (!(await confirm(`Find ${first}'s work email?`, `This uses ${rates("email_find")}, only if a checked address is found.`, "Find email"))) return;
    act(async () => {
      const r = await app(`/jobs/${item.job_id}/people/email`, "POST", { url: p.url });
      if (r.email) p.email = r.email; else p.none = true;
    });
  };
  const note = async () => {
    if (!(await confirm(`Write a LinkedIn note to ${first}?`, `This uses ${rates("linkedin_note")}. You copy it and send it yourself.`, "Write note"))) return;
    act(async () => {
      const r = await app(`/jobs/${item.job_id}/linkedin-note`, "POST", { name: p.name.slice(0, 100), headline: (p.headline || "").slice(0, 200) });
      t.draft = null;
      t.note = { name: p.name, url: p.url, text: r.note };
    });
  };
  const writeMail = async () => {
    if (await confirm(`Write a mail to ${first}?`, `This uses ${rates("email")}, unless one is already written for this job. You read it before it's sent.`, "Write mail")) write(p.email);
  };
  return el("li", {}, el("h3", { textContent: p.name }), el("span", { className: "muted small", textContent: p.headline || "" }),
    p.email ? el("span", { className: "small", textContent: p.email }) : p.none ? el("span", { className: "small muted", textContent: "No checked address found. Send a LinkedIn note instead." }) : null,
    el("div", { className: "row" }, link("Profile", p.url),
      p.email ? el("button", { className: "text", textContent: "Write mail", onclick: writeMail }) : p.none ? null : el("button", { className: "text", textContent: "Find email", onclick: findEmail }),
      el("button", { className: "text", textContent: "LinkedIn note", onclick: note })));
}

function mailForm(item, t, { act }) {
  const d = t.draft;
  const field = (name, tag = "input") => el(tag, { value: d[name], oninput: (e) => { d[name] = e.target.value; } });
  const ready = d.account?.account;
  const send = () => act(async () => {
    await app(`/jobs/${item.job_id}/email/send`, "POST", { to: [d.to.trim()], subject: d.subject, body: d.body, resume: "tailored", cover_letter: false });
    t.draft = null;
    t.choose = true;
    t.to = d.name;
    return "Mail sent";
  }, true);
  return el("div", { className: "stack" }, el("h2", { textContent: `Mail to ${d.name}` }),
    el("label", {}, "To", field("to")), el("label", {}, "Subject", field("subject")), el("label", {}, "Message", field("body", "textarea")),
    el("p", { className: "muted small", textContent: ready ? `Goes out from ${d.account.account.email} with your resume for this job attached.` : d.account?.available ? "Connect your Gmail once to send from your own address." : "Sending from Gmail isn't set up on this site yet. Copy the text and send it yourself." }),
    el("div", { className: "row" },
      ready ? el("button", { className: "main", textContent: "Send", onclick: send })
        : d.account?.available ? el("a", { className: "btn pri-btn", href: `${site()}/api/mail/google/start?next=/settings`, target: "_blank", textContent: "Connect Gmail" }) : null,
      !ready && d.account?.available ? el("button", { textContent: "I've connected it", onclick: () => act(async () => { d.account = await app("/mail/account"); }) }) : null,
      el("button", { textContent: "Copy", onclick: () => act(async () => { await navigator.clipboard.writeText(`${d.subject}\n\n${d.body}`); return "Copied"; }) }),
      el("button", { className: "text", textContent: "Close", onclick: () => act(async () => { t.draft = null; }) })));
}

function noteForm(t) {
  const area = el("textarea", { value: t.note.text, maxLength: 300, oninput: (e) => { t.note.text = e.target.value; } });
  return el("div", { className: "stack" }, el("label", {}, `Note to ${t.note.name}`, area), el("p", { className: "muted small", textContent: "Copy it, open their profile, press Connect and paste it there." }),
    el("div", { className: "row" }, el("button", { className: "main", textContent: "Copy and open profile", onclick: async () => {
      await navigator.clipboard.writeText(t.note.text);
      chrome.tabs.create({ url: t.note.url });
    } })));
}

function followup(item, t, { act }) {
  const f = item.followup;
  const choose = (mode) => act(async () => {
    await ar(`/items/${item.id}/followup`, "PUT", { mode, to_name: t.to || "" });
    t.choose = false;
    return mode === "no" ? "No follow-up" : "Saved";
  }, true);
  if (f && f.status !== "stopped" && !t.choose) {
    const day = f.due_at ? new Date(f.due_at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) : "";
    return el("div", { className: "stack" }, el("p", { textContent: f.status === "done" ? "No more follow-ups for this job." : f.mode === "auto" ? `Follow-up goes out around ${day}. We tell you the day before.` : `We ask you about a follow-up on ${day}.` }),
      el("div", { className: "row" }, link("See follow-ups", `${site()}/auto-apply#followups`), f.status === "done" ? null : el("button", { className: "text", textContent: "Change", onclick: () => act(async () => { t.choose = true; }) })));
  }
  return el("div", { className: "stack" }, el("h3", { textContent: "No answer after 7 days?" }),
    el("p", { className: "muted small", textContent: "We can't read your inbox, so tell us if they answer. At most 2 follow-ups, in the same mail thread." }),
    el("div", { className: "row" }, el("button", { className: "main", textContent: "Ask me first", onclick: () => choose("ask") }), el("button", { textContent: "Send it for me", onclick: () => choose("auto") }), el("button", { textContent: "No follow-up", onclick: () => choose("no") })));
}
