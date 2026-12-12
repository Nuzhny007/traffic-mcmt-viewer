import type { MessageKey, TranslateParams } from '../i18n';
import type { GeoPointPx } from './homography';

/** One camera rendered in the demo layout. */
export interface DemoCamera {
  /** `cameras[].camera_id` from the gateway feed config; filters WS tracks. */
  cameraId: number;
  /** Human-readable camera name shown in the caption. */
  label: string;
  /** Localised text under the video. */
  captionKey: MessageKey;
  /** Optional placeholders for `captionKey`. */
  captionParams?: TranslateParams;
  videoUrl: string;
  videoSize: { width: number; height: number };
  /** Control points from this camera's `geo_bind.ini` ([lat, lon] <-> [px, py]). */
  geoPoints: readonly GeoPointPx[];
}

/** A demo scenario selected with `?demo=<key>`. */
export interface DemoScene {
  /** Value of the `?demo=` query parameter. */
  key: string;
  /**
   * Protocol timestamp of video position 0: the exporter's
   * `--start-epoch-ms` plus `--start-frame / fps * 1000`. The video player
   * seeks to `(playback time - epochMs) / 1000`, clamped to the clip start.
   */
  epochMs: number;
  cameras: readonly DemoCamera[];
}

/**
 * Single-camera Aire scene. Values mirror `data/aire/geo_bind.ini` and the
 * export command that produced `build/datasets/aire/cam-01-demo.jsonl`
 * (`--start-epoch-ms 1620599040000`, `--start-frame 0`).
 */
export const AIRE_DEMO: DemoScene = {
  key: '1',
  epochMs: 1_620_599_040_000,
  cameras: [
    {
      cameraId: 1,
      label: 'cam-01',
      captionKey: 'demo.caption.aire',
      videoUrl: '/demo/Relaxing_highway_traffic.mp4',
      videoSize: { width: 1280, height: 720 },
      geoPoints: [
        { lat: 45.526646, lon: 5.974535, px: 0.328125, py: 0.483333333333333 },
        { lat: 45.527566, lon: 5.973849, px: 0.39765625, py: 0.393055555555556 },
        { lat: 45.527904, lon: 5.974135, px: 0.57109375, py: 0.390277777777778 },
        { lat: 45.526867, lon: 5.974826, px: 0.65625, py: 0.476388888888889 },
      ],
    },
  ],
};

/**
 * Two synchronised cameras of the Auburn / Toomer's Corner intersection. The
 * source clips are 340 s long; the demo serves 60..200 s of each, so position 0
 * of the trimmed file is original frame 1800 (t = 60 s) and the first protocol
 * timestamp is 1620599100000. Both cameras were exported with the same
 * `--geo-origin 32.606456,-85.481891`, so their world coordinates line up on
 * one map.
 */
export const AUBURN_DEMO: DemoScene = {
  key: 'auburn',
  epochMs: 1_620_599_100_000,
  cameras: [
    {
      cameraId: 1,
      label: 'cam-01',
      captionKey: 'demo.caption.auburn1',
      videoUrl: '/demo/auburn-cam-01.mp4',
      videoSize: { width: 1920, height: 1080 },
      // data/auburn_toomer/sync_videos/1_2021-05-09_22_24.ini
      geoPoints: [
        { lat: 32.606402, lon: -85.481739, px: 0.0588541666666667, py: 0.75 },
        { lat: 32.606318, lon: -85.482046, px: 0.534895833333333, py: 0.527777777777778 },
        { lat: 32.606573, lon: -85.481934, px: 0.928125, py: 0.803703703703704 },
        { lat: 32.606531, lon: -85.481845, px: 0.606770833333333, py: 0.889814814814815 },
      ],
    },
    {
      cameraId: 2,
      label: 'cam-02',
      captionKey: 'demo.caption.auburn2',
      videoUrl: '/demo/auburn-cam-02.mp4',
      videoSize: { width: 1920, height: 1080 },
      // data/auburn_toomer/sync_videos/2_2021-05-09_22_24.ini
      geoPoints: [
        { lat: 32.606402, lon: -85.481739, px: 0.175520833333333, py: 0.616666666666667 },
        { lat: 32.606358, lon: -85.482047, px: 0.466666666666667, py: 0.327777777777778 },
        { lat: 32.606573, lon: -85.481934, px: 0.865625, py: 0.47962962962963 },
        { lat: 32.606531, lon: -85.481845, px: 0.750520833333333, py: 0.559259259259259 },
      ],
    },
  ],
};

