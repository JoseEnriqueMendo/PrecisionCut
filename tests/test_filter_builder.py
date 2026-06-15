"""Unit tests for export filter_complex builder."""

import sys
import unittest
from pathlib import Path

# Allow imports from src/backend when running from repo root
BACKEND_ROOT = Path(__file__).resolve().parents[1] / "src" / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from export.filter_builder import build_filter_complex  # noqa: E402


class TestFilterBuilder(unittest.TestCase):
    def test_single_segment_with_audio(self):
        segments = [{"start": 1.5, "end": 10.0}]
        fc, maps = build_filter_complex(segments, audio_stream_count=1)

        self.assertIn("[0:v]trim=start=1.5:end=10,setpts=PTS-STARTPTS[v0]", fc)
        self.assertIn("[0:a:0]atrim=start=1.5:end=10,asetpts=PTS-STARTPTS[a0_0]", fc)
        self.assertIn("[v0][a0_0]concat=n=1:v=1:a=1[v][a]", fc)
        self.assertEqual(maps, ["-map", "[v]", "-map", "[a]"])

    def test_two_segments_interleaved_concat(self):
        segments = [
            {"start": 0, "end": 5.5},
            {"start": 10, "end": 20},
        ]
        fc, maps = build_filter_complex(segments, audio_stream_count=1)

        self.assertIn("[0:v]trim=start=0:end=5.5,setpts=PTS-STARTPTS[v0]", fc)
        self.assertIn("[0:v]trim=start=10:end=20,setpts=PTS-STARTPTS[v1]", fc)
        self.assertIn("[v0][a0_0][v1][a0_1]concat=n=2:v=1:a=1[v][a]", fc)
        self.assertEqual(maps, ["-map", "[v]", "-map", "[a]"])

    def test_video_only_no_audio(self):
        segments = [{"start": 2, "end": 8}]
        fc, maps = build_filter_complex(segments, audio_stream_count=0)

        self.assertIn("[0:v]trim=start=2:end=8,setpts=PTS-STARTPTS[v0]", fc)
        self.assertNotIn("atrim", fc)
        self.assertIn("[v0]concat=n=1:v=1:a=0[v]", fc)
        self.assertEqual(maps, ["-map", "[v]"])

    def test_multiple_audio_streams(self):
        segments = [
            {"start": 0, "end": 4},
            {"start": 6, "end": 9},
        ]
        fc, maps = build_filter_complex(segments, audio_stream_count=2)

        self.assertIn("[0:a:0]atrim=start=0:end=4,asetpts=PTS-STARTPTS[a0_0]", fc)
        self.assertIn("[0:a:1]atrim=start=6:end=9,asetpts=PTS-STARTPTS[a1_1]", fc)
        self.assertIn("[v0][v1]concat=n=2:v=1:a=0[v]", fc)
        self.assertIn("[a0_0][a0_1]concat=n=2:v=0:a=1[out_a0]", fc)
        self.assertIn("[a1_0][a1_1]concat=n=2:v=0:a=1[out_a1]", fc)
        self.assertEqual(
            maps,
            ["-map", "[v]", "-map", "[out_a0]", "-map", "[out_a1]"],
        )

    def test_empty_segments_raises(self):
        with self.assertRaises(ValueError):
            build_filter_complex([], audio_stream_count=1)


if __name__ == "__main__":
    unittest.main()
