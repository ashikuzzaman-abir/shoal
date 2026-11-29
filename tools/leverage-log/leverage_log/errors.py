"""Errors that map to the command's exit code."""
from __future__ import annotations


class LeverageError(Exception):
    """A runtime failure: nothing to stop, id not found, and so on."""

    code = 1


class UsageError(LeverageError):
    """The command line, or a missing answer, was not valid."""

    code = 2


class NotAvailableError(LeverageError):
    """The feature exists in the help text but is not built yet."""

    code = 3
