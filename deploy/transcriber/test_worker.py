"""Run: python3 -m unittest deploy/transcriber/test_worker.py (no Whisper needed)."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["CALL_TRANSCRIBE_SPOOL_DIR"] = tempfile.mkdtemp()
import worker  # noqa: E402


class PureHelpers(unittest.TestCase):
    def test_night_window_wraps_midnight(self):
        self.assertTrue(worker.is_night(23, "22-7"))
        self.assertTrue(worker.is_night(3, "22-7"))
        self.assertFalse(worker.is_night(7, "22-7"))
        self.assertFalse(worker.is_night(14, "22-7"))
        self.assertFalse(worker.is_night(14, "bad"))

    def test_long_calls_wait_for_night(self):
        self.assertTrue(worker.job_is_eligible(120, 14, 600, "22-7", True))
        self.assertFalse(worker.job_is_eligible(900, 14, 600, "22-7", True))
        self.assertTrue(worker.job_is_eligible(900, 23, 600, "22-7", True))
        self.assertTrue(worker.job_is_eligible(0, 14, 600, "22-7", True))

    def test_work_day_leaves_the_crm_alone(self):
        self.assertFalse(worker.job_is_eligible(120, 14, 600, "22-7", False))
        self.assertTrue(worker.job_is_eligible(120, 23, 600, "22-7", False))
        self.assertEqual(worker.THREADS, 1)
        self.assertGreaterEqual(worker.MIN_FREE_MB, 2200)

    def test_transcript_has_timestamps(self):
        self.assertEqual(worker.format_transcript([(0.4, " Hello "), (75.2, "Да, слушаю"), (80, " ")]),
                         "[00:00] Hello\n[01:15] Да, слушаю")

    def test_mem_available(self):
        self.assertEqual(worker.mem_available_mb("MemTotal: 4000000 kB\nMemAvailable:  2048000 kB\n"), 2000)


class Spool(unittest.TestCase):
    def setUp(self):
        worker.SPOOL = Path(tempfile.mkdtemp())
        worker.ensure_spool()

    def test_interrupted_job_is_retried_once_then_failed(self):
        working = worker.SPOOL / "working"
        (working / "a1.mp3").write_bytes(b"x")
        (working / "a1.json").write_text(json.dumps({"pbx_call_id": "a1", "audio_file": "a1.mp3"}))
        worker.recover_interrupted_jobs()
        self.assertTrue((worker.SPOOL / "inbox" / "a1.mp3").exists())
        meta = json.loads((worker.SPOOL / "inbox" / "a1.json").read_text())
        self.assertEqual(meta["attempts"], 1)
        os.replace(worker.SPOOL / "inbox" / "a1.mp3", working / "a1.mp3")
        os.replace(worker.SPOOL / "inbox" / "a1.json", working / "a1.json")
        worker.recover_interrupted_jobs()
        self.assertTrue((worker.SPOOL / "failed" / "a1.json").exists())
        self.assertFalse((working / "a1.mp3").exists())

    def test_too_long_recording_is_refused_and_long_one_waits(self):
        inbox = worker.SPOOL / "inbox"
        (inbox / "big.mp3").write_bytes(b"x")
        (inbox / "big.json").write_text(json.dumps({"pbx_call_id": "big", "audio_file": "big.mp3", "duration_seconds": 99999}))
        (inbox / "long.mp3").write_bytes(b"x")
        (inbox / "long.json").write_text(json.dumps({"pbx_call_id": "long", "audio_file": "long.mp3", "duration_seconds": 1200}))
        previous = worker.DAYTIME
        worker.DAYTIME = True
        try:
            self.assertIsNone(worker.next_job(14))
            self.assertTrue((worker.SPOOL / "failed" / "big.json").exists())
            job = worker.next_job(23)
            self.assertIsNotNone(job)
            self.assertEqual(job[1]["pbx_call_id"], "long")
        finally:
            worker.DAYTIME = previous


if __name__ == "__main__":
    unittest.main()
