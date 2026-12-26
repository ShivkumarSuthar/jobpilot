"""More job sources and the shared company catalog (agent/sources.py, agent/catalog.py). No network: the HTTP
calls are replaced with canned answers."""
import html
import json

import pytest
from fastapi.testclient import TestClient

from agent import api, catalog, db, jobpool, security, sources
from agent.config import ConfigError, fill_defaults, validate_config
from agent.sources import Job, SourceKeys, detect_board, plan


class Resp:
    def __init__(self, data=None, text="", status=200):
        self._data, self.text, self.status_code = data, text, status
        self.ok = status < 400
        self.headers = {"content-type": "application/json" if data is not None else "text/html"}

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise sources.requests.HTTPError(f"HTTP {self.status_code}", response=self)


@pytest.fixture()
def conn(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr("agent.market.tag_pool", lambda c: 0)
    return db.connect()


# ------------------------------------------------------------------ recognising careers links
@pytest.mark.parametrize("url,want", [
    ("https://job-boards.greenhouse.io/Stripe", ("greenhouse", "stripe")),
    ("boards.greenhouse.io/embed/job_board?for=x", ("greenhouse", "job_board")),
    ("https://jobs.lever.co/cred/abc", ("lever", "cred")),
    ("https://jobs.ashbyhq.com/notion", ("ashby", "notion")),
    ("https://acme.recruitee.com/o/dev", ("recruitee", "acme")),
    ("https://careers.smartrecruiters.com/Freshworks", ("smartrecruiters", "Freshworks")),
    ("https://apply.workable.com/acme/", ("workable", "acme")),
    ("https://acme.zohorecruit.in/jobs/Careers/12345/Dev?source=x", ("zoho", "acme.zohorecruit.in/jobs/Careers")),
    ("acme.zohorecruit.com", ("zoho", "acme.zohorecruit.com/jobs/Careers")),
    ("https://acme.com/careers#top", ("careers", "https://acme.com/careers")),
])
def test_detect_board(url, want):
    assert detect_board(url) == want


@pytest.mark.parametrize("url", ["https://acme.wd3.myworkdayjobs.com/External", "https://www.naukri.com/job-listings-x",
                                 "https://www.linkedin.com/jobs/view/1", "not a link"])
def test_unreadable_links_are_refused(url):
    with pytest.raises(ValueError):
        detect_board(url)


# ------------------------------------------------------------------ readers
def test_smartrecruiters_reads_only_india_with_full_ads(monkeypatch):
    calls = []

    def fake(url, **kw):
        calls.append(url)
        if url.endswith("/postings"):
            return Resp({"totalFound": 2, "content": [
                {"id": "1", "name": "Backend Engineer", "location": {"country": "in", "city": "Pune", "fullLocation": "Pune, , India"},
                 "releasedDate": "2026-11-27T10:00:00Z", "company": {"name": "Freshworks"}},
                {"id": "2", "name": "AE", "location": {"country": "us", "city": "Austin"}, "releasedDate": "2026-11-27T10:00:00Z"},
            ]})
        return Resp({"postingUrl": "https://jobs.smartrecruiters.com/Freshworks/1", "jobAd": {"sections": {
            "jobDescription": {"text": "<p>Build APIs in Python</p>"}, "qualifications": {"text": "3 years"}}}})

    monkeypatch.setattr(sources, "_get", fake)
    jobs = sources.fetch_smartrecruiters("Freshworks")
    assert [j.title for j in jobs] == ["Backend Engineer"]
    assert jobs[0].location == "Pune, India" and "Build APIs in Python" in jobs[0].description and "3 years" in jobs[0].description
    assert len(calls) == 2  # the list, then only the India posting's ad


def _zoho_page(jobs, org=None):
    def field(name, data):
        return f'<input type="hidden" value="{html.escape(json.dumps(data))}" id="{name}">'
    return "<html>" + field("moduleMeta", [{"api_name": "Posting_Title"}]) + field("jobs", jobs) + field(
        "meta", {"org_info": org or {"company_name": "Acme  Labs"}}) + "</html>"


def _zoho_job_page(desc):
    # The site escapes its JSON for a JavaScript string: " is \\x22, - is \\-, and \\n keeps its own backslash.
    raw = json.dumps([{"id": "2", "Job_Description": desc}]).replace("\\", "\\\\").replace('"', "\\x22").replace("-", "\\-")
    return f"<script>var x = 1;\nvar jobs = JSON.parse('{raw}');</script>"


def test_zoho_reads_the_list_and_opens_only_jobs_without_a_description(monkeypatch):
    base = {"Publish": True, "Remote_Job": False, "Country": "India", "State": None}
    listed = [
        {**base, "id": "1", "Posting_Title": "Backend & API Developer", "City": "Noida,Pune", "Work_Experience": "3+ years",
         "Job_Description": "<p>Build APIs</p>", "Date_Opened": "2026-12-09"},
        {**base, "id": "2", "Posting_Title": "React Developer", "City": None, "Country": None, "Remote_Job": True},
        {**base, "id": "3", "Posting_Title": "Nurse", "City": "Austin", "Country": "United States"},
        {**base, "id": "4", "Posting_Title": "Hidden", "City": "Pune", "Publish": False, "Job_Description": "x"},
    ]
    opened = []

    def fake(url, **kw):
        opened.append(url)
        return Resp(text=_zoho_page(listed) if url.endswith("/Careers") else _zoho_job_page('<b>Full-time</b><br>"Hooks"'))

    monkeypatch.setattr(sources, "_get", fake)
    monkeypatch.setattr(sources, "_robots", lambda url: _robots_allowing())
    monkeypatch.setattr(sources, "ZOHO_DELAY", 0)
    jobs = sources.fetch_zoho("acme.zohorecruit.in/jobs/Careers")
    assert [(j.title, j.company, j.location, j.remote) for j in jobs] == [
        ("React Developer", "Acme Labs", "Remote", True),
        ("Backend & API Developer", "Acme Labs", "Noida; Pune, India", False)]
    assert jobs[1].description == "Build APIs\nExperience: 3+ years" and jobs[1].posted == "2026-12-09"
    assert jobs[0].description == 'Full-time\n"Hooks"'
    assert opened == ["https://acme.zohorecruit.in/jobs/Careers",
                      "https://acme.zohorecruit.in/jobs/Careers/2/React-Developer"]


def test_zoho_page_without_a_job_list_is_an_error(monkeypatch):
    monkeypatch.setattr(sources, "_get", lambda url, **kw: Resp(text="<html>No such site</html>"))
    monkeypatch.setattr(sources, "_robots", lambda url: _robots_allowing())
    with pytest.raises(ValueError):
        sources.fetch_zoho("acme.zohorecruit.in/jobs/Careers")


def test_hn_keeps_india_and_remote_anywhere(monkeypatch):
    def fake(url, **kw):
        if "search_by_date" in url:
            return Resp({"hits": [{"title": "Ask HN: Who is hiring? (November 2026)", "objectID": "9"}]})
        return Resp({"children": [
            {"id": 1, "created_at": "2026-11-02T00:00:00Z", "text": "Acme | Senior Backend Engineer | Bengaluru, India | Full-time<p>We use Go."},
            {"id": 2, "created_at": "2026-11-02T00:00:00Z", "text": "Beta | Designer | REMOTE (worldwide)<p>Figma."},
            {"id": 3, "created_at": "2026-11-02T00:00:00Z", "text": "Gamma | Engineer | San Francisco, onsite<p>No."},
            {"id": 4, "created_at": "2026-11-02T00:00:00Z", "text": "Just a comment, no pipes"},
        ]})

    monkeypatch.setattr(sources, "_get", fake)
    jobs = {j.company: j for j in sources.fetch_hn_hiring()}
    assert set(jobs) == {"Acme", "Beta"}
    assert jobs["Acme"].title == "Senior Backend Engineer" and "Bengaluru" in jobs["Acme"].location
    assert jobs["Beta"].remote and jobs["Acme"].url.endswith("item?id=1")


POSTING = {"@context": "https://schema.org", "@type": "JobPosting", "title": "Data Engineer",
           "hiringOrganization": {"@type": "Organization", "name": "Acme"}, "datePosted": "2026-11-20",
           "description": "<p>Spark and SQL</p>", "jobLocation": {"address": {"addressLocality": "Pune", "addressCountry": "IN"}},
           "url": "https://acme.com/careers/jobs/data-engineer"}


def test_careers_page_reads_job_pages(monkeypatch):
    listing = '<a href="/careers/jobs/data-engineer">Data Engineer</a><a href="/about">About</a>'
    job_page = f'<script type="application/ld+json">{json.dumps(POSTING)}</script>'
    seen = []

    def fake(url, **kw):
        seen.append(url)
        return Resp(text=job_page if "data-engineer" in url else listing)

    monkeypatch.setattr(sources, "_get", fake)
    monkeypatch.setattr(sources, "_check_public", lambda u: None)
    monkeypatch.setattr(sources, "_robots", lambda u: _robots_allowing())
    monkeypatch.setattr(sources, "CAREERS_DELAY", 0)
    jobs = sources.fetch_careers_page("https://acme.com/careers")
    assert [(j.title, j.company, j.location) for j in jobs] == [("Data Engineer", "Acme", "Pune, IN")]
    assert "Spark and SQL" in jobs[0].description and seen == ["https://acme.com/careers", "https://acme.com/careers/jobs/data-engineer"]


def test_careers_page_honours_robots(monkeypatch):
    from urllib.robotparser import RobotFileParser

    rp = RobotFileParser()
    rp.parse(["User-agent: *", "Disallow: /careers"])
    monkeypatch.setattr(sources, "_robots", lambda u: rp)
    monkeypatch.setattr(sources, "_check_public", lambda u: None)
    monkeypatch.setattr(sources, "_get", lambda *a, **k: pytest.fail("must not fetch a disallowed page"))
    with pytest.raises(ValueError):
        sources.fetch_careers_page("https://acme.com/careers")


def _robots_allowing():
    from urllib.robotparser import RobotFileParser

    rp = RobotFileParser()
    rp.parse([])
    return rp


def test_careerjet_needs_a_key_and_sends_a_referer(monkeypatch):
    cfg = fill_defaults({"search": {"keywords": ["react"], "locations": ["Pune"]}, "sources": {}, "profile": {}, "ai": {}})
    queries, notes = plan(cfg, SourceKeys())
    assert not any(q.source == "careerjet" for q in queries) and any("Careerjet" in n for n in notes)
    got = {}

    def fake(url, **kw):
        got.update(kw)
        return Resp({"type": "JOBS", "jobs": [{"title": "React Dev", "company": "X", "locations": "Pune", "url": "https://x/1",
                                               "description": "React", "date": "Wed, 25 Nov 2026 10:00:00 GMT"}]})

    monkeypatch.setattr(sources, "_get", fake)
    jobs = sources.fetch_careerjet("react", "Pune", "KEY", "https://applyalter.in")
    assert got["headers"]["Referer"] == "https://applyalter.in" and got["auth"] == ("KEY", "")
    assert "KEY" not in str(got["params"])  # a key in the address would end up in logs
    assert jobs[0].title == "React Dev" and jobs[0].posted.startswith("2026-11-25")


def test_careerjet_job_keeps_its_id_when_the_tracking_link_changes(monkeypatch):
    links = iter(["https://jobviewtrack.com/v2/aaa", "https://jobviewtrack.com/v2/bbb"])
    monkeypatch.setattr(sources, "_get", lambda url, **kw: Resp({"type": "JOBS", "jobs": [
        {"title": "React Dev", "company": "X", "locations": "Pune", "url": next(links), "description": "React"}]}))
    first, second = (sources.fetch_careerjet("react", "Pune", "KEY", "")[0] for _ in range(2))
    assert first.url != second.url and first.key == second.key


def test_careerjet_unknown_place_gives_no_jobs(monkeypatch):
    monkeypatch.setattr(sources, "_get", lambda url, **kw: Resp({"type": "LOCATIONS", "locations": [], "message": "no matching location found"}))
    assert sources.fetch_careerjet("react", "Zzqx", "KEY", "") == []


def test_user_boards_share_the_catalog_cache_key():
    cfg = fill_defaults({"search": {"keywords": ["python"]}, "profile": {}, "ai": {},
                         "sources": {"smartrecruiters_companies": ["Freshworks"], "careers_companies": ["https://acme.com/careers"],
                                     "hackernews": False}})
    keys = {q.key for q in plan(cfg, SourceKeys())[0]}
    assert {"catalog:smartrecruiters:Freshworks", "catalog:careers:https://acme.com/careers"} <= keys


def test_settings_refuse_unreadable_careers_links():
    cfg = fill_defaults({"search": {"keywords": ["python"]}, "profile": {}, "ai": {}, "sources": {}})
    cfg["sources"]["careers_companies"] = ["https://acme.wd1.myworkdayjobs.com/x"]
    with pytest.raises(ConfigError):
        validate_config(cfg)


# ------------------------------------------------------------------ the catalog
def _job(i, title, location, remote=False, source="greenhouse"):
    return Job(source=source, source_id=f"co-{i}", title=title, company="Co", location=location, url=f"https://x/{i}",
               description=f"{title} work", remote=remote)


def test_sweep_reads_due_companies_and_records_counts(conn, monkeypatch):
    # Every seed batch counts as added, so only the two companies below are in the catalog.
    conn.execute("INSERT INTO app_settings (key, value) VALUES (?, ?)", (catalog.SEEDED_KEY, json.dumps({"at": "x"})))
    conn.execute("INSERT INTO app_settings (key, value) VALUES (?, ?)",
                 (catalog.BATCHES_KEY, json.dumps(sorted(catalog._seed_batches()))))
    for ident in ("alpha", "beta"):
        conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES (?, 'greenhouse', ?, '2026-01-01')",
                     (ident.title(), ident))
    conn.commit()
    boards = {"alpha": [_job(1, "Python Developer", "Pune, India"), _job(2, "Sales", "London")],
              "beta": sources.requests.HTTPError("HTTP 404")}

    def fake(ident):
        got = boards[ident]
        if isinstance(got, Exception):
            raise got
        return got

    monkeypatch.setitem(sources.CATALOG_FETCHERS, "greenhouse", fake)
    monkeypatch.setitem(catalog.CATALOG_FETCHERS, "greenhouse", fake)
    report = catalog.sweep()
    assert report["companies_read"] == 2
    rows = {r["ident"]: r for r in catalog.listing(db.connect())}
    assert (rows["alpha"]["last_jobs"], rows["alpha"]["last_india_jobs"], rows["alpha"]["last_error"]) == (2, 1, None)
    assert rows["beta"]["last_error"] and rows["beta"]["last_fetched_at"]
    # Read again within SWEEP_EVERY_H: nothing is due.
    assert catalog.sweep()["due"] == 0


