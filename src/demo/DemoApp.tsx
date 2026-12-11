import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { EmissionPanel } from '../components/EmissionPanel';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { MapView } from '../components/MapView';
import { TrackDetails } from '../components/TrackDetails';
import { appConfig } from '../config';
import { setDemoClockActive } from './demoClock';
import { demoSceneFromSearch } from './demoData';
import { DEMO_STAGE_KEY, useDemoStore } from './demoStore';
import { DEMO_TOTAL_MS, startDirector } from './director';
import { EmissionTotalsPanel } from './EmissionTotalsPanel';
import { VideoPanel } from './VideoPanel';
import { useFps } from '../hooks/useFps';
import { useSelectedTrack } from '../hooks/useSelectedTrack';
import type { MessageKey } from '../i18n';
import { useTranslation } from '../i18n/useTranslation';
import { startFeed, stopFeed, trackBuffer } from '../net/feed';
import { useTrackingStore } from '../store/trackingStore';
import type { ConnectionStatus } from '../types/tracking';

const STATUS_KEY: Record<ConnectionStatus, MessageKey> = {
  idle: 'status.idle',
  connecting: 'status.connecting',
  open: 'status.open',
  closed: 'status.closed',
};

/** 250 ms ticker driving the stage progress bar without React state. */
function StageBar() {
  const { t } = useTranslation();
  const stage = useDemoStore((state) => state.stage);
  const startedAt = useDemoStore((state) => state.startedAt);
  const barRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const update = () => {
      const bar = barRef.current;
      if (!bar || startedAt === null) {
        return;
      }
      const progress = Math.min(1, (performance.now() - startedAt) / DEMO_TOTAL_MS);
      bar.style.width = `${(progress * 100).toFixed(1)}%`;
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [startedAt]);

  return (
    <div className="demo-stage">
      <span className="demo-stage-label">{t(DEMO_STAGE_KEY[stage])}</span>
      <span className="demo-stage-track">
        <span className="demo-stage-fill" ref={barRef} />
      </span>
    </div>
  );
}

/**
 * Demo layout rendered for `?demo=<scene>`. The Aire scene (`?demo=1`) shows one
 * camera over the map; Auburn (`?demo=auburn`) shows two synchronised cameras
 * above the map and CityFlow S02 (`?demo=cityflow`) shows four. All cameras of a
 * scene share the ENU origin and export time base, so the map and every video
 * stay in step.
 */