/**
 * Four synchronised cameras of CityFlow validation scenario S02. The source
 * clips are `c006..c009/vdo.avi` (1920x1080, 10 fps); `scripts/prepare-cityflow-demo.mjs`
 * serves 30..155 s of each, so position 0 of every clip is protocol timestamp
 * 30_000 ms. The exporter applies the `cam_timestamp/S02.txt` offsets, hence
 * the slightly different trim starts per camera.
 *
 * All cameras were exported with `--geo-origin 42.491916,-90.723723`, so their
 * world coordinates land on one map. The control points are ground centres of
 * real GT boxes (nearest to four spread targets), which reproduces the
 * exporter's pixel -> ENU calibration to sub-pixel accuracy.
 */
export const CITYFLOW_S02_DEMO: DemoScene = {
  key: 'cityflow',
  epochMs: 30_000,
  cameras: [
    {
      cameraId: 6,
      label: 'c006',
      captionKey: 'demo.caption.cityflow',
      captionParams: { camera: 'c006' },
      videoUrl: '/demo/cityflow-s02-c006.mp4',
      videoSize: { width: 1280, height: 720 },
      // Derived from GT box ground centres: cf-s02-c006.
      geoPoints: [
        { lat: 42.492041438, lon: -90.723688945, px: 0.192708333, py: 0.648148148 },
        { lat: 42.491909354, lon: -90.723673953, px: 0.863541667, py: 0.690740741 },
        { lat: 42.491928363, lon: -90.723791027, px: 0.805208333, py: 1 },
        { lat: 42.492012749, lon: -90.723803623, px: 0.170572917, py: 0.966666667 },
      ],
    },
    {
      cameraId: 7,
      label: 'c007',
      captionKey: 'demo.caption.cityflow',
      captionParams: { camera: 'c007' },
      videoUrl: '/demo/cityflow-s02-c007.mp4',
      videoSize: { width: 1280, height: 720 },
      // Derived from GT box ground centres: cf-s02-c007.
      geoPoints: [
        { lat: 42.491951693, lon: -90.723886024, px: 0.1703125, py: 0.573148148 },
        { lat: 42.491914869, lon: -90.723676053, px: 0.869270833, py: 0.624074074 },
        { lat: 42.491813522, lon: -90.723686745, px: 0.836979167, py: 0.973148148 },
        { lat: 42.491838148, lon: -90.723819666, px: 0.19296875, py: 0.862962963 },
      ],
    },
    {
      cameraId: 8,
      label: 'c008',
      captionKey: 'demo.caption.cityflow',
      captionParams: { camera: 'c008' },
      videoUrl: '/demo/cityflow-s02-c008.mp4',
      videoSize: { width: 1280, height: 720 },
      // Derived from GT box ground centres: cf-s02-c008.
      geoPoints: [
        { lat: 42.491902693, lon: -90.72360884, px: 0.211458333, py: 0.563888889 },
        { lat: 42.491899685, lon: -90.723774505, px: 0.85234375, py: 0.624074074 },
        { lat: 42.491990417, lon: -90.723756175, px: 0.833072917, py: 0.978703704 },
        { lat: 42.492003491, lon: -90.723662502, px: 0.16640625, py: 0.97962963 },
      ],
    },
    {
      cameraId: 9,
      label: 'c009',
      captionKey: 'demo.caption.cityflow',
      captionParams: { camera: 'c009' },
      videoUrl: '/demo/cityflow-s02-c009.mp4',
      videoSize: { width: 1280, height: 720 },
      // Derived from GT box ground centres: cf-s02-c009.
      geoPoints: [
        { lat: 42.491783064, lon: -90.723825366, px: 0.165625, py: 0.637962963 },
        { lat: 42.491925332, lon: -90.723771245, px: 0.868489583, py: 0.707407407 },
        { lat: 42.491909281, lon: -90.723714885, px: 0.797916667, py: 0.832407407 },
        { lat: 42.4918317, lon: -90.723662953, px: 0.1890625, py: 1 },
      ],
    },
  ],
};

/** Resolves `?demo=`; an unknown value falls back to the Aire scene. */
export function demoSceneFromSearch(search: string): DemoScene {
  const key = new URLSearchParams(search).get('demo');
  if (key === AUBURN_DEMO.key) {
    return AUBURN_DEMO;
  }
  if (key === CITYFLOW_S02_DEMO.key) {
    return CITYFLOW_S02_DEMO;
  }
  return AIRE_DEMO;
}

/** Back-compat aliases for the original single-camera Aire demo. */
export const DEMO_EPOCH_MS = AIRE_DEMO.epochMs;
export const DEMO_VIDEO_URL = AIRE_DEMO.cameras[0].videoUrl;
export const DEMO_VIDEO_SIZE = AIRE_DEMO.cameras[0].videoSize;
export const DEMO_GEO_POINTS = AIRE_DEMO.cameras[0].geoPoints;

/** Per-object colour palette: vivid hues spread by the golden angle. */
export function trackColor(id: number): string {
  const hue = (id * 137.508) % 360;
  return `hsl(${hue.toFixed(1)}, 92%, 62%)`;
}
