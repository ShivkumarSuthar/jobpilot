"""Verified-only email rules (agent/contact_email.py): anything not proven valid at THIS company is dropped."""
from agent import contact_email as ce
from agent import mail_send


def _data(**kw):
    d = {"email": "priya@stripe.com", "company": "Stripe", "accept_all": False, "verification": {"status": "valid"}}
    d.update(kw)
    return d


def test_canon_url():
    assert ce.canon_url("https://in.linkedin.com/in/Priya-S/?trk=x") == "https://www.linkedin.com/in/priya-s"
    assert ce.canon_url("https://linkedin.com/company/stripe") == ""


def test_accepts_only_valid_at_this_company():
    assert ce._accept(_data(), "Stripe") == "priya@stripe.com"
    assert ce._accept(_data(), "Stripe Inc") == "priya@stripe.com"
    assert ce._accept(_data(company="", email="priya@stripe.com"), "Stripe") == "priya@stripe.com"  # by domain


def test_drops_anything_unproven():
    assert ce._accept(None, "Stripe") is None
    assert ce._accept(_data(verification={"status": "accept_all"}), "Stripe") is None
    assert ce._accept(_data(verification={"status": "unknown"}), "Stripe") is None
    assert ce._accept(_data(accept_all=True), "Stripe") is None
    assert ce._accept(_data(email="not-an-email"), "Stripe") is None
    # moved on: Hunter gives the new employer's address, which is the wrong inbox for this job
    assert ce._accept(_data(email="priya@razorpay.com", company="Razorpay"), "Stripe") is None


def test_followup_reply_headers():
    msg = mail_send.build_message("me@gmail.com", "Asha", ["hr@acme.com"], "Re: Hi", "body", [],
                                  reply_to_id="<abc@gmail.com>")
    assert msg["In-Reply-To"] == "<abc@gmail.com>" and msg["References"] == "<abc@gmail.com>"
    assert msg["Message-ID"].endswith("@gmail.com>")
    assert mail_send.reply_subject("Re: Role") == "Re: Role"
    assert mail_send.reply_subject("Role") == "Re: Role"
