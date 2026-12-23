"""Start a fresh, loopback-only Cink instance for interactive security QA.

Usage: python scripts/run_ui_qa_instance.py <new-directory> <port>
Stop with Ctrl+C. The directory must not already exist.
"""
import os
import subprocess
import sys
from pathlib import Path

from cryptography.fernet import Fernet

root = Path(sys.argv[1]).resolve()
port = int(sys.argv[2])
root.mkdir(parents=True, exist_ok=False)
for name in ('media', 'downloads', 'data'):
    (root / name).mkdir()
key = root / 'credential_key'
key.write_bytes(Fernet.generate_key())
env = os.environ.copy()
env.pop('CREDENTIAL_KEY', None)
env.pop('CINK_CA_BUNDLE', None)
env.pop('CINK_KNOWN_HOSTS', None)
env.update(APP_DATA_DIR=str(root / 'data'), CREDENTIAL_KEY_FILE=str(key),
           SYNC_MOUNTS=','.join(str(root / n) for n in ('media', 'downloads')))
raise SystemExit(subprocess.call([sys.executable, '-m', 'uvicorn', 'app.main:app',
                                  '--host', '127.0.0.1', '--port', str(port)], env=env))
