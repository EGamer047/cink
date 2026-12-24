import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet

from app.shortcuts import DEFAULTS, EXTRA_ACTIONS, complete_bindings, normalize_stroke, validate_bindings
from test_foundation import server


class ShortcutValidation(unittest.TestCase):
    def test_expanded_defaults_and_existing_preferences(self):
        self.assertEqual(validate_bindings(DEFAULTS), DEFAULTS)
        self.assertGreater(len(EXTRA_ACTIONS), 20)
        old = {"dashboard": "v k", "search": "Ctrl+K"}
        upgraded = complete_bindings(old)
        self.assertEqual(upgraded["dashboard"], "v k")
        self.assertEqual(upgraded["search"], "Ctrl+K")
        self.assertEqual(upgraded["sidebar"], DEFAULTS["sidebar"])
        self.assertEqual(validate_bindings(upgraded), upgraded)

    def test_normalization(self):
        result = validate_bindings({**DEFAULTS, "add_directory": "", "add_source": "",
                                    "search": "A+D", "shortcuts": "A+S"})
        self.assertEqual(result["search"], "A+D")
        self.assertEqual(result["shortcuts"], "A+S")
        self.assertEqual(validate_bindings({**DEFAULTS, "search": "Ctrl Shift O"})["search"], "Ctrl Shift o")
        self.assertEqual(validate_bindings(DEFAULTS), DEFAULTS)
        self.assertEqual(normalize_stroke("shift+control+k"), "Ctrl+Shift+K")
        self.assertEqual(normalize_stroke("shift+control+3"), "Ctrl+Shift+3")
        self.assertEqual(validate_bindings({**DEFAULTS, "search": "Ctrl+Shift+3"})["search"], "Ctrl+Shift+3")
        self.assertEqual(normalize_stroke(chr(92)), "Backslash")
        self.assertEqual(normalize_stroke("?"), "?")
        self.assertEqual(normalize_stroke("cmd+arrowleft"), "Meta+ArrowLeft")

    def test_form_bindings_require_modifiers(self):
        self.assertEqual(validate_bindings(DEFAULTS)["form_save"], "Alt+Shift+S")
        for binding in ("s", "Alt+S n"):
            with self.subTest(binding=binding), self.assertRaises(ValueError):
                validate_bindings({**DEFAULTS, "form_save": binding})
        self.assertEqual(validate_bindings({**DEFAULTS, "form_save": ""})["form_save"], "")

    def test_conflicts_and_invalid_input(self):
        for value in ("g d", "g", "Ctrl+Ctrl+K", "notakey", "a b c d", "Ctrl+"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_bindings({**DEFAULTS, "sync": value})
        with self.assertRaises(ValueError):
            validate_bindings({**DEFAULTS, "unknown": "x"})
        with self.assertRaises(ValueError):
            validate_bindings({"dashboard": "g d"})
        self.assertEqual(validate_bindings({**DEFAULTS, "sync": ""})["sync"], "")


class ShortcutPreferences(unittest.TestCase):
    def test_scoped_persistence_and_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            media = root / "media"
            media.mkdir()
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(),
                   "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                for role in ("general", "network"):
                    request("POST", "/api/users", json={"username": role, "role": role,
                            "password": "initial-password-123"}).raise_for_status()
                request("POST", "/api/auth/logout").raise_for_status()
                self.assertEqual(request("GET", "/api/preferences/shortcuts").status_code, 401)
                for role in ("general", "network"):
                    request("POST", "/api/auth/login", json={"username": role,
                            "password": "initial-password-123"}).raise_for_status()
                    request("POST", "/api/auth/password", json={"username": role, "current_password": "initial-password-123",
                            "password": "changed-password-123"}).raise_for_status()
                    self.assertEqual(request("GET", "/api/preferences/shortcuts").json()["shortcuts"], DEFAULTS)
                    custom = {**DEFAULTS, "dashboard": "Alt+D"}
                    result = request("PUT", "/api/preferences/shortcuts", json={"shortcuts": custom})
                    result.raise_for_status()
                    self.assertEqual(result.json()["shortcuts"], custom)
                    invalid = {**custom, "sync": "Alt+D"}
                    self.assertEqual(request("PUT", "/api/preferences/shortcuts",
                                             json={"shortcuts": invalid}).status_code, 400)
                    self.assertEqual(request("GET", "/api/preferences/shortcuts").json()["shortcuts"], custom)
                    if role == "general":
                        custom = {**DEFAULTS, "dashboard": "Alt+G"}
                        request("PUT", "/api/preferences/shortcuts", json={"shortcuts": custom}).raise_for_status()
                    request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "general",
                        "password": "changed-password-123"}).raise_for_status()
                self.assertEqual(request("GET", "/api/preferences/shortcuts").json()["shortcuts"]["dashboard"], "Alt+G")
