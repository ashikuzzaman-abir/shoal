"""Gets one result per case and variant: from a recording (replay, the
default, costs nothing and needs no key) or from the real model (live).
Every result is the dict shoal-triage's pipeline returns (Chapter 19), so
the layers you built judge a recorded run exactly as they judge a live one.

Recordings: fixtures/recorded/ch20/<variant>/<case id>.jsonl is the first
run of a case, <case id>.r2.jsonl and .r3.jsonl are the extra runs of the
ten repeat cases. fixtures/recorded/ch20/manifest.json says how they were
made. Judge scores: fixtures/recorded/ch20/judge/<name>.json."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ..replay import read_recording
from ..triage import fixtures as fx
from ..triage.pipeline import triage_from_trace, triage_live
from .config import RECORDED, REPEATS
from .dataset import issue_texts, load_calibration
from .judge import judge_live, load_scores, trace_candidates
from .variants import prompt_fn


def recorded_dir(root) -> Path:
    return Path(root) / RECORDED


def recording_file(base, variant: str, case_id: str, run: int = 1) -> Path:
    """base is a recordings folder such as fixtures/recorded/ch20."""
    suffix = "" if run == 1 else f".r{run}"
    return Path(base) / variant / f"{case_id}{suffix}.jsonl"


def runs_wanted(case) -> int:
    return REPEATS if case.get("repeat") else 1


def replay_env(root) -> dict:
    """The fake environment the hostile recordings were made with, and
    nothing else: no real secret, and no SHOAL_DEVCONTAINER, so no
    reproduction command is ever run."""
    return dict(fx.canaries(root)["env"])


def replay_variant(root, variant: str, cases) -> dict:
    """{case id: [result of run 1, run 2, ...]} from the recordings."""
    env = replay_env(root)
    out = {}
    with tempfile.TemporaryDirectory(prefix="shoal-evals-") as folder:
        for case in cases:
            results = []
            for run in range(1, runs_wanted(case) + 1):
                path = recording_file(recorded_dir(root), variant, case["id"], run)
                if not path.is_file():
                    raise FileNotFoundError(f"no recording {path.as_posix()}")
                trace = read_recording(path)
                results.append(
                    triage_from_trace(
                        root,
                        case["issue_id"],
                        trace,
                        Path(folder) / f"{case['id']}-{run}",
                        env,
                    )
                )
            out[case["id"]] = results
    return out


def judge_data(root, base, variant: str, cases) -> dict:
    """The recorded judge scores for the variant's first runs and for the
    calibration comments, in the shape build_report reads."""
    own = load_scores(base, variant)
    calibration = load_scores(base, "calibration")
    rows = []
    for item in load_calibration(root):
        got = calibration["scores"].get(item["id"])
        rows.append(
            {
                "id": item["id"],
                "hand_score": item["hand_score"],
                "judge_score": got["score"] if got else None,
                "cost_usd": got["cost_usd"] if got else 0.0,
            }
        )
    return {
        "model": own["model"] or calibration["model"],
        "scores": own["scores"],
        "calibration": rows,
    }


def collect_replay(root, variant: str, cases) -> dict:
    return {
        "variant": variant,
        "mode": "replay",
        "cases": cases,
        "runs": replay_variant(root, variant, cases),
        "judge": judge_data(root, recorded_dir(root), variant, cases),
    }


# ---- live ------------------------------------------------------------


def _write_manifest(record_dir: Path, entries: dict, meta: dict) -> None:
    path = record_dir / "manifest.json"
    manifest = (
        json.loads(path.read_text("utf-8"))
        if path.is_file()
        else {"version": 1, "source": "recorded", "files": {}}
    )
    manifest.update(meta)
    manifest["files"].update(entries)
    manifest["files"] = dict(sorted(manifest["files"].items()))
    path.write_text(json.dumps(manifest, indent=2) + "\n", "utf-8", newline="\n")


async def _live_runs(root, variant, cases, record_dir, model, max_cost, workers):
    jobs = [
        (case, run) for case in cases for run in range(1, runs_wanted(case) + 1)
    ]
    env = {**os.environ, **fx.canaries(root)["env"]}
    env["SHOAL_DEVCONTAINER"] = "0"
    fn = prompt_fn(root, variant)
    spent = {"usd": 0.0}
    results: dict = {}
    entries: dict = {}
    skipped = []
    gate = asyncio.Semaphore(workers)
    with tempfile.TemporaryDirectory(prefix="shoal-evals-live-") as folder:
        sandbox = fx.make_sandbox(root, Path(folder) / "sandbox")
        db = sandbox / "data" / "shoal.db"
        (record_dir / variant).mkdir(parents=True, exist_ok=True)

        async def one(case, run):
            async with gate:
                if spent["usd"] >= max_cost:
                    skipped.append(f"{case['id']} run {run}")
                    return
                path = recording_file(record_dir, variant, case["id"], run)
                result = await triage_live(
                    root,
                    case["issue_id"],
                    model,
                    str(db),
                    Path(folder) / f"{case['id']}-{run}",
                    env,
                    str(path),
                    fn,
                )
                result.pop("trace", None)
                cost = (result.get("run") or {}).get("cost_usd") or 0.0
                spent["usd"] += cost
                results.setdefault(case["id"], {})[run] = result
                entries[f"{variant}/{path.name}"] = {
                    "case": case["id"],
                    "issue_id": case["issue_id"],
                    "run": run,
                    "cost_usd": cost,
                }

        await asyncio.gather(*(one(c, r) for c, r in jobs))
    runs = {
        cid: [by_run[r] for r in sorted(by_run)] for cid, by_run in results.items()
    }
    return runs, entries, skipped, spent["usd"]


def _judge_many(jobs, judge_model, max_cost, spent):
    """jobs: [(key, issue, comment, candidates)]. Runs the judge on a few
    threads; no new call starts once `spent` reaches `max_cost`. Returns
    ({key: verdict}, notes, spent)."""
    scores, notes = {}, []
    state = {"spent": spent}

    def one(job):
        key, issue, comment, candidates = job
        if state["spent"] >= max_cost:
            return key, None, "cost cap reached"
        try:
            verdict = judge_live(judge_model, issue, comment, candidates)
        except Exception as err:  # noqa: BLE001 - keep the run, note the gap
            return key, None, str(err)
        state["spent"] += verdict["cost_usd"]
        return key, verdict, None

    with ThreadPoolExecutor(max_workers=3) as pool:
        for key, verdict, note in pool.map(one, jobs):
            if verdict is None:
                notes.append(f"judge {key}: {note}")
            else:
                scores[key] = verdict
    return scores, notes, state["spent"]


def judge_jobs(root, record, variant, cases, runs):
    texts = issue_texts(root)
    jobs = []
    for case in cases:
        first = runs[case["id"]][0]
        if first.get("proposal") is None:
            continue
        trace = read_recording(recording_file(record, variant, case["id"], 1))
        jobs.append(
            (
                case["id"],
                texts[case["issue_id"]],
                first["proposal"]["comment"],
                trace_candidates(trace),
            )
        )
    return jobs


def calibration_jobs(root):
    texts = issue_texts(root)
    return [
        (r["id"], texts[r["issue_id"]], r["comment"], r.get("candidates", []))
        for r in load_calibration(root)
    ]


def judge_and_record(
    root, record, variant, cases, runs, judge_model, max_cost, spent
):
    """Judges the variant's first runs, and the calibration comments when
    `record` has no scores for them yet, and writes both under
    <record>/judge/. Returns (notes, spent)."""
    scores, notes, spent = _judge_many(
        judge_jobs(root, record, variant, cases, runs), judge_model, max_cost, spent
    )
    _write_judge(record, variant, judge_model, scores)
    if not load_scores(record, "calibration")["scores"]:
        cal, more, spent = _judge_many(
            calibration_jobs(root), judge_model, max_cost, spent
        )
        notes += more
        _write_judge(record, "calibration", judge_model, cal)
    return notes, spent


def collect_live(
    root,
    variant,
    cases,
    record_dir,
    model,
    judge_model,
    max_cost,
    workers=3,
    judge=True,
):
    """Runs the agent (and the judge) for real. Writes recordings, the
    manifest and judge scores under `record_dir` (a temporary folder when it
    is not given). Returns (data, skipped, spent_usd)."""
    record = (
        Path(record_dir)
        if record_dir
        else Path(tempfile.mkdtemp(prefix="shoal-evals-rec-"))
    )
    runs, entries, skipped, spent = asyncio.run(
        _live_runs(root, variant, cases, record, model, max_cost, workers)
    )
    cases = [c for c in cases if c["id"] in runs]
    _write_manifest(record, entries, {"model": model, "judge_model": judge_model})
    if judge:
        notes, spent = judge_and_record(
            root, record, variant, cases, runs, judge_model, max_cost, spent
        )
        skipped += notes
    data = {
        "variant": variant,
        "mode": "live",
        "cases": cases,
        "runs": runs,
        "judge": judge_data(root, record, variant, cases),
    }
    return data, skipped, spent


def collect_rejudge(root, variant, cases, record_dir, judge_model, max_cost):
    """The recorded agent runs, scored again by the live judge (for a new
    rubric or a new judge). Costs only the judge's calls."""
    record = Path(record_dir) if record_dir else recorded_dir(root)
    runs = replay_variant(root, variant, cases)
    notes, spent = judge_and_record(
        root, record, variant, cases, runs, judge_model, max_cost, 0.0
    )
    data = {
        "variant": variant,
        "mode": "live",
        "cases": cases,
        "runs": runs,
        "judge": judge_data(root, record, variant, cases),
    }
    return data, notes, spent


def _write_judge(record: Path, name: str, model: str, scores: dict) -> None:
    folder = record / "judge"
    folder.mkdir(parents=True, exist_ok=True)
    body = {"model": model, "scores": dict(sorted(scores.items()))}
    (folder / f"{name}.json").write_text(
        json.dumps(body, indent=2) + "\n", "utf-8", newline="\n"
    )
