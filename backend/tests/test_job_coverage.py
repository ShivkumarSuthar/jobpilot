"""More jobs without more garbage: agency detection, ATS-first dedupe, India-only remote, discovery, DataForSEO."""
import pytest

from agent import catalog, dedupe, prefilter, sources, trust
from agent.sources import Job

REGIONS = ["worldwide", "anywhere", "india", "asia", "apac"]


def _job(source="jsearch", title="Senior Frontend Engineer", company="Acme", location="Bengaluru", desc="x" * 400,
         remote=False, sid="1"):
    return Job(source, sid, title, company, location, "https://x", desc, remote=remote)


# ------------------------------------------------------------------ agencies
def test_agency_by_text_and_name():
    assert trust.agency_reason("Acme", "We are hiring for one of our esteemed clients, a leading MNC.")
    assert trust.agency_reason("Acme", "Hiring on behalf of our client in Pune.")
    assert trust.agency_reason("XYZ Staffing Solutions", "")
    assert trust.agency_reason("TeamLease Services", "")
    assert trust.agency_reason("Randstad", "")


def test_direct_employers_are_not_agencies():
    assert trust.agency_reason("Tata Consultancy Services", "Join our consulting practice.") is None
    assert trust.agency_reason("Deloitte Consulting", "Our clients trust us with their audits.") is None
    assert trust.agency_reason("Stripe", "We build payments infrastructure.") is None


def test_agency_post_is_never_verified():
    t = trust.assess({"source": "lever", "company": "ABC Manpower Consultants", "title": "Dev", "description": "x" * 400,
                      "job_key": "lever:1"})
    assert t["agency"] and t["level"] != "verified"
    t = trust.assess({"source": "lever", "company": "Stripe", "title": "Dev", "description": "x" * 400, "job_key": "lever:2"})
    assert not t["agency"] and t["level"] == "verified"


# ------------------------------------------------------------------ dedupe
def test_title_spellings_fold():
    assert dedupe.title_key("Sr. Front-End Engineer") == dedupe.title_key("Senior Frontend Engineer")
    assert dedupe.title_key("Jr Developer") == dedupe.title_key("Junior Developer")


def test_company_board_copy_wins_over_aggregator():
    agg = _job(source="jsearch", title="Sr. Frontend Engineer", desc="y" * 3000, sid="a")
    board = _job(source="smartrecruiters", title="Senior Frontend Engineer", desc="short " * 80, sid="b")
    out, dropped = dedupe.dedupe([(agg, []), (board, [])])
    assert dropped == 1 and out[0][0].source == "smartrecruiters"


# ------------------------------------------------------------------ India / remote-India only
def test_us_only_remote_is_dropped():
    assert prefilter.region_locked(_job(location="Remote", desc="Must be based in the US.", remote=True), REGIONS)
    assert prefilter.region_locked(_job(location="Remote - US", remote=True), REGIONS)
    assert prefilter.region_locked(_job(location="Remote", desc="You must be authorized to work in the United States",
                                        remote=True), REGIONS)


def test_india_friendly_remote_is_kept():
    assert not prefilter.region_locked(_job(location="Remote, India", remote=True), REGIONS)
    assert not prefilter.region_locked(_job(location="Remote", desc="Team across Europe and India.", remote=True), REGIONS)
    assert not prefilter.region_locked(_job(location="Remote", desc="Sell our product in the US market.", remote=True),
                                       REGIONS)


def test_location_ok_blocks_remote_us_for_city_search():
    s = {"locations": ["Bengaluru"], "remote_ok": True, "remote_allowed_regions": REGIONS}
    assert not prefilter.location_ok(_job(location="Remote, United States"), s)
    assert prefilter.location_ok(_job(location="Bangalore, India"), s)


def test_remote_job_named_by_an_indian_city_is_kept():
    s = {"locations": ["Pune"], "remote_ok": True, "remote_allowed_regions": REGIONS}
    assert prefilter.location_ok(_job(location="Bengaluru", remote=True), s)
    assert prefilter.location_ok(_job(location="Remote - US; Bengaluru", remote=True), s)
    assert not prefilter.location_ok(_job(location="San Francisco", remote=True), s)


