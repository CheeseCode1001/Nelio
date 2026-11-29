"use client";

import { duration, mainPositions, type Timeline } from "@nelio/domain";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Plays an Editor timeline in the browser: one <video> element walks through the video track clip by clip
 * (source in/out points and speed), jumping to the next clip at each cut. With no playable video (previews,
 * storage off) the playhead runs on a clock instead, so text and captions still play.
 */
export function useTimelinePlayer(t: Timeline, urls: Record<string, string | null | undefined>) {
  const video = useRef<HTMLVideoElement>(null);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const total = duration(t);
  const positions = mainPositions(t);
  const state = useRef({ ms: 0, positions, total, urls, playing: false });
  const clockFrom = useRef<{ at: number; wall: number } | null>(null);
  useEffect(() => { state.current = { ...state.current, positions, total, urls }; });

  const clipAt = (at: number) => state.current.positions.find((p) => at >= p.startMs && at < p.endMs) ?? null;

  /** Points the <video> at the clip under `at` (switching source if needed). */
  const load = useCallback((at: number, autoplay: boolean) => {
    const v = video.current;
    const p = clipAt(at);
    if (!v || !p) return false;
    const url = state.current.urls[p.clip.assetId];
    if (!url) return false;
    const src = (at - p.startMs) * p.clip.speed + p.clip.inMs;
    if (v.dataset.asset !== p.clip.assetId) {
      v.dataset.asset = p.clip.assetId;
      v.src = url;
    }
    v.dataset.clip = p.clip.id;
    v.playbackRate = p.clip.speed;
    v.muted = (p.clip.volume ?? 100) === 0;
    v.volume = Math.min(1, (p.clip.volume ?? 100) / 100);
    try { v.currentTime = src / 1000; } catch { /* metadata not loaded yet; set again on loadedmetadata */ }
    if (autoplay) void v.play().catch(() => {});
    return true;
  }, []);

  const seek = useCallback((at: number) => {
    const next = Math.max(0, Math.min(at, Math.max(0, state.current.total - 1)));
    state.current.ms = next;
    setMs(next);
    load(next, state.current.playing);
  }, [load]);

  // The video drives the playhead; at the end of a clip it moves on to the next one.
  const onTime = useCallback(() => {
    const v = video.current;
    if (!v || !state.current.playing) return;
    const p = state.current.positions.find((x) => x.clip.id === v.dataset.clip);
    if (!p) return;
    const srcMs = v.currentTime * 1000;
    const at = p.startMs + (srcMs - p.clip.inMs) / p.clip.speed;
    if (srcMs >= p.clip.outMs - 30 || at >= p.endMs) {
      if (p.endMs >= state.current.total) {
        v.pause();
        state.current.playing = false;
        setPlaying(false);
        state.current.ms = 0;
        setMs(0);
        load(0, false);
        return;
      }
      state.current.ms = p.endMs;
      setMs(p.endMs);
      if (!load(p.endMs, true)) clockFrom.current = { at: p.endMs, wall: performance.now() };
      return;
    }
    state.current.ms = Math.max(p.startMs, at);
    setMs(state.current.ms);
  }, [load]);

  // Clock mode: no playable video under the playhead.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const c = clockFrom.current;
      if (c) {
        const at = c.at + (performance.now() - c.wall);
        if (at >= state.current.total) {
          clockFrom.current = null;
          state.current.playing = false;
          setPlaying(false);
          state.current.ms = 0;
          setMs(0);
          return;
        }
        state.current.ms = at;
        setMs(at);
        // Back onto real video when the clock reaches a clip that can play.
        const p = clipAt(at);
        if (p && state.current.urls[p.clip.assetId] && video.current) {
          clockFrom.current = null;
          load(at, true);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, load]);

  const toggle = useCallback(() => {
    if (!state.current.total) return;
    if (state.current.playing) {
      state.current.playing = false;
      setPlaying(false);
      video.current?.pause();
      clockFrom.current = null;
      return;
    }
    state.current.playing = true;
    setPlaying(true);
    const at = state.current.ms >= state.current.total - 50 ? 0 : state.current.ms;
    if (!load(at, true)) clockFrom.current = { at, wall: performance.now() };
  }, [load]);

  // Edits change the timeline: keep the playhead inside it and the frame current.
  useEffect(() => {
    if (state.current.ms > total) seek(Math.max(0, total - 1));
    else if (!state.current.playing) load(state.current.ms, false);
  }, [t, total, seek, load]);

  const onLoaded = useCallback(() => { load(state.current.ms, state.current.playing); }, [load]);

  return { video, ms, playing, total, seek, toggle, onTime, onLoaded };
}
