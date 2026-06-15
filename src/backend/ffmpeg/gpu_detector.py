"""GPU encoder detection by probing FFmpeg encoders."""

import logging
import shutil
import subprocess
from typing import Optional

logger = logging.getLogger("precisioncut.gpu")


def detect_gpu() -> Optional[dict]:
    """Detect GPU and supported encoders by probing FFmpeg."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        logger.warning("ffmpeg not found in PATH, GPU detection skipped")
        return {
            "type": "software",
            "name": "Software (CPU)",
            "encoder_hevc": "libx265",
            "encoder_h264": "libx264",
            "encoder_av1": "libaom-av1",
        }

    encoders_to_test = [
        ("hevc_nvenc", "nvidia"),
        ("hevc_amf", "amd"),
        ("hevc_qsv", "intel"),
    ]

    for encoder, gpu_type in encoders_to_test:
        try:
            result = subprocess.run(
                [ffmpeg, "-f", "lavfi", "-i", "nullsrc=s=64x64:d=0.1",
                 "-c:v", encoder, "-f", "null", "-"],
                capture_output=True, text=True, timeout=10
            )
            if result.returncode == 0:
                logger.info("Detected %s GPU with encoder %s", gpu_type, encoder)
                h264_map = {
                    "nvidia": "h264_nvenc",
                    "amd": "h264_amf",
                    "intel": "h264_qsv",
                }
                av1_map = {
                    "nvidia": "av1_nvenc",
                    "amd": "av1_amf",
                    "intel": "av1_qsv",
                }
                return {
                    "type": gpu_type,
                    "name": gpu_type.upper(),
                    "encoder_hevc": encoder,
                    "encoder_h264": h264_map.get(gpu_type),
                    "encoder_av1": av1_map.get(gpu_type),
                }
        except Exception as exc:
            logger.debug("Failed to test encoder %s: %s", encoder, exc)
            continue

    logger.info("No GPU encoders detected, using software encoding")
    return {
        "type": "software",
        "name": "Software (CPU)",
        "encoder_hevc": "libx265",
        "encoder_h264": "libx264",
        "encoder_av1": "libaom-av1",
    }


# Cache for detected GPU info
_gpu_cache: Optional[dict] = None


def get_gpu_info(force_refresh: bool = False) -> Optional[dict]:
    """Get cached GPU info, detect if not cached or force refresh is True."""
    global _gpu_cache
    if _gpu_cache is None or force_refresh:
        _gpu_cache = detect_gpu()
    return _gpu_cache
