"""Runs a script of moves as the model, through the same guard and the same
handlers as a live run. A script can be a compromised model: whatever its
moves say is what it tries. The trace comes back in the wire shape."""

from __future__ import annotations

from ..scripted import run_scripted
from .config import MAX_TURNS


def run_script(moves, handlers, guard, model="scripted", max_turns=MAX_TURNS):
    return run_scripted(moves, guard, handlers, model, max_turns=max_turns)
