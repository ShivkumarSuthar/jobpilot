"""Keep tests away from the real database and secret: point the app at a temp data dir
before any agent module is imported."""
import os
import tempfile

os.environ["JOBPILOT_DATA_DIR"] = tempfile.mkdtemp(prefix="jobpilot-test-")
