"""Auto apply: the user's found jobs in the best order, each one made ready (score, resume, cover letter), the form on the
company's own site filled in, proof of what was sent, and follow-ups. The user presses every Apply, Next and Submit.

routes.py + routes_work.py = the API (/api/ar/*), rank.py = the order, items.py = the steps, followups.py = the worker
(run by the scheduler), store.py = the ar_* tables. The AI work itself goes through the app's normal job APIs, called by
the extension (frontend/extension/ready/). Off until Admin -> Settings -> "Auto apply" is on; admins can always use it.
LinkedIn is left out on purpose: its rules forbid tools that read its pages or fill its forms."""