export function DemoApp() {
  const { t } = useTranslation();
  const scene = useMemo(() => demoSceneFromSearch(window.location.search), []);
  const cameraCount = scene.cameras.length;
  const fps = useFps();
  const trackCount = useTrackingStore((state) => state.trackCount);
  const messageRate = useTrackingStore((state) => state.messageRate);
  const connection = useTrackingStore((state) => state.connection);
  const zones = useTrackingStore((state) => state.zones);
  const selectedId = useTrackingStore((state) => state.selectedId);
  const select = useTrackingStore((state) => state.select);
  const phase = useDemoStore((state) => state.phase);

  const selected = useSelectedTrack(selectedId);
  const [directorReady, setDirectorReady] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [readyCameras, setReadyCameras] = useState<Set<number>>(() => new Set());

  const handleVideoReady = useCallback((cameraId: number) => {
    setReadyCameras((previous) => {
      if (previous.has(cameraId)) {
        return previous;
      }
      const next = new Set(previous);
      next.add(cameraId);
      return next;
    });
  }, []);

  const videosReady = scene.cameras.every((camera) =>
    readyCameras.has(camera.cameraId),
  );

  // The recorder uses this to start the gateway only after the clips are
  // loaded, so the replay clock starts near `epoch` instead of minutes in and
  // the players never have to seek into unbuffered video.
  useEffect(() => {
    window.__demoVideosReady = videosReady;
  }, [videosReady]);

  useEffect(() => {
    setDemoClockActive(true, scene.epochMs);
    startFeed();
    return () => {
      setDemoClockActive(false);
      stopFeed();
    };
  }, [scene.epochMs]);

  // The scenario starts as soon as the replay delivers its first tracks; the
  // video players align themselves to the data time from that moment.
  //
  // The recorder can take control of the timing: with `window.__demoWait` set
  // before page load, the page reports `window.__demoArmed` once data has
  // arrived and starts the director only after the recorder flips
  // `window.__demoGo` — so the screencast captures the scenario from the very
  // first frame instead of joining it ~10 s late.
  useEffect(() => {
    if (phase !== 'idle' || directorReady) {
      return;
    }
    const waitForRecorder = window.__demoWait === true;
    let armed = false;
    const timer = setInterval(() => {
      // Start the video clocks as soon as data flows, even before the director
      // starts: the recorder captures a clip that is already moving instead of
      // a frozen first frame while the replay clock catches up.
      if (trackBuffer.size > 0) {
        setDataReady(true);
      }
      if (!armed) {
        // Do not start the scenario until every clip has data: on a cold cache
        // the mp4s can arrive seconds after the WS feed, and the overlay would
        // otherwise run over a frozen first frame.
        if (trackBuffer.size <= 0 || !videosReady) {
          return;
        }
        if (waitForRecorder) {
          armed = true;
          window.__demoArmed = true;
          return;
        }
        clearInterval(timer);
        startDirector();
        setDirectorReady(true);
        return;
      }
      if (window.__demoGo === true) {
        clearInterval(timer);
        startDirector();
        setDirectorReady(true);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [phase, directorReady, videosReady]);

  const handleSelect = (id: number | null) => select(id);

  const cameraBadge =
    cameraCount === 1
      ? t('demo.badge.single')
      : cameraCount === 2
        ? t('demo.badge.dual')
        : t('demo.badge.multi', { count: cameraCount });

  const header = (
    <header className="app-header">
      <div className="brand">
        TrafficMCMT <span>Viewer</span>
      </div>
      <span className="badge">{cameraBadge}</span>
      <div className="spacer" />
      <div className="metric">
        {t('metric.fps')} <b>{fps}</b>
      </div>
      <div className="metric">
        {t('metric.tracks')} <b>{trackCount}</b>
      </div>
      <div className="metric">
        {t('metric.messages')} <b>{messageRate}</b>
      </div>
      <div className="metric">
        {t('metric.cameras')} <b>{zones.size}</b>
      </div>
      <div className={`status status-${connection}`}>
        <i /> {t(STATUS_KEY[connection])}
      </div>
      <LanguageSwitcher />
    </header>
  );

  const footer = (
    <footer className="app-footer">
      <span>deck.gl 9 · MapLibre GL JS · React 18</span>
      <span>{t('demo.footer.stream')}</span>
    </footer>
  );

  const connectionHud = connection !== 'open' && (
    <div className="hud hud-connection">
      <div className="hud-title">{t('connection.title')}</div>
      <div className="hud-url">{appConfig.wsUrl}</div>
      <div className="hud-muted">
        {connection === 'connecting'
          ? t('connection.connecting')
          : t('demo.connection.waiting')}
      </div>
    </div>
  );

  if (cameraCount > 1) {
    return (
      <div className="app">
        {header}
        <main
          className={`demo-main demo-main-dual${cameraCount > 2 ? ' demo-main-quad' : ''}`}
        >
          <StageBar />
          <section className="demo-dual-videos">
            {scene.cameras.map((camera) => (
              <div className="demo-video-block" key={camera.label}>
                <VideoPanel
                  camera={camera}
                  enabled={dataReady || directorReady}
                  onReady={handleVideoReady}
                />
                <div className="demo-caption">
                  {t(camera.captionKey, camera.captionParams)}
                </div>
              </div>
            ))}
          </section>
          <section className="demo-dual-bottom">
            <div className="map-wrap demo-map">
              <MapView selectedId={selectedId} onSelect={handleSelect} />
              <EmissionPanel />
              <div className="hud-column">
                {selected && (
                  <TrackDetails
                    track={selected}
                    hiddenByFilter={false}
                    onClear={() => select(null)}
                  />
                )}
              </div>
              {connectionHud}
            </div>
            <aside className="demo-side">
              <EmissionTotalsPanel />
            </aside>
          </section>
        </main>
        {footer}
      </div>
    );
  }

  return (
    <div className="app">
      {header}

      <main className="demo-main">
        <section className="demo-left">
          <div className="demo-video-block">
            <StageBar />
            <VideoPanel
              camera={scene.cameras[0]}
              enabled={dataReady || directorReady}
              onReady={handleVideoReady}
            />
            <div className="demo-caption">
              {t(scene.cameras[0].captionKey, scene.cameras[0].captionParams)}
            </div>
          </div>
          <EmissionTotalsPanel />
        </section>

        <section className="demo-right">
          <div className="map-wrap">
            <MapView selectedId={selectedId} onSelect={handleSelect} />
            <EmissionPanel />
            <div className="hud-column">
              {selected && (
                <TrackDetails track={selected} hiddenByFilter={false} onClear={() => select(null)} />
              )}
            </div>
            {connectionHud}
          </div>
        </section>
      </main>

      {footer}
    </div>
  );
}
