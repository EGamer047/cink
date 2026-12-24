"""Validation and defaults for per-account keyboard shortcuts."""
import json
from pathlib import Path

DEFAULTS = {
    "dashboard": "g d",
    "sync": "g o",
    "directories": "g r",
    "sources": "g s",
    "files": "g f",
    "settings": "g ,",
    "users": "g u",
    "search": "v k",
    "shortcuts": "?",
    "sidebar": "v s",
    "new_job": "n",
    "refresh": "r",
    "upload": "u",
    "new_folder": "f",
}

EXTRA_ACTIONS = json.loads(Path(__file__).with_name("shortcut-actions.json").read_text(encoding="utf-8"))
DEFAULTS.update({action["id"]: action["binding"] for action in EXTRA_ACTIONS})


def complete_bindings(saved):
    """Add new actions without replacing a user's existing bindings."""
    if not isinstance(saved, dict):
        return dict(DEFAULTS)
    result = {key: value for key, value in saved.items() if key in DEFAULTS and isinstance(value, str)}
    for key, value in DEFAULTS.items():
        if key in result:
            continue
        candidate = value.split()
        conflict = any(
            other and (candidate[:min(len(candidate), len(other.split()))] ==
                       other.split()[:min(len(candidate), len(other.split()))])
            for other in result.values()
        )
        result[key] = "" if conflict else value
    return result

MODIFIERS = ("Ctrl", "Alt", "Shift", "Meta")
NAMED_KEYS = (
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape",
    "Space", "Tab", "Backspace", "Delete", "Home", "End", "PageUp",
    "PageDown", "Backslash", "Plus", *(f"F{i}" for i in range(1, 13)),
)
PUNCTUATION = ",./;'-=[]`\\?"
KEY_NAMES = {key.lower(): key for key in NAMED_KEYS}
MODIFIER_NAMES = {key.lower(): key for key in MODIFIERS}
MODIFIER_NAMES.update({"control": "Ctrl", "cmd": "Meta", "command": "Meta", "option": "Alt"})


def normalize_stroke(stroke: str) -> str:
    if stroke.lower() in MODIFIER_NAMES:
        return MODIFIER_NAMES[stroke.lower()]
    parts = stroke.split("+")
    if not parts or any(not part for part in parts):
        raise ValueError("Use Plus for the + key.")
    key = parts[-1]
    modifiers = []
    for part in parts[:-1]:
        modifier = MODIFIER_NAMES.get(part.lower())
        if not modifier and len(part) == 1 and part.isascii() and part.isalnum() and part not in modifiers:
            modifiers.append(part.upper())
            continue
        if not modifier or modifier in modifiers:
            raise ValueError("Invalid or repeated modifier.")
        modifiers.append(modifier)
    if len(key) == 1 and key.isascii() and key.isalnum():
        key = key.upper() if modifiers else key.lower()
    elif key in PUNCTUATION and len(key) == 1:
        key = "Backslash" if key == "\\" else key
    elif key.lower() in KEY_NAMES:
        key = KEY_NAMES[key.lower()]
    else:
        raise ValueError("Unsupported shortcut key.")
    return "+".join([*(mod for mod in MODIFIERS if mod in modifiers),
                     *(mod for mod in modifiers if mod not in MODIFIERS), key])


def validate_bindings(bindings: dict[str, str]) -> dict[str, str]:
    if set(bindings) != set(DEFAULTS):
        raise ValueError("Provide exactly the supported shortcut actions.")
    result = {}
    occupied = {}
    for action in DEFAULTS:
        value = bindings[action].strip()
        if not value:
            result[action] = ""
            continue
        strokes = value.split()
        if len(strokes) > 3:
            raise ValueError(f"{action}: use at most three keystrokes.")
        try:
            normalized = tuple(normalize_stroke(stroke) for stroke in strokes)
        except ValueError as exc:
            raise ValueError(f"{action}: {exc}") from None
        if action.startswith("form_") and not all("+" in stroke or stroke in MODIFIERS for stroke in normalized[:-1]):
            raise ValueError(f"{action}: start form shortcuts with a modifier.")
        if action.startswith("form_") and len(normalized) > 1 and "+" not in normalized[-1] and normalized[-1] not in MODIFIERS and normalized[-2] not in MODIFIERS:
            raise ValueError(f"{action}: use a modifier with form shortcuts.")
        if action.startswith("form_") and len(normalized) == 1 and "+" not in normalized[0] and normalized[0] not in MODIFIERS:
            raise ValueError(f"{action}: use a modifier with form shortcuts.")
        def equivalent(keys):
            return "+".join(key.upper() if len(key) == 1 else key for key in keys)
        for other, existing in occupied.items():
            length = min(len(normalized), len(existing))
            if normalized[:length] == existing[:length] or equivalent(normalized) == equivalent(existing):
                raise ValueError(f"{action} conflicts with {other}.")
        occupied[action] = normalized
        result[action] = " ".join(normalized)
    return result
