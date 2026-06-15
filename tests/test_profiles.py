"""Unit tests for export quality profiles."""

import sys
import unittest
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1] / "src" / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from export.profiles import (  # noqa: E402
    QUALITY_PROFILES,
    build_encoder_args,
    resolve_gpu_encoder,
)


class TestProfiles(unittest.TestCase):
    def test_nvenc_maximum_quality(self):
        args = build_encoder_args(
            video_codec="hevc",
            quality_profile="maximum",
            gpu_encoder="hevc_nvenc",
        )
        self.assertIn("-cq", args)
        self.assertIn("18", args)
        self.assertIn("-preset", args)
        self.assertIn("p7", args)

    def test_software_balanced_h264(self):
        args = build_encoder_args(
            video_codec="h264",
            quality_profile="balanced",
            gpu_encoder=None,
        )
        self.assertIn("libx264", args)
        self.assertIn("-crf", args)
        self.assertIn("23", args)

    def test_resolve_gpu_encoder_from_info(self):
        gpu = {
            "type": "nvidia",
            "encoder_hevc": "hevc_nvenc",
            "encoder_h264": "h264_nvenc",
        }
        self.assertEqual(resolve_gpu_encoder("hevc", gpu), "hevc_nvenc")
        self.assertEqual(resolve_gpu_encoder("h264", gpu), "h264_nvenc")

    def test_all_profiles_defined(self):
        for key in ("maximum", "balanced", "fast"):
            self.assertIn(key, QUALITY_PROFILES)
            self.assertIn("cq", QUALITY_PROFILES[key])


if __name__ == "__main__":
    unittest.main()
