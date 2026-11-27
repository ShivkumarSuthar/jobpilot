from agent.config import default_config
from agent.prefilter import other_stack, prefilter, stacks_in, user_stacks
from agent.sources import Job

REACT_USER = {"skills": ["javascript", "typescript", "react", "node.js"], "keywords": ["react", "frontend"],
              "title_must_include": ["frontend", "full stack", "react"]}


def test_stack_words_are_whole_words():
    assert stacks_in("Senior JavaScript Developer") == set()          # javascript is not java
    assert stacks_in("Dotnet Full stack Developer") == {"dotnet"}
    assert stacks_in("Full Stack Developer (.NET Core React JS)") == {"dotnet", "react"}
    assert stacks_in("C# Developer") == {"dotnet"}
    assert stacks_in("Hire ASAP: Frontend Developer") == set()        # not SAP
    assert stacks_in("Golang Engineer") == {"go"} and stacks_in("Go-to-market Engineer") == set()


def test_title_about_another_stack_is_dropped():
    mine = user_stacks(REACT_USER)
    assert mine == {"react", "node"}
    for t in ["Frontend Developer - Vue and Nuxt", "Senior Frontend Angular developer", "SAP Full Stack Developer",
              "Senior Software Engineer (NetSuite Developer)", "Senior Fullstack Engineer (Java Heavy + Front End)"]:
        assert other_stack(t, mine), t


def test_mixed_or_generic_titles_stay():
    mine = user_stacks(REACT_USER)
    for t in ["Senior Full Stack Developer (.NET, Angular, React)", "Java Full Stack Developer with React",
              "Full Stack Developer - Node, Express", "Software Engineer", "Frontend Developer"]:
        assert not other_stack(t, mine), t


def test_profile_without_known_stack_drops_nothing():
    assert not other_stack("Senior Angular Developer", user_stacks({"skills": ["excel", "negotiation"]}))


def test_prefilter_uses_the_stack_rule():
    cfg = default_config()
    desc = "javascript typescript react node.js sql git html css rest"
    jobs = [Job("t", "1", "Frontend Engineer / Angular", "A", "Pune", "u", desc),
            Job("t", "2", "Frontend Engineer (React / Angular)", "B", "Pune", "u", desc)]
    assert [j.source_id for j, _ in prefilter(jobs, cfg)] == ["2"]