def test_jobs_for_finds_only_what_fits_in_sql(conn):
    conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES ('Co', 'greenhouse', 'co', '2026-01-01')")
    conn.commit()
    jobpool._store(conn, "catalog:greenhouse:co", [
        _job(1, "Python Developer", "Pune, India"),
        _job(2, "Python Developer", "Austin, TX"),
        _job(3, "Python Developer", "Remote", remote=True),
        _job(4, "Account Executive", "Bengaluru"),
    ])
    cfg = {"search": {"keywords": ["python"], "locations": [], "remote_ok": False}}
    assert [j.source_id for j in catalog.jobs_for(conn, cfg)] == ["co-1"]
    cfg["search"]["remote_ok"] = True
    assert sorted(j.source_id for j in catalog.jobs_for(conn, cfg)) == ["co-1", "co-3"]
    assert catalog.jobs_for(conn, {"search": {"keywords": []}}) == []


# ------------------------------------------------------------------ the checked list
def test_known_boards_file_is_usable():
    boards = catalog.known_boards()
    assert len(boards) > 300
    for (system, ident), name in boards.items():
        assert system in catalog.CATALOG_FETCHERS and ident.strip() == ident and ident and name.strip()


def test_add_known_adds_a_few_and_respects_removals(conn, monkeypatch):
    boards = {("greenhouse", "a"): "A", ("lever", "b"): "B", ("ashby", "c"): "C", ("ashby", "d"): "D"}
    monkeypatch.setattr(catalog, "known_boards", lambda: boards)
    conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES ('A', 'greenhouse', 'a', '2026-01-01')")
    db.set_setting(conn, catalog.REMOVED_KEY, ["lever:b"])
    conn.commit()
    assert catalog.known_status(conn)["left"] == 2
    assert catalog.add_known(conn, 1) == ["C"]
    assert catalog.add_known(conn, 5) == ["D"]
    assert catalog.add_known(conn, 5) == []


