"""Parsers, time handling, repo detection and project hygiene."""
import ast
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

try:
    from .helpers import ROOT
except ImportError:
    from helpers import ROOT

from leverage_log import __version__, prompts, repo, timeutil


def source_files():
    for folder, _, names in os.walk(ROOT):
        if "__pycache__" in folder or "build" in folder.split(os.sep):
            continue
        for name in names:
            if name.endswith((".py", ".md", ".toml")):
                yield os.path.join(folder, name)


class ParserTests(unittest.TestCase):
    def test_speedup_accepts_plain_numbers_and_an_x(self):
        self.assertEqual(prompts.parse_speedup("2"), 2)
        self.assertEqual(prompts.parse_speedup("2x"), 2)
        self.assertEqual(prompts.parse_speedup(" 0.5 "), 0.5)
        self.assertEqual(prompts.parse_speedup("1.25X"), 1.25)

    def test_speedup_rejects_zero_negative_and_words(self):
        for bad in ("0", "-1", "fast", "", "nan", "inf", "x"):
            with self.assertRaises(ValueError, msg=bad):
                prompts.parse_speedup(bad)

    def test_counts_and_minutes(self):
        self.assertEqual(prompts.parse_count("3"), 3)
        self.assertEqual(prompts.parse_minutes("2.5"), 2.5)
        self.assertEqual(prompts.parse_minutes("0"), 0)
        for bad in ("-1", "1.5", "two"):
            with self.assertRaises(ValueError, msg=bad):
                prompts.parse_count(bad)
        with self.assertRaises(ValueError):
            prompts.parse_minutes("-3")

    def test_verification_lists(self):
        self.assertEqual(prompts.parse_verification("none"), [])
        self.assertEqual(
            prompts.parse_verification("Tests, ran,tests"), ["tests", "ran"])
        self.assertEqual(
            prompts.parse_verification("line-review"), ["line-review"])
        with self.assertRaises(ValueError):
            prompts.parse_verification("tests,vibes")

    def test_yes_no(self):
        self.assertIs(prompts.parse_yes_no("Yes"), True)
        self.assertIs(prompts.parse_yes_no("n"), False)
        with self.assertRaises(ValueError):
            prompts.parse_yes_no("maybe")


class InteractiveTests(unittest.TestCase):
    def test_git_bash_terminal_pipes_are_recognised(self):
        good = r"\msys-dd50a72ab4668b33-pty0-to-master"
        also = r"\cygwin-0123456789abcdef-pty12-from-master"
        self.assertTrue(prompts.is_pty_pipe_name(good))
        self.assertTrue(prompts.is_pty_pipe_name(also))

    def test_other_pipes_are_not_terminals(self):
        for name in (
            "", r"\msys-dd50a72ab4668b33-pty0", r"888ae32e00d56aa-pipe",
            r"\msys-xyz-pty0-to-master", r"\my-msys-1234-pty0-to-master",
        ):
            self.assertFalse(prompts.is_pty_pipe_name(name), name)

    def test_a_missing_stdin_is_not_interactive(self):
        with mock.patch.object(sys, "stdin", None):
            self.assertFalse(prompts.is_interactive())


class TimeTests(unittest.TestCase):
    def test_parse_accepts_z_offsets_dates_and_naive_times(self):
        self.assertEqual(
            timeutil.to_iso(timeutil.parse_iso("2026-11-29T09:00:00Z")),
            "2026-11-29T09:00:00Z")
        self.assertEqual(
            timeutil.to_iso(timeutil.parse_iso("2026-11-29T11:00:00+02:00")),
            "2026-11-29T09:00:00Z")
        self.assertEqual(
            timeutil.to_iso(timeutil.parse_iso("2026-11-29")),
            "2026-11-29T00:00:00Z")
        self.assertEqual(
            timeutil.to_iso(timeutil.parse_iso("2026-11-29 09:05")),
            "2026-11-29T09:05:00Z")

    def test_parse_rejects_nonsense(self):
        for bad in ("", "yesterday", "2026-13-01"):
            with self.assertRaises(ValueError, msg=bad):
                timeutil.parse_iso(bad)

    def test_utcnow_is_timezone_aware_utc(self):
        now = timeutil.utcnow()
        self.assertEqual(now.utcoffset().total_seconds(), 0)


class RepoTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("git"), "git is not installed")
    def test_repo_name_is_the_top_level_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            top = os.path.join(tmp, "my-project")
            os.makedirs(os.path.join(top, "src", "deep"))
            subprocess.run(["git", "init", "-q", top], check=True)
            self.assertEqual(repo.detect_repo(top), "my-project")
            self.assertEqual(
                repo.detect_repo(os.path.join(top, "src", "deep")),
                "my-project")

    @unittest.skipUnless(shutil.which("git"), "git is not installed")
    def test_outside_a_repository_gives_none(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {"GIT_CEILING_DIRECTORIES": os.path.dirname(tmp)}
            old = os.environ.get("GIT_CEILING_DIRECTORIES")
            os.environ.update(env)
            try:
                self.assertIsNone(repo.detect_repo(tmp))
            finally:
                if old is None:
                    os.environ.pop("GIT_CEILING_DIRECTORIES")
                else:
                    os.environ["GIT_CEILING_DIRECTORIES"] = old


class EntryPointTests(unittest.TestCase):
    def run_py(self, args):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        env = dict(os.environ, LEVERAGE_DIR=tmp)
        env.pop("PYTHONPATH", None)
        return subprocess.run(
            [sys.executable] + args, cwd=tmp, env=env,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            universal_newlines=True,
        )

    def test_shim_script_runs_without_installing(self):
        result = self.run_py([os.path.join(ROOT, "leverage.py"), "--help"])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("usage: leverage", result.stdout)

    def test_shim_script_end_to_end(self):
        script = os.path.join(ROOT, "leverage.py")
        result = self.run_py([script, "cost", "import", "x.json"])
        self.assertEqual(result.returncode, 1)
        self.assertIn("no such file: x.json", result.stderr)

    def test_module_entry_point(self):
        env_path = ROOT
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        env = dict(os.environ, LEVERAGE_DIR=tmp, PYTHONPATH=env_path)
        result = subprocess.run(
            [sys.executable, "-m", "leverage_log", "--version"], cwd=tmp,
            env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            universal_newlines=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "leverage " + __version__)


class HygieneTests(unittest.TestCase):
    def test_version_matches_pyproject(self):
        with open(os.path.join(ROOT, "pyproject.toml"), encoding="utf-8") as h:
            text = h.read()
        found = re.search(r'^version = "([^"]+)"', text, re.M)
        self.assertEqual(found.group(1), __version__)
        self.assertIn('leverage = "leverage_log.cli:main"', text)

    def test_python_3_9_syntax_only(self):
        checked = 0
        for path in source_files():
            if path.endswith(".py"):
                with open(path, encoding="utf-8") as handle:
                    ast.parse(handle.read(), path, feature_version=(3, 9))
                checked += 1
        self.assertGreater(checked, 8)

    def test_no_third_party_imports_in_the_package(self):
        allowed = set(sys.stdlib_module_names) \
            if hasattr(sys, "stdlib_module_names") else None
        package = os.path.join(ROOT, "leverage_log")
        for name in os.listdir(package):
            if not name.endswith(".py"):
                continue
            with open(os.path.join(package, name), encoding="utf-8") as h:
                tree = ast.parse(h.read())
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    roots = [a.name.split(".")[0] for a in node.names]
                elif isinstance(node, ast.ImportFrom) and not node.level:
                    roots = [node.module.split(".")[0]]
                else:
                    continue
                for root in roots:
                    self.assertTrue(
                        root == "leverage_log"
                        or allowed is None
                        or root in allowed, "%s imports %s" % (name, root))

    def test_no_emoji_or_odd_characters_and_no_long_lines(self):
        for path in source_files():
            with open(path, encoding="utf-8") as handle:
                for number, line in enumerate(handle, 1):
                    text = line.rstrip("\n")
                    for char in text:
                        self.assertLess(
                            ord(char), 0x2000,
                            "%s:%d has a non-text character" % (path, number))
                    if path.endswith(".py"):
                        self.assertLessEqual(
                            len(text), 100, "%s:%d is too long"
                            % (path, number))


if __name__ == "__main__":
    unittest.main()
