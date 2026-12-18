/**
 * HTTP client for the FastAPI backend.
 * Base URL is injected from the Electron preload bridge.
 */

import type { ExportJob, GpuInfo } from "@shared/types";

export interface CompatIssue {
  severity: "critical" | "warning";
  field_name: string;
  description: string;
  files_affected: string[];
  values: Record<string, string>;
  possible_result: string;
  suggested_fix: string;
}

export interface FileAnalysisResult {
  filename: string;
  has_valid_video: boolean;
  timestamp_issues: string[];
  error: string | null;
  video: {
    codec_name: string | null;
    profile: string | null;
    width: number | null;
    height: number | null;
    fps: number | null;
    pix_fmt: string | null;
    bit_depth: number | null;
    timebase: string | null;
  } | null;
}

export interface CompatibilityReport {
  status: "compatible" | "compatible_with_reencode" | "merge_may_fail";
  recommended_mode: "fast" | "safe" | "force";
  confidence: number;
  issues: CompatIssue[];
  file_analyses: FileAnalysisResult[];
  summary: string;
}

export const getApiBase = (): string => {
  if (typeof window !== "undefined" && window.electron?.backendUrl) {
    return window.electron.backendUrl;
  }
  return "http://127.0.0.1:8765";
};

// Keep internal alias for this file
const getBase = getApiBase;

async function request<T>(
  path: string,
  options: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const url = `${getBase()}${path}`;
  const res = await fetch(url, { ...options, signal });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

function post<T>(
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return request<T>(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    signal,
  );
}

// ─── Health ───────────────────────────────────────────────────────────────────

export const api = {
  health: (signal?: AbortSignal) =>
    request<{ status: string; version: string }>("/health", {}, signal),

  // ─── Video ────────────────────────────────────────────────────────────────

  probeVideo: (path: string, signal?: AbortSignal) =>
    post<{ success: boolean; metadata: unknown }>(
      "/video/probe",
      { path },
      signal,
    ),

  snapshot: (path: string, time: number, outputPath: string, signal?: AbortSignal) =>
    post<{ success: boolean; output_path: string }>(
      "/video/snapshot",
      { path, time, output_path: outputPath },
      signal,
    ),

  generateProxy: (
    path: string,
    resolution = "1280x720",
    signal?: AbortSignal,
  ) =>
    post<{ task_id: string; cached: boolean; proxy_path: string | null }>(
      "/video/proxy",
      { path, resolution },
      signal,
    ),

  proxyStatus: (path: string, signal?: AbortSignal) =>
    request<{ exists: boolean; proxy_path: string | null }>(
      `/video/proxy/status?path=${encodeURIComponent(path)}`,
      {},
      signal,
    ),

  getWaveform: (path: string, signal?: AbortSignal) =>
    post<{ waveform_path: string | null; cached: boolean; has_audio: boolean }>(
      "/video/waveform",
      { path },
      signal,
    ),

  // ─── Export ───────────────────────────────────────────────────────────────

  startExport: (
    config: {
      source_video_path: string;
      output_path: string;
      format?: string;
      video_codec?: string;
      quality_profile?: string;
      gpu_encoder?: string | null;
      segments: Array<{
        id: string;
        start: number;
        end: number;
        name?: string;
        color?: string;
        locked?: boolean;
      }>;
    },
    signal?: AbortSignal,
  ) =>
    post<{ job_id: string; status: string }>("/export/start", config, signal),

  previewExport: (
    config: {
      source_video_path: string;
      output_path: string;
      format?: string;
      video_codec?: string;
      quality_profile?: string;
      gpu_encoder?: string | null;
      segments: Array<{
        id: string;
        start: number;
        end: number;
        name?: string;
        color?: string;
        locked?: boolean;
      }>;
    },
    signal?: AbortSignal,
  ) => post<{ command: string; phase1_command: string; phase2_command: string }>("/export/preview", config, signal),

  getJob: (jobId: string, signal?: AbortSignal) =>
    request<ExportJob>(`/export/${jobId}`, {}, signal),

  cancelJob: (jobId: string, signal?: AbortSignal) =>
    request<{ cancelled: boolean }>(
      `/export/${jobId}`,
      { method: "DELETE" },
      signal,
    ),

  listJobs: (signal?: AbortSignal) =>
    request<{ jobs: ExportJob[] }>("/export/", {}, signal),

  clearCompleted: (signal?: AbortSignal) =>
    post<{ cleared: boolean }>("/export/clear", {}, signal),

  confirmFallback: (jobId: string, confirmed: boolean, signal?: AbortSignal) =>
    post<{ confirmed: boolean }>(
      `/export/${jobId}/confirm-fallback?confirmed=${confirmed}`,
      {},
      signal,
    ),

  // ─── Merge ────────────────────────────────────────────────────────────────

  validateMerge: (
    config: {
      files: Array<{ path: string; duration: number; size: number }>;
      output_path: string;
    },
    signal?: AbortSignal,
  ) => post<{ success: boolean }>("/merge/validate", config, signal),

  generateMergeName: (paths: string[], signal?: AbortSignal) =>
    post<{ name: string }>("/merge/generate-name", { paths }, signal),

  analyzeCompatibility: (paths: string[], signal?: AbortSignal) =>
    post<CompatibilityReport>("/merge/analyze", { paths }, signal),

  startMerge: (
    config: {
      files: Array<{ path: string; duration: number; size: number }>;
      output_path: string;
      mode?: "fast" | "safe" | "force";
      target_width?: number;
      target_height?: number;
      target_fps?: number;
    },
    signal?: AbortSignal,
  ) => post<{ job_id: string; status: string }>("/merge/start", config, signal),

  // ─── System ───────────────────────────────────────────────────────────────

  getGpu: (signal?: AbortSignal) =>
    request<{ gpu: GpuInfo }>("/system/gpu", {}, signal),

  getStats: (signal?: AbortSignal) =>
    request<{
      cpu_percent: number;
      ram_used: number;
      ram_total: number;
      ram_percent: number;
    }>("/system/stats", {}, signal),
};