def test_checked_list_companies_keep_only_jobs_open_to_india(monkeypatch):
    jobs = [_job(1, "Dev", "Pune, India"), _job(2, "Dev", "London"), _job(3, "Dev", "Remote - US", remote=True),
            _job(4, "Dev", "Remote", remote=True), _job(5, "Dev", "Remote (APAC)", remote=True)]
    monkeypatch.setitem(catalog.CATALOG_FETCHERS, "greenhouse", lambda ident: jobs)
    monkeypatch.setattr(catalog, "known_boards", lambda: {("greenhouse", "big"): "Big"})
    assert [j.source_id for j in catalog._fetch("greenhouse", "big")] == ["co-1", "co-4", "co-5"]
    assert len(catalog._fetch("greenhouse", "other")) == 5  # every other board is kept whole, as before


def test_lever_keeps_every_place_of_a_job(monkeypatch):
    monkeypatch.setattr(sources, "_get", lambda url, **kw: Resp([
        {"id": "1", "text": "Dev", "hostedUrl": "https://x", "descriptionPlain": "d",
         "categories": {"location": "New York", "allLocations": ["New York", "Bangalore"]}}]))
    assert sources.fetch_lever("acme")[0].location == "New York; Bangalore"


def test_seed_runs_once(conn):
    n = catalog.ensure_seed(conn)
    # Every batch, once; a company in two batches is added once.
    assert n == len({(system, ident) for rows in catalog._seed_batches().values() for _name, system, ident in rows})
    conn.execute("DELETE FROM company_catalog")
    conn.commit()
    assert catalog.ensure_seed(conn) == 0  # an admin's removals stay removed


