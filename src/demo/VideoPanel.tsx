import { useEffect, useRef, useState } from 'react';

import { appConfig } from '../config';
import { nowMs } from '../domain/clock';
import { deadReckonInto, fadeAlpha } from '../domain/motion';
import { useTranslation } from '../i18n/useTranslation';
import { trackBuffer } from '../net/feed';
import { MAX_TRAIL_POINTS } from '../net/trackBuffer';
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
/** Seek once at start when the player is this far from the data clock. */
const START_SEEK_THRESHOLD_S = 0.4;
/**
 * After playback starts the rate is trimmed continuously; a hard seek is only a
 * last resort for a large jump, because seeking a playing mp4 takes ~1 s here
 * and a tight threshold turns into a seek loop that never shows a frame.
 */
const HARD_SEEK_THRESHOLD_S = 1.5;
const HARD_SEEK_COOLDOWN_MS = 2000;
/** Maximum playback-rate trim used to converge without a visible jump. */
const RATE_TRIM = 0.08;

interface VideoPanelProps {
  /** Camera whose video and geo binding are drawn in this panel. */
  camera: DemoCamera;
  /**
   * Whether the data clock is available (feed connected). The video aligns to
   * it and starts playing, so the recorder captures a moving clip.
   */
  enabled: boolean;
  /** Called once when the video has data to play (or has failed). */
  onReady?: (cameraId: number) => void;
}

/**
 * Camera video with a CarsCounting-style canvas overlay driven by the live WS
 * feed: one colour per object ID, its trail and a speed tag. The overlay is
 * projected from WGS-84 back to image pixels with the inverse of the camera's
 * `geo_bind.ini` homography. Only tracks reported by this camera are drawn, so
 * the same panel works for the single-, two- and four-camera scenes.
 */
