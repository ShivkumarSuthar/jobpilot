"""Admin-written HTML is shown to every visitor as-is: anything that can run code must be removed on save."""
import pytest

from agent.htmlsafe import sanitize


@pytest.mark.parametrize("bad", [
    '<script>alert(1)</script>',
    '<img src="x.png" onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="java\tscript:alert(1)">x</a>',
    '<a href=" JAVASCRIPT:alert(1)">x</a>',
    '<iframe src="https://evil.example/x"></iframe>',
    '<svg onload="alert(1)"><circle/></svg>',
    '<p style="background:url(javascript:alert(1))">x</p>',
    '<img src="data:image/svg+xml;base64,PHN2Zz4=">',
    '<form action="/x"><input name="p"></form>',
    '<!--[if IE]><script>alert(1)</script><![endif]-->',
    '<a href="//evil.example">x</a>',
    '<details open ontoggle="alert(1)">x</details>',
])
def test_code_is_removed(bad):
    out = sanitize(bad).lower()
    for needle in ("<script", "onerror", "onload", "ontoggle", "javascript", "evil.example", "<svg", "<form", "<input",
                   "svg+xml", "alert("):
        assert needle not in out, (bad, out)


def test_normal_article_formatting_is_kept():
    src = ('<h2 class="x">Title</h2><p>Text with <strong>bold</strong>, <a href="/guides">a link</a> and '
           '<a href="https://example.com" target="_blank">out</a>.</p><ul><li>one</li></ul>'
           '<img src="https://cdn.example.com/a.png" alt="A"><table><tr><td colspan="2">c</td></tr></table>'
           '<iframe src="https://www.youtube.com/embed/abc123" allowfullscreen></iframe>')
    out = sanitize(src)
    for keep in ('<h2 class="x">Title</h2>', "<strong>bold</strong>", '<a href="/guides">a link</a>',
                 'rel="noopener noreferrer"', "<li>one</li>", 'src="https://cdn.example.com/a.png"',
                 'colspan="2"', 'src="https://www.youtube.com/embed/abc123"'):
        assert keep in out, (keep, out)


def test_text_stays_escaped():
    assert sanitize("<p>5 &lt; 6 &amp; &lt;b&gt;</p>") == "<p>5 &lt; 6 &amp; &lt;b&gt;</p>"