def test_admin_adds_and_manages_catalog(conn, monkeypatch):
    monkeypatch.setitem(sources.CATALOG_FETCHERS, "smartrecruiters",
                        lambda ident: [_job(1, "Backend Engineer", "Chennai, India", source="smartrecruiters")])
    monkeypatch.setitem(catalog.CATALOG_FETCHERS, "smartrecruiters", sources.CATALOG_FETCHERS["smartrecruiters"])
    admin = TestClient(api.app)
    assert admin.post("/api/auth/signup", json={"name": "Boss", "email": "boss@x.com", "password": "password123"}).status_code == 200
    r = admin.post("/api/admin/catalog", json={"url": "https://careers.smartrecruiters.com/Freshworks"})
    assert r.status_code == 200, r.text
    row = r.json()
    assert (row["system"], row["ident"], row["last_india_jobs"]) == ("smartrecruiters", "Freshworks", 1)
    assert admin.post("/api/admin/catalog", json={"url": "https://careers.smartrecruiters.com/Freshworks"}).status_code == 400
    assert admin.post("/api/admin/catalog", json={"url": "https://x.wd3.myworkdayjobs.com/y"}).status_code == 400
    assert admin.patch(f"/api/admin/catalog/{row['id']}", json={"active": False}).status_code == 200
    listed = {c["ident"]: c for c in admin.get("/api/admin/catalog").json()["companies"]}
    assert listed["Freshworks"]["active"] is False
    assert admin.delete(f"/api/admin/catalog/{row['id']}").status_code == 200
    user = TestClient(api.app)
    user.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    assert user.get("/api/admin/catalog").status_code == 403


