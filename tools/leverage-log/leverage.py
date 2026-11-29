"""Run the Leverage Log without installing it.

    python tools/leverage-log/leverage.py --help
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from leverage_log.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
