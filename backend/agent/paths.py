"""All file locations, relative to the backend/ folder (works from any cwd)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
# APPLYALTER_DATA_DIR (or the older JOBPILOT_DATA_DIR) lets a deployment or a test run keep the database elsewhere.
DATA_DIR = Path(os.getenv("APPLYALTER_DATA_DIR") or os.getenv("JOBPILOT_DATA_DIR") or BASE_DIR / "data")