@pytest.mark.parametrize("url", ["http://127.0.0.1/careers", "http://10.0.0.5/jobs", "http://169.254.169.254/latest/meta-data",
                                 "http://localhost:8000/api/admin"])
def test_careers_page_refuses_private_addresses(monkeypatch, url):
    """A careers URL is typed by a user: it must never reach the server's own network."""
    monkeypatch.setattr(sources, "_get", lambda *a, **k: pytest.fail("must not fetch a private address"))
    monkeypatch.setattr(sources, "_robots", lambda *a, **k: pytest.fail("must not fetch a private address"))
    with pytest.raises(ValueError):
        sources.fetch_careers_page(url)


def test_careers_page_redirect_to_private_address_is_refused(monkeypatch):
    class Hop:
        status_code, headers, text = 302, {"Location": "http://169.254.169.254/latest/meta-data"}, ""

    checked = []

    def check(u):
        checked.append(u)
        if "169.254" in u:
            raise ValueError("private")

    monkeypatch.setattr(sources, "_check_public", check)
    monkeypatch.setattr(sources, "_robots", lambda u: _robots_allowing())
    monkeypatch.setattr(sources, "_get", lambda *a, **k: Hop())
    with pytest.raises(ValueError):
        sources.fetch_careers_page("https://acme.com/careers")
    assert checked[-1].startswith("http://169.254")