def test_open_to_india_needs_the_place_to_say_so():
    for loc in ("Pune", "Remote - India", "Remote (APAC)", "Anywhere", "Worldwide", "Anywhere in the World",
                "Remote - US; Anywhere"):
        assert prefilter.open_to_india(_job(location=loc, remote=True)), loc
    for loc in ("Remote", "Remote - US", "London", "", "Anywhere in Spain", "Anywhere (USA)",
                "Anywhere in the United States"):
        assert not prefilter.open_to_india(_job(location=loc, remote=True)), loc
    assert prefilter.maybe_open_to_india(_job(location="Remote", remote=True))
    assert not prefilter.maybe_open_to_india(
        _job(location="Remote", desc="You must be based in the United States", remote=True))


# ------------------------------------------------------------------ discovery
def test_found_boards_and_names():
    organic = [
        {"link": "https://job-boards.greenhouse.io/razorpaysoftwareprivatelimited/jobs/123",
         "title": "Job Application for SDE II at Razorpay"},
        {"link": "https://jobs.lever.co/pocketfm/abc", "title": "Pocket FM - Backend Engineer"},
        {"link": "https://www.linkedin.com/jobs/view/1", "title": "LinkedIn job"},
        {"link": "https://acme.myworkdayjobs.com/x", "title": "Workday"},
    ]
    assert catalog.found_boards(organic) == [
        ("greenhouse", "razorpaysoftwareprivatelimited", "Razorpay"), ("lever", "pocketfm", "Pocket FM")]
    assert catalog.name_from_title("Senior Engineer @ Tekion") == "Tekion"
    assert catalog.name_from_title("Job Application for Engineer") == ""


# ------------------------------------------------------------------ DataForSEO
def test_parse_dataforseo():
    payload = {"tasks": [{"status_code": 20000, "result": [{"items": [
        {"type": "google_jobs_item", "job_id": "j1", "title": "React Developer", "employer_name": "Acme",
         "location": "Bengaluru, Karnataka", "source_name": "via LinkedIn",
         "source_url": "https://www.linkedin.com/jobs/view/1?utm_campaign=google_jobs_apply&utm_source=google",
         "salary": None, "contract_type": "Full-time", "timestamp": "2026-12-01 10:00:00 +00:00"},
        {"type": "something_else", "job_id": "x", "title": "Ad"},
    ]}]}]}
    jobs = sources.parse_dataforseo(payload)
    assert len(jobs) == 1
    j = jobs[0]
    assert (j.source, j.title, j.company) == ("dataforseo", "React Developer", "Acme")
    assert j.url == "https://www.linkedin.com/jobs/view/1"
    assert j.posted.startswith("2026-12-01T10:00:00")
    assert "LinkedIn" in j.description


class _Answer:
    def __init__(self, task):
        self.task = task

    def raise_for_status(self):
        pass

    def json(self):
        return {"tasks": [self.task]}


@pytest.fixture()
def dfs(monkeypatch):
    """DataForSEO answering with `state["task"]`; `state["posts"]` counts the paid searches."""
    state = {"posts": 0, "task": {"status_code": 20000, "result": []}}

    def post(*a, **kw):
        state["posts"] += 1
        return _Answer({"status_code": 20100, "id": "t1"})

    monkeypatch.setattr(sources.requests, "post", post)
    monkeypatch.setattr(sources.requests, "get", lambda *a, **kw: _Answer(state["task"]))
    monkeypatch.setattr(sources, "_dfs_pending", {})
    monkeypatch.setattr(sources, "DFS_WAIT_S", -1)  # don't wait for a slow task
    sources.reset_calls()
    return state


def test_dataforseo_counts_the_paid_search_once(dfs):
    dfs["task"] = {"status_code": 40602}  # still in the queue
    with pytest.raises(RuntimeError, match="still working"):
        sources.fetch_dataforseo("react in pune", "u", "p")
    assert sources.calls_made() == 1  # what the daily limit counts
    sources.reset_calls()
    dfs["task"] = {"status_code": 20000, "result": []}
    assert sources.fetch_dataforseo("react in pune", "u", "p") == []  # the same task, collected later
    assert sources.calls_made() == 0 and dfs["posts"] == 1


def test_dataforseo_no_results_is_an_answer(dfs):
    """An error is never cached, so an empty search was bought again on every run."""
    dfs["task"] = {"status_code": 40102, "status_message": "No Search Results."}
    assert sources.fetch_dataforseo("technical ba in delhi", "u", "p") == []
    assert not sources._dfs_pending


def test_title_only_jobs_are_not_ai_scored():
    assert trust.too_little_to_score({"source": "careerjet", "description": "x" * 250})
    assert trust.too_little_to_score({"source": "dataforseo", "description": "Listed on LinkedIn."})
    assert not trust.too_little_to_score({"source": "jsearch", "description": "short"})
