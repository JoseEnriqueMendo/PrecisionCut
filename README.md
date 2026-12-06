# PrecisionCut Studio

Desktop app for **frame-accurate video cutting**. Mark segments on a timeline and export them without keyframe snapping, audio drift or repeated frames.

## Why

Lossless cutters with `-c copy` can only cut on keyframes, so cuts land up to several seconds off. PrecisionCut re-encodes with an FFmpeg `filter_complex` (`trim/atrim + concat`), so every cut lands exactly on the frame you chose, with audio and video kept in sync.

## Features

- Opens large videos without loading them into RAM (proxy preview for heavy files)
- Player with frame-by-frame stepping, timeline and audio waveform
- Multiple segments per video, merged on export
- Export profiles and a **job queue**, with **GPU encoding** detected automatically (NVENC and others) and live progress
- Projects saved to disk and reopened later
- System monitor (CPU, RAM, GPU) while exporting

## Architecture

```
Electron (main + preload, IPC)
   └── React 19 UI ── HTTP ──▶ FastAPI backend ──▶ FFmpeg / FFprobe
       Zustand · TanStack Query      job queue · export engine · GPU detection
```

## Stack

Electron · React 19 · TypeScript · Tailwind CSS · shadcn/ui · Framer Motion · Zustand · TanStack Query · Python 3.12 · FastAPI · Pydantic · FFmpeg

## Run it

```bash
npm install
pip install -r requirements.txt
node scripts/dev.js          # dev mode: Vite + Electron + FastAPI
node scripts/build-exe.js    # Windows installer
```

Requires Node.js 20+, Python 3.12+ and FFmpeg on the PATH.
