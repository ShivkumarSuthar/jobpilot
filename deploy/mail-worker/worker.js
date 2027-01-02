// Job-alert mail: everything sent to alerts+<token>@<mail domain> goes to ApplyAlter (/api/alerts/inbound). See DEPLOY.md.
// It tries 3 times over about 40 seconds. It never rejects a mail: Gmail switches forwarding off for an address that bounces.
export default {
  async email(message, env) {
    const body = await new Response(message.raw).arrayBuffer();
    for (const wait of [0, 10000, 30000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        const res = await fetch(env.URL, {
          method: "POST",
          // x-recipient: mail that Gmail forwards keeps its old "To", only message.to says whose address it is
          headers: { "content-type": "message/rfc822", "x-inbound-secret": env.SECRET, "x-recipient": message.to },
          body,
        });
        if (res.ok) return; // delivered (an unknown address also answers 200)
        if (res.status === 403 || res.status === 413) break; // wrong secret or too large: trying again won't help
      } catch {
        // network error or the server is starting: try again
      }
    }
    if (env.FALLBACK) await message.forward(env.FALLBACK); // only while testing: these are users' mails
    else console.log("not delivered"); // never the address or the mail itself
  },
};
