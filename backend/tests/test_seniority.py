"""Seniority filter (H3 of the 27 Nov launch audit). Cases from a real search of 26 Nov 2026."""
import pytest

from agent.config import default_config
from agent.prefilter import allowed_levels, prefilter, title_level, years_required
from agent.sources import Job

DESC = "We build with React, TypeScript, JavaScript, HTML, CSS, Git and REST APIs."


def cfg(years=3, **search):
    c = default_config("T")
    c["profile"]["experience_years"] = years
    c["search"].update(search)
    return c


def job(title, desc=DESC, location="Bengaluru, India"):
    return Job("greenhouse", title, title, "Acme", location, "u", desc)


@pytest.mark.parametrize("title,level", [
    ("Senior Frontend Developer", "senior"),
    ("Sr. React Developer", "senior"),
    ("React Sr Developer | Offshore |", "senior"),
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


@pytest.mark.parametrize("text,years", [
    ("You have 5+ years of experience building web apps.", 5),
    ("Experience: 3-5 years in React", 3),
    ("Minimum 4 yrs experience with Next.js", 4),
    ("2+ years of professional experience; 6+ years experience preferred", 6),
    ("We have been in business for 10 years.", None),
    ("No requirement mentioned.", None),
])
def test_years_required(text, years):
    assert years_required(text) == years


def test_levels_by_experience():
    assert allowed_levels(None) is None
    assert "senior" not in allowed_levels(3)
    assert "senior" in allowed_levels(6)


def test_senior_title_hidden_at_3_years():
    assert prefilter([job("Senior Frontend Developer")], cfg(3)) == []


def test_senior_title_shown_at_6_years():
    assert len(prefilter([job("Senior Frontend Developer")], cfg(6))) == 1


def test_too_many_years_in_description_hidden():
    assert prefilter([job("Frontend Engineer", DESC + " You bring 7+ years of experience.")], cfg(3)) == []


def test_one_year_of_slack():
    assert len(prefilter([job("Frontend Engineer", DESC + " 4+ years of experience required.")], cfg(3))) == 1


def test_unknown_experience_hides_nothing():
    assert len(prefilter([job("Senior Frontend Developer")], cfg(None))) == 1


def test_can_be_switched_off():
    assert len(prefilter([job("Senior Frontend Developer")], cfg(3, seniority_filter=False))) == 1


def test_option_defaults_on_for_old_settings():
    from agent.config import fill_defaults

    assert fill_defaults({"search": {}})["search"]["seniority_filter"] is True
