"""Answer parsing and interactive questions.

Every parser raises ValueError with a message fit to show the user.
Questions are only asked on a terminal; scripts pass flags instead.
"""
from __future__ import annotations

import math
import re
import sys
from typing import Callable, List, Sequence, TypeVar

from .errors import UsageError

T = TypeVar("T")

TIERS = ("low", "medium", "high")
MODES = ("hand", "assisted", "delegated")
SEVERITIES = ("low", "medium", "high")
VERIFICATION = ("types", "tests", "ran", "line-review")
ACTIVITIES = (
    "feature", "bugfix", "refactor", "review", "config", "agent-build",
    "other",
)
OUTCOMES = ("merged", "abandoned")


# Git Bash (mintty) gives a native Windows program a named pipe instead of a
# console. The pipe is named like \msys-<16 hex>-pty0-to-master.
_PTY_PIPE = re.compile(
    r"^\\(?:cygwin|msys)-[0-9a-f]{16}-pty\d+-(?:to|from)-master$"
)


def is_pty_pipe_name(name: str) -> bool:
    """True for the pipe names that Git Bash terminals hand to programs."""
    return bool(_PTY_PIPE.match(name))


def _windows_handle(stream):
    """The Win32 handle behind a stream, or None if it has none."""
    try:
        import msvcrt

        return msvcrt.get_osfhandle(stream.fileno())
    except (ImportError, AttributeError, ValueError, OSError):
        return None


def _is_windows_console(handle) -> bool:
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetConsoleMode.argtypes = [
        wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD),
    ]
    kernel32.GetConsoleMode.restype = wintypes.BOOL
    mode = wintypes.DWORD()
    return bool(kernel32.GetConsoleMode(handle, ctypes.byref(mode)))


def _windows_pipe_name(handle) -> str:
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetFileType.argtypes = [wintypes.HANDLE]
    kernel32.GetFileType.restype = wintypes.DWORD
    if kernel32.GetFileType(handle) != 3:  # FILE_TYPE_PIPE
        return ""
    kernel32.GetFileInformationByHandleEx.argtypes = [
        wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD,
    ]
    kernel32.GetFileInformationByHandleEx.restype = wintypes.BOOL
    size = 4 + 2 * 520
    buffer = ctypes.create_string_buffer(size)
    if not kernel32.GetFileInformationByHandleEx(handle, 2, buffer, size):
        return ""  # 2 is FileNameInfo
    length = int.from_bytes(buffer.raw[:4], "little")
    return buffer.raw[4:4 + length].decode("utf-16-le", "replace")


def is_interactive() -> bool:
    """True when a person can answer questions on stdin.

    A terminal counts. On Windows two cases need a closer look: a redirect
    from NUL claims to be a terminal but is not, and a Git Bash window
    gives Python a pipe even though a person is typing. Tests patch
    sys.stdin.
    """
    try:
        if not sys.stdin:
            return False
        if sys.platform != "win32":
            return sys.stdin.isatty()
        handle = _windows_handle(sys.stdin)
        if handle is None:
            return sys.stdin.isatty()  # a stand-in, not a real handle
        if sys.stdin.isatty():
            return _is_windows_console(handle)
        return is_pty_pipe_name(_windows_pipe_name(handle))
    except (AttributeError, ValueError, OSError):
        return False


def _number(text: str) -> float:
    try:
        value = float(text)
    except ValueError:
        raise ValueError("expected a number, got %r" % text)
    if not math.isfinite(value):
        raise ValueError("expected a finite number, got %r" % text)
    return value


def tidy(value: float) -> float:
    """20.0 becomes 20, so whole numbers stay whole in the file."""
    return int(value) if float(value).is_integer() else value


def parse_speedup(text: str) -> float:
    cleaned = text.strip()
    if cleaned[-1:] in ("x", "X"):
        cleaned = cleaned[:-1]
    try:
        value = _number(cleaned)
    except ValueError:
        raise ValueError(
            "expected a positive number such as 2, 2x or 0.5, got %r" % text
        )
    if value <= 0:
        raise ValueError("the speedup must be above zero, got %r" % text)
    return tidy(value)


def parse_estimate(text: str) -> float:
    value = _number(text.strip())
    if value <= 0:
        raise ValueError("the estimate must be above zero minutes")
    return tidy(value)


def parse_minutes(text: str) -> float:
    value = _number(text.strip())
    if value < 0:
        raise ValueError("minutes cannot be negative")
    return tidy(value)


def parse_count(text: str) -> int:
    try:
        value = int(text.strip())
    except ValueError:
        raise ValueError("expected a whole number, got %r" % text)
    if value < 0:
        raise ValueError("the count cannot be negative")
    return value


def parse_choice(choices: Sequence[str], label: str) -> Callable[[str], str]:
    def parse(text: str) -> str:
        value = text.strip().lower()
        if value not in choices:
            raise ValueError(
                "%s must be one of %s" % (label, ", ".join(choices))
            )
        return value

    return parse


def parse_verification(text: str) -> List[str]:
    cleaned = text.strip().lower()
    if cleaned in ("", "none"):
        return []
    found: List[str] = []
    for part in cleaned.split(","):
        item = part.strip()
        if item not in VERIFICATION:
            raise ValueError(
                "unknown verification %r; use %s, or none"
                % (item, ", ".join(VERIFICATION))
            )
        if item not in found:
            found.append(item)
    return found


def parse_yes_no(text: str) -> bool:
    value = text.strip().lower()
    if value in ("yes", "y"):
        return True
    if value in ("no", "n"):
        return False
    raise ValueError("please answer yes or no")


def parse_text(text: str) -> str:
    if not text.strip():
        raise ValueError("this cannot be empty")
    return text.strip()


def ask(question: str, parse: Callable[[str], T]) -> T:
    """Ask until the answer parses. End of input is a usage error."""
    while True:
        sys.stdout.write(question + " ")
        sys.stdout.flush()
        line = sys.stdin.readline()
        if line == "":
            sys.stdout.write("\n")
            raise UsageError(
                "input ended before this was answered: %s" % question
            )
        try:
            return parse(line.strip())
        except ValueError as err:
            print("  %s" % err)
