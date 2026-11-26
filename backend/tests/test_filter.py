"""Phase 1 filter quality: seniority, role type, duplicates. Cases come from a real search audit."""
import pytest

from agent.config import default_config
from agent.prefilter import (
    allowed_levels,
    norm_company,
    run_filter,
    signature,
    title_level,
    years_required,
)
from agent.sources import Job

DESC = "We use React, Next.js, TypeScript, Redux and Tailwind with REST APIs and Git."


def cfg(years=3, **search):
    c = default_config("T")
    c["profile"]["experience_years"] = years
    c["search"].update(search)
    return c


def job(title, company="Acme", desc=DESC, location="Bengaluru, India", source="greenhouse", sid="1", remote=False):
    return Job(source, sid, title, company, location, "u", desc, remote=remote)


# ------------------------------------------------------------------ seniority
@pytest.mark.parametrize("title,level", [
    ("Senior Frontend Developer", "senior"),
    ("Sr. React Developer", "senior"),
    ("React Sr Developer | Offshore", "senior"),
    ("SDE3 - Frontend", "senior"),
    ("Software Engineer III", "senior"),
    ("Staff Frontend Engineer", "staff"),
    ("Software Engineer II", "mid"),
    ("SDE2 - Full Stack", "mid"),
    ("Junior React Developer", "junior"),
    ("Associate Software Engineer", "junior"),
    ("Software Engineer I", "junior"),
    ("Frontend Engineer", None),
    ("React (Next JS) Developer_Offshore", None),
])
def test_title_level(title, level):
    assert title_level(title) == level


def test_allowed_levels():
    assert allowed_levels(None) is None
    assert "senior" not in allowed_levels(3)
    assert "senior" in allowed_levels(6)


@pytest.mark.parametrize("text,years", [
    ("You have 5+ years of experience building web apps.", 5),
    ("Experience: 3-5 years in React", 3),
    ("Minimum 4 yrs experience with Next.js", 4),
    ("2+ years of professional experience; 6+ years experience preferred", 6),
    ("We have been in business for 10 years.", None),   # not about experience
    ("No requirement mentioned.", None),
])
def test_years_required(text, years):
    assert years_required(text) == years


def test_senior_title_dropped_for_3_years():
    rep = run_filter([job("Senior Frontend Developer")], cfg(3))
    assert rep.kept == [] and rep.rejected["too senior"] == 1


def test_senior_title_kept_for_6_years():
    assert len(run_filter([job("Senior Frontend Developer")], cfg(6)).kept) == 1


def test_years_in_description_dropped():
    j = job("Frontend Engineer", desc=DESC + " You bring 7+ years of experience.")
    assert run_filter([j], cfg(3)).rejected["too senior"] == 1


def test_one_year_tolerance():
    j = job("Frontend Engineer", desc=DESC + " 4+ years of experience required.")
    assert len(run_filter([j], cfg(3)).kept) == 1


def test_unknown_experience_keeps_everything():
    assert len(run_filter([job("Senior Frontend Developer")], cfg(None)).kept) == 1


def test_seniority_filter_can_be_turned_off():
    assert len(run_filter([job("Senior Frontend Developer")], cfg(3, seniority_filter=False)).kept) == 1


# ------------------------------------------------------------------ role type
def test_react_native_dropped_for_web_profile():
    rep = run_filter([job("React Native Developer", desc=DESC + " react native mobile apps")], cfg(3))
    assert rep.rejected["mobile roles"] == 1


def test_react_native_kept_when_you_want_mobile():
    c = cfg(3)
    c["search"]["skills"].append("react native")
    assert len(run_filter([job("React Native Developer", desc=DESC + " react native")], c).kept) == 1


def test_generic_title_needs_more_skills():
    # "Software Engineer, Product" with only 2 of your skills -> not enough for a generic title
    weak = job("Software Engineer, Product", desc="Python and Go services. Some React and Git.")
    strong = job("Software Engineer, Product", sid="2", company="Other", desc=DESC)
    rep = run_filter([weak, strong], cfg(3))
    assert [j.source_id for j, _ in rep.kept] == ["2"]
    assert rep.rejected["too few of your skills"] == 1


# ------------------------------------------------------------------ duplicates
def test_company_normalisation():
    assert norm_company("Photon Interactive") == norm_company("Photon") == "photon"
    assert norm_company("Marktine Technology Solutions Pvt Ltd") == "marktine"
    assert norm_company("Photon Interactive UK Limited") == "photon"   # real case from Himalayas


def test_title_underscore_and_pipe_tags():
    assert signature("React (Next JS) Developer_Offshore", "Photon Interactive UK Limited") == \
        signature("React Developer | Offshore", "Photon")


def test_cross_board_duplicates_kept_once():
    a = job("React (Next JS) Developer_Offshore", company="Photon Interactive", source="himalayas", sid="a",
            location="India", remote=True)
    b = job("React (Next JS) Developer_Offshore", company="Photon", source="himalayas", sid="b",
            location="India", remote=True)
    rep = run_filter([a, b], cfg(3))
    assert len(rep.kept) == 1 and rep.rejected["duplicates"] == 1


def test_company_board_preferred_over_aggregator():
    agg = job("Frontend Engineer", company="Okta Inc", source="jsearch", sid="x")
    direct = job("Frontend Engineer", company="okta", source="greenhouse", sid="y")
    kept = run_filter([agg, direct], cfg(3)).kept
    assert [j.source for j, _ in kept] == ["greenhouse"]


def test_already_saved_job_not_added_again():
    seen = {signature("Frontend Engineer", "Okta")}
    assert run_filter([job("Frontend Engineer", company="okta")], cfg(3), seen).rejected["duplicates"] == 1


def test_remote_location_tag_ignored_for_duplicates():
    assert signature("Senior React Native Engineer (Remote - India)", "AssetIntel") == \
        signature("Senior React Native Engineer", "AssetIntel")
