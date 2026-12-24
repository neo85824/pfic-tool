import os
import sys
import tempfile

# Never let a test run touch the developer's pfic_tool_dev.db: the app seeds and
# writes on startup. Set before anything imports api.db.models. An explicit
# TEST_DATABASE_URL (CI uses Postgres) wins.
_tmp = tempfile.TemporaryDirectory(prefix="pfic-tests-", ignore_cleanup_errors=True)
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{_tmp.name}/test.db"

# Ensure backend/ is on the path so `pfic_engine` imports resolve
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
