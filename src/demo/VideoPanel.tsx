import { useEffect, useRef, useState } from 'react';

import { appConfig } from '../config';
import { nowMs } from '../domain/clock';
import { deadReckon, fadeAlpha } from '../domain/motion';
import { trackBuffer } from '../net/feed';
import { trackColor, type DemoCamera } from './demoData';
import { expectedVideoTime } from './demoClock';
import { applyHomography, homographyFromPoints, type Homography } from './homography';

/**
 * Demo overlay TTL: the feed removes a track about 1 s after its last
 * observation (`feed.track_ttl_s` in the demo feed config), so fading over the
 * same window lets the marker disappear instead of hanging and then popping
 * out. The live app keeps its own, longer `trackTtlMs` safety net.
 */
const DEMO_TRACK_TTL_MS = 1100;
/** Re-seek when the drift between data time and video time exceeds this. */
const SEEK_THRESHOLD_S = 0.4;
/** Inside this band the playback rate is trimmed instead of seeking. */
const RATE_THRESHOLD_S = 0.08;

interface VideoPanelProps {
  /** Camera whose video and geo binding are drawn in this panel. */
  camera: DemoCamera;
  /** Demo start time; the video waits for it so the replay and the frame agree. */
  enabled: boolean;
}

/**
 * Camera video with a CarsCounting-style canvas overlay driven by the live WS
 * feed: one colour per object ID, its trail and a speed tag. The overlay is
 * projected from WGS-84 back to image pixels with the inverse of the camera's
 * `geo_bind.ini` homography. Only tracks reported by this camera are drawn, so
 * the same panel works for the single-, two- and four-camera scenes.
 */
export function VideoPanel({ camera, enabled }: VideoPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startedRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const homography = homographyFromPoints(camera.geoPoints);
    if (!homography) {
      return;
    }

    let frame = 0;

    const syncPlayback = (video: HTMLVideoElement): void => {
      const expected = expectedVideoTime();
      if (expected === null) {
        return;
      }
      if (!startedRef.current) {
        if (video.readyState >= 2) {
          video.currentTime = expected;
          void video.play().catch(() => setFailed(true));
          startedRef.current = true;
        }
        return;
      }
      if (video.paused || video.ended) {
        return;
      }
      const drift = video.currentTime - expected;
      if (Math.abs(drift) > SEEK_THRESHOLD_S) {
        video.currentTime = expected;
        video.playbackRate = 1;
      } else if (Math.abs(drift) > RATE_THRESHOLD_S) {
        video.playbackRate = drift > 0 ? 0.97 : 1.03;
      } else {
        video.playbackRate = 1;
      }
    };

    const project = (h: Homography, lon: number, lat: number, width: number, height: number) => {
      const point = applyHomography(h, lon, lat);
      return { x: point.x * width, y: point.y * height };
    };

    const drawLabel = (
      ctx: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
      width: number,
      height: number,
      color: string,
    ) => {
      ctx.font = '600 12px Inter, Segoe UI, system-ui, sans-serif';
      const metrics = ctx.measureText(text);
      const paddingX = 5;
      const boxWidth = metrics.width + paddingX * 2;
      const boxHeight = 17;
      // Objects near the right/top edge would push the tag outside the frame;
      // keep it inside instead of letting the video crop it.
      const boxX = Math.min(Math.max(4, x + 9), width - boxWidth - 4);
      const boxY = Math.min(Math.max(4, y - 20), height - boxHeight - 4);
      ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 4);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(text, boxX + paddingX, boxY + 12.5);
    };

    const drawTrack = (
      ctx: CanvasRenderingContext2D,
      id: number,
      trail: readonly [number, number][],
      speedKmh: number,
      head: { x: number; y: number; lon: number; lat: number },
      width: number,
      height: number,
      alpha: number,
    ) => {
      const color = trackColor(id);

      // Trail history as a fading polyline.
      if (trail.length > 1) {
        ctx.beginPath();
        for (let i = 0; i < trail.length; i += 1) {
          const [lon, lat] = trail[i];
          const point = project(homography, lon, lat, width, height);
          if (i === 0) {
            ctx.moveTo(point.x, point.y);
          } else {
            ctx.lineTo(point.x, point.y);
          }
        }
        ctx.lineTo(head.x, head.y);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.55 * alpha;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.globalAlpha = alpha;
      }

      // Marker: one dot per object, colour = identity.
      ctx.beginPath();
      ctx.arc(head.x, head.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(7, 11, 20, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawLabel(
        ctx,
        `#${id} · ${Math.round(speedKmh)} км/ч`,
        head.x,
        head.y,
        width,
        height,
        color,
      );
      ctx.globalAlpha = 1;
    };

    const render = () => {
      frame = requestAnimationFrame(render);
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) {
        return;
      }
      if (enabled) {
        syncPlayback(video);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = canvas.clientWidth;
      const cssHeight = canvas.clientHeight;
      if (
        canvas.width !== Math.round(cssWidth * dpr) ||
        canvas.height !== Math.round(cssHeight * dpr)
      ) {
        canvas.width = Math.round(cssWidth * dpr);
        canvas.height = Math.round(cssHeight * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const now = nowMs();
      const ttl = Math.min(appConfig.trackTtlMs, DEMO_TRACK_TTL_MS);
      for (const track of trackBuffer.list()) {
        // The global track can be visible from both cameras. Draw this panel
        // only when the current camera has its own projection; a view that the
        // camera has not refreshed fades out on its own TTL even while the
        // global track is still alive in the other camera.
        const view = track.views.find((item) => item.cameraId === camera.cameraId);
        const singleCamera = track.views.length === 0 && track.cameraId === camera.cameraId;
        if (!view && !singleCamera) {
          continue;
        }
        const motion = view ?? track;
        const trail = view ? view.trail : track.trail;
        const speedKmh = view ? view.speedKmh : track.speedKmh;
        const ageMs = now - motion.lastSeen;
        if (ageMs > ttl) {
          continue;
        }
        const alpha = fadeAlpha(ageMs, ttl);
        const dead = deadReckon(motion, now);
        const head = project(homography, dead[0], dead[1], cssWidth, cssHeight);
        drawTrack(
          ctx,
          track.id,
          trail,
          speedKmh,
          { x: head.x, y: head.y, lon: dead[0], lat: dead[1] },
          cssWidth,
          cssHeight,
          alpha,
        );
      }
    };

    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [camera, enabled]);

  return (
    <div className="video-shell">
      {failed && <div className="video-error">Видео недоступно: {camera.videoUrl}</div>}
      <video
        ref={videoRef}
        className="video-frame"
        src={camera.videoUrl}
        muted
        playsInline
        preload="auto"
        width={camera.videoSize.width}
        height={camera.videoSize.height}
      />
      <canvas ref={canvasRef} className="video-overlay" />
    </div>
  );
}
