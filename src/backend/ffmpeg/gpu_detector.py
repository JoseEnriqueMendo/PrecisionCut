"""GPU encoder detection by probing FFmpeg encoders."""

import logging
import shutil
import subprocess
from typing import Optional

logger = logging.getLogger("precisioncut.gpu")

# color source produces proper yuv420p frames; more reliable than nullsrc
# across different FFmpeg builds.  256x256 avoids minimum-size rejections.
_TEST_SRC = "color=black:size=256x256:rate=1"
_PIX_FMT  = "format=yuv420p"

_SOFTWARE_FALLBACK = {
    "type": "software",
    "name": "Software (CPU)",
    "encoder_h264": "libx264",
    "encoder_hevc": "libx265",
    "encoder_av1":  "libaom-av1",
}

# H.264 GPU encoders to probe first — H.264 NVENC/AMF/QSV is available on
# more hardware than HEVC (some cards lack HEVC NVENC but have H.264 NVENC).
_H264_PROBES = [
    ("h264_nvenc", "nvidia"),
    ("h264_amf",   "amd"),
    ("h264_qsv",   "intel"),
]

_HEVC_MAP = {"nvidia": "hevc_nvenc", "amd": "hevc_amf", "intel": "hevc_qsv"}
_AV1_MAP  = {"nvidia": "av1_nvenc",  "amd": "av1_amf",  "intel": "av1_qsv"}


def _probe_encoder(ffmpeg: str, encoder: str) -> bool:
    """Return True if FFmpeg can encode 3 frames with *encoder*."""
    try:
        r = subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", _TEST_SRC,
                "-vf", _PIX_FMT,
                "-c:v", encoder,
                "-frames:v", "3",
                "-f", "null", "-",
            ],
            capture_output=True, text=True, timeout=30,
        )
        if r.returncode != 0:
            logger.debug(
                "Encoder %s probe failed (code %d): %s",
                encoder, r.returncode, r.stderr[:300].strip(),
            )
        return r.returncode == 0
    except subprocess.TimeoutExpired:
        logger.debug("Encoder %s probe timed out (>30 s)", encoder)
        return False
    except Exception as exc:
        logger.debug("Encoder %s probe error: %s", encoder, exc)
        return False


def _list_gpu_names() -> list[str]:
    """Best-effort listing of installed GPU device names (Windows only).

    Purely informational — lets the UI show "you have N GPUs" even though
    only one is actually probed/used for encoding above.
    """
    try:
        r = subprocess.run(
            [
                "powershell", "-NoProfile", "-Command",
                "(Get-CimInstance Win32_VideoController).Name",
            ],
            capture_output=True, text=True, timeout=10,
        )
        names = [line.strip() for line in r.stdout.splitlines() if line.strip()]
        return names
    except Exception as exc:
        logger.debug("GPU name listing failed: %s", exc)
        return []


def detect_gpu() -> dict:
    """Detect GPU and supported encoders by probing FFmpeg."""
    all_names = _list_gpu_names()
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        logger.warning("ffmpeg not found in PATH, GPU detection skipped")
        return {**_SOFTWARE_FALLBACK, "all_names": all_names}

    for h264_enc, gpu_type in _H264_PROBES:
        if not _probe_encoder(ffmpeg, h264_enc):
            continue

        logger.info("Detected %s GPU with H.264 encoder %s", gpu_type, h264_enc)

        # Test HEVC and AV1 separately — not every GPU that supports H.264 GPU
        # encoding also supports HEVC (e.g. older Maxwell/Pascal consumer cards).
        hevc_enc = _HEVC_MAP[gpu_type] if _probe_encoder(ffmpeg, _HEVC_MAP[gpu_type]) else None
        av1_enc  = _AV1_MAP[gpu_type]  if _probe_encoder(ffmpeg, _AV1_MAP[gpu_type])  else None

        if hevc_enc is None:
            logger.info(
                "GPU supports H.264 but NOT HEVC encoding (%s failed)",
                _HEVC_MAP[gpu_type],
            )

        return {
            "type":         gpu_type,
            "name":         gpu_type.upper(),
            "encoder_h264": h264_enc,
            "encoder_hevc": hevc_enc,
            "encoder_av1":  av1_enc,
            "all_names":    all_names,
        }

    logger.info("No GPU encoders detected, using software encoding")
    return {**_SOFTWARE_FALLBACK, "all_names": all_names}


# Cache for detected GPU info
_gpu_cache: Optional[dict] = None


def get_gpu_info(force_refresh: bool = False) -> Optional[dict]:
    """Get cached GPU info, detect if not cached or force refresh is True."""
    global _gpu_cache
    if _gpu_cache is None or force_refresh:
        _gpu_cache = detect_gpu()
    return _gpu_cache


def invalidate_gpu_encoder(encoder: str) -> None:
    """Remove a specific encoder from the cache after a runtime encode failure.

    Called when an encoder passes the probe but fails on real content (e.g.
    hevc_nvenc probe passes at 256x256 but the card can't encode 4K HEVC due
    to VRAM limits).  Subsequent exports in this session will skip that encoder.
    """
    global _gpu_cache
    if _gpu_cache is None:
        return
    for key in ("encoder_h264", "encoder_hevc", "encoder_av1"):
        if _gpu_cache.get(key) == encoder:
            _gpu_cache[key] = None
            logger.info(
                "GPU encoder %s removed from cache after runtime failure — "
                "future exports will use software encoding for this codec",
                encoder,
            )