export function VideoPanel({ camera, enabled, onReady }: VideoPanelProps) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startedRef = useRef(false);
  const initialSeekRef = useRef(false);
  const lastSeekAtRef = useRef(0);
  const readyReportedRef = useRef(false);
  const [failed, setFailed] = useState(false);

  // The scenario must not start while a cold browser cache is still fetching
  // the mp4s: the overlay would run over a frozen first frame. Report readiness
  // once, including the error path, so a broken clip cannot deadlock the demo.
  const reportReady = () => {
    if (readyReportedRef.current) {
      return;
    }
    readyReportedRef.current = true;
    onReady?.(camera.cameraId);
  };

  useEffect(() => {
    const homography = homographyFromPoints(camera.geoPoints);
    if (!homography) {
      return;
    }

    let frame = 0;
    // Reused per frame: trails are copied out of the SoA buffer into this flat
    // [lon, lat, ...] array, so the overlay allocates nothing while drawing.
    const trailScratch = new Float64Array(MAX_TRAIL_POINTS * 2);
    const head: [number, number] = [0, 0];

    const syncPlayback = (video: HTMLVideoElement): void => {
      const expected = expectedVideoTime();
      if (expected === null) {
        return;
      }
      if (!startedRef.current) {
        if (video.readyState < 2) {
          return;
        }
        // Align to the data clock exactly once, while the player is still
        // paused (a paused seek completes in a frame). Re-seeking on every
        // animation frame would restart the seek against the advancing clock
        // and the clip would stay frozen on frame 0.
        if (!initialSeekRef.current) {
          initialSeekRef.current = true;
          if (Math.abs(video.currentTime - expected) > START_SEEK_THRESHOLD_S) {
            video.currentTime = expected;
            return;
          }
        }
        if (video.seeking) {
          return;
        }
        void video.play().catch(() => setFailed(true));
        startedRef.current = true;
        return;
      }
      if (video.paused || video.ended) {
        return;
      }
      const drift = video.currentTime - expected;
      if (Math.abs(drift) > HARD_SEEK_THRESHOLD_S) {
        // A large jump (late join, tab throttled) is worth one seek, but not
        // more than once every couple of seconds so the player can recover.
        if (!video.seeking && nowMs() - lastSeekAtRef.current > HARD_SEEK_COOLDOWN_MS) {
          video.currentTime = expected;
          lastSeekAtRef.current = nowMs();
        }
        video.playbackRate = 1;
      } else {
        // Nudge the rate instead of jumping: drift > 0 means the frame is
        // ahead of the data, so slow down, and vice versa.
        const trim = Math.max(-1, Math.min(1, drift / 2)) * RATE_TRIM;
        video.playbackRate = 1 - trim;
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
      trail: Float64Array,
      trailPoints: number,
      speedKmh: number,
      head: { x: number; y: number; lon: number; lat: number },
      width: number,
      height: number,
      alpha: number,
    ) => {
      const color = trackColor(id);

      // Trail history as a fading polyline.
      if (trailPoints > 1) {
        ctx.beginPath();
        for (let i = 0; i < trailPoints; i += 1) {
          const point = project(
            homography,
            trail[i * 2]!,
            trail[i * 2 + 1]!,
            width,
            height,
          );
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
        t('demo.overlaySpeed', { id, speed: Math.round(speedKmh) }),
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

      // Before the clip actually starts, keep the first frame clean instead of
      // drawing live tracks over a frozen picture.
      if (!startedRef.current) {
        return;
      }

      const now = nowMs();
      const ttl = Math.min(appConfig.trackTtlMs, DEMO_TRACK_TTL_MS);
      // Camera columns can appear after the effect starts (the feed connects
      // later), so resolve the column on every frame instead of once.
      const column = trackBuffer.viewColumn(camera.cameraId);
      for (let slot = 0; slot < trackBuffer.size; slot += 1) {
        // The global track can be visible from both cameras. Draw this panel
        // only when the current camera has its own projection; a view that the
        // camera has not refreshed fades out on its own TTL even while the
        // global track is still alive in the other camera.
        const hasView = column >= 0 && trackBuffer.hasView(slot, column);
        const singleCamera =
          !hasView && trackBuffer.cameraAt(slot) === camera.cameraId;
        if (!hasView && !singleCamera) {
          continue;
        }

        const lon = hasView
          ? trackBuffer.viewLonAt(slot, column)
          : trackBuffer.lonAt(slot);
        const lat = hasView
          ? trackBuffer.viewLatAt(slot, column)
          : trackBuffer.latAt(slot);
        const vx = hasView
          ? trackBuffer.viewVxAt(slot, column)
          : trackBuffer.vxAt(slot);
        const vy = hasView
          ? trackBuffer.viewVyAt(slot, column)
          : trackBuffer.vyAt(slot);
        const speedKmh = hasView
          ? trackBuffer.viewSpeedAt(slot, column)
          : trackBuffer.speedAt(slot);
        const lastSeen = hasView
          ? trackBuffer.viewLastSeenAt(slot, column)
          : trackBuffer.lastSeenAt(slot);
        const ageMs = now - lastSeen;
        if (ageMs > ttl) {
          continue;
        }

        const trailPoints = hasView
          ? trackBuffer.writeViewTrail(slot, column, trailScratch, 0, 2)
          : trackBuffer.writeTrail(slot, trailScratch, 0, 2);
        const alpha = fadeAlpha(ageMs, ttl);
        deadReckonInto(lon, lat, vx, vy, lastSeen, now, head);
        const projected = project(
          homography,
          head[0],
          head[1],
          cssWidth,
          cssHeight,
        );
        drawTrack(
          ctx,
          trackBuffer.idAt(slot),
          trailScratch,
          trailPoints,
          speedKmh,
          { x: projected.x, y: projected.y, lon: head[0], lat: head[1] },
          cssWidth,
          cssHeight,
          alpha,
        );
      }
    };

    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [camera, enabled, t]);

  return (
    <div className="video-shell">
      {failed && (
        <div className="video-error">
          {t('demo.videoUnavailable', { url: camera.videoUrl })}
        </div>
      )}
      <video
        ref={videoRef}
        className="video-frame"
        src={camera.videoUrl}
        muted
        playsInline
        preload="auto"
        width={camera.videoSize.width}
        height={camera.videoSize.height}
        onLoadedData={reportReady}
        onError={() => {
          setFailed(true);
          reportReady();
        }}
      />
      <canvas ref={canvasRef} className="video-overlay" />
    </div>
  );
}
