"""Unit tests for the parts that run without network or AI (free + deterministic)."""
import pytest

from agent import security
from agent.config import ConfigError, default_config, validate_config
from agent.llm import Claude, CostTracker, LLMError
from agent.prefilter import prefilter, skill_matches
from agent.resume import ResumeError, extract_text
from agent.sources import Job, clean_html

CFG = {
    "search": {
        "title_must_include": ["python", "backend"],
        "title_exclude": ["senior", "intern"],
        "skills": ["python", "django", "sql", "rest", "c"],
        "locations": ["Bangalore"],
        "remote_ok": True,
        "remote_allowed_regions": ["worldwide", "india"],
    },
    "ai": {"min_skill_matches": 2},
}


def make_job(**kw) -> Job:
    base = dict(source="t", source_id="1", title="Python Developer", company="Acme",
                location="Bangalore", url="u", description="python django sql")
    base.update(kw)
    return Job(**base)


def test_prefilter_keeps_good_job():
    assert len(prefilter([make_job()], CFG)) == 1


@pytest.mark.parametrize("job", [
    make_job(title="Senior Python Developer"),           # excluded word
    make_job(title="Java Developer"),                    # no required word
    make_job(location="Delhi"),                          # wrong city
    make_job(description="python only"),                 # too few skills
    make_job(remote=True, location="USA only"),          # remote, wrong region
])
def test_prefilter_rejects(job):
    assert prefilter([job], CFG) == []


def test_prefilter_accepts_remote_worldwide():
    assert len(prefilter([make_job(remote=True, location="Worldwide")], CFG)) == 1


def test_prefilter_city_aliases():
    assert len(prefilter([make_job(location="Bengaluru, Karnataka, India")], CFG)) == 1


def test_skill_match_uses_word_boundaries():
    # "c" must not match inside "practice"; "rest" must not match inside "interest"
    job = make_job(description="good practice and interest in python")
    assert skill_matches(job, ["c", "rest", "python"]) == ["python"]


def test_clean_html():
    assert clean_html("<p>Hello &amp; <b>world</b></p><ul><li>a</li></ul>") == "Hello & world\na"


def test_cost_tracker():
    class U:
        input_tokens, output_tokens = 1_000_000, 100_000
        cache_read_input_tokens = cache_creation_input_tokens = 0

    t = CostTracker()
    t.add("claude-haiku-5-5", U())
    assert t.usd == pytest.approx(0.10 + 0.05)


def test_default_config_is_valid():
    assert default_config("Asha")["profile"]["name"] == "Asha"


@pytest.mark.parametrize("patch", [
    {"ai": {"scoring_model": "gpt-4"}},                        # unknown model
    {"ai": {"max_jobs_to_score_per_run": 5000}},               # cost guard
    {"search": {"keywords": "react"}},                         # must be a list
])
def test_config_validation_rejects(patch):
    cfg = default_config()
    for section, vals in patch.items():
        cfg[section].update(vals)
    with pytest.raises(ConfigError):
        validate_config(cfg)


def test_config_without_a_role_saves_but_cannot_search():
    """A new user can save their name before adding a resume; searching waits for a role."""
    from agent.config import search_ready

    cfg = default_config()
    cfg["search"].update(keywords=[], title_must_include=[])
    saved = validate_config(cfg)
    assert saved["search"]["keywords"] == [] and saved["search"]["title_must_include"] == []
    assert not search_ready(saved)


def test_claude_without_key_raises_clear_error():
    with pytest.raises(LLMError, match="AI isn't set up"):
        Claude(None)


def test_password_hashing():
    h = security.hash_password("s3cret-pass")
    assert h != "s3cret-pass"
    assert security.verify_password("s3cret-pass", h)
    assert not security.verify_password("wrong", h)


def test_token_roundtrip_and_tamper():
    tok = security.create_token(42)
    assert security.read_token(tok) == 42
    assert security.read_token(tok[:-2] + "xx") is None


def test_key_encryption():
    enc = security.encrypt("sk-ant-api03-abcdef123456")
    assert "sk-ant" not in enc
    assert security.decrypt(enc) == "sk-ant-api03-abcdef123456"
    assert security.mask("sk-ant-api03-abcdef123456") == "sk-ant-…3456"


def test_resume_extract_rejects_bad_input():
    with pytest.raises(ResumeError):
        extract_text("cv.exe", b"x" * 500)
    with pytest.raises(ResumeError):
        extract_text("cv.txt", b"too short")
    assert extract_text("cv.txt", b"a" * 300) == "a" * 300


def test_resume_extract_broken_or_huge_pdf_is_a_clear_error():
    """A damaged PDF, or a 500-page one, is a message for the user, not a server error."""
    import io
    from pypdf import PdfWriter
    with pytest.raises(ResumeError):
        extract_text("cv.pdf", b"%PDF-1.4\n garbage that is not a pdf " * 20)
    w = PdfWriter()
    for _ in range(40):
        w.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    w.write(buf)
    with pytest.raises(ResumeError, match="pages"):
        extract_text("cv.pdf", buf.getvalue())


def test_weekly_goal_is_checked():
    cfg = default_config("Asha")
    cfg["profile"]["weekly_goal"] = "15"
    assert validate_config(cfg)["profile"]["weekly_goal"] == 15
    cfg["profile"]["weekly_goal"] = 500
    with pytest.raises(ConfigError):
        validate_config(cfg)
    cfg["profile"]["weekly_goal"] = ""
    assert validate_config(cfg)["profile"]["weekly_goal"] is None   # empty = the default 10
