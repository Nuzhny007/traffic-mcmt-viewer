import { useCallback, useEffect } from 'react';

import { ControlPanel } from './components/ControlPanel';
import { EmissionPanel } from './components/EmissionPanel';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { MapView } from './components/MapView';
import { TrackDetails } from './components/TrackDetails';
import { appConfig } from './config';
import { DemoApp } from './demo/DemoApp';
import { ALL_CLASSES } from './domain/classes';
import { matchesFilter } from './domain/filter';
import { useFps } from './hooks/useFps';
import { useSelectedTrack } from './hooks/useSelectedTrack';
import type { MessageKey } from './i18n';
import { useTranslation } from './i18n/useTranslation';
import { startFeed, stopFeed } from './net/feed';
import { useTrackingStore } from './store/trackingStore';
import { startViewSync, useViewStore } from './store/viewStore';
import type { ConnectionStatus } from './types/tracking';

const STATUS_KEY: Record<ConnectionStatus, MessageKey> = {
  idle: 'status.idle',
  connecting: 'status.connecting',
  open: 'status.open',
  closed: 'status.closed',
};

const STATUS_CLASS: Record<ConnectionStatus, string> = {
  idle: 'status-idle',
  connecting: 'status-connecting',
  open: 'status-online',
  closed: 'status-offline',
};

/** Digits 1–6 toggle classes; H/Z toggle layers; Esc clears the selection. */
function useViewShortcuts(clearSelection: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (event.key === 'Escape') {
          target.blur();
        }
        return;
      }

      if (/^[1-9]$/.test(event.key)) {
        const className = ALL_CLASSES[Number(event.key) - 1];
        if (className) {
          const view = useViewStore.getState();
          if (event.shiftKey) {
            view.onlyClass(className);
          } else {
            view.toggleClass(className);
          }
        }
        return;
      }

      const view = useViewStore.getState();
      switch (event.key.toLowerCase()) {
        case 'h':
          view.setShowTrails(!view.showTrails);
          break;
        case 'z':
          view.setShowZones(!view.showZones);
          break;
        case 'escape':
          view.setQuery('');
          clearSelection();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection]);
}

export function App() {
  const isDemo = new URLSearchParams(window.location.search).has('demo');
  const { t } = useTranslation();
  const fps = useFps();
  const selectedId = useTrackingStore((state) => state.selectedId);
  const select = useTrackingStore((state) => state.select);
  const connection = useTrackingStore((state) => state.connection);
  const reconnectAttempt = useTrackingStore((state) => state.reconnectAttempt);
  const zones = useTrackingStore((state) => state.zones);
  const trackCount = useTrackingStore((state) => state.trackCount);
  const messageRate = useTrackingStore((state) => state.messageRate);
  const view = useViewStore();

  const selected = useSelectedTrack(selectedId);
  const hiddenByFilter = selected !== null && !matchesFilter(selected, view);

  useEffect(() => {
    if (isDemo) {
      return undefined; // DemoApp owns the feed lifecycle.
    }
    startFeed();
    const stopViewSync = startViewSync();
    return () => {
      stopViewSync();
      stopFeed();
    };
  }, [isDemo]);

  const handleSelect = useCallback(
    (id: number | null) => select(id),
    [select],
  );
  const clearSelection = useCallback(() => select(null), [select]);

  useViewShortcuts(clearSelection);

  if (isDemo) {
    return <DemoApp />;
  }

  const statusText =
    connection === 'closed' && reconnectAttempt > 0
      ? `${t(STATUS_KEY[connection])} · ${reconnectAttempt}`
      : t(STATUS_KEY[connection]);

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          TrafficMCMT <span>Viewer</span>
        </div>
        <span className="badge">{t('app.badge')}</span>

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
        <div
          className={`status ${STATUS_CLASS[connection]}`}
          title={appConfig.wsUrl}
        >
          <i /> {statusText}
        </div>
        <LanguageSwitcher />
      </header>

      <main className="map-wrap">
        <MapView selectedId={selectedId} onSelect={handleSelect} />

        <div className="hud hud-hint">{t('app.hint')}</div>

        <EmissionPanel />

        <div className="hud-column">
          <ControlPanel />
          {selected && (
            <TrackDetails
              track={selected}
              hiddenByFilter={hiddenByFilter}
              onClear={clearSelection}
            />
          )}
        </div>

        {connection !== 'open' && (
          <div className="hud hud-connection">
            <div className="hud-title">{t('connection.title')}</div>
            <div className="hud-url">{appConfig.wsUrl}</div>
            <div className="hud-muted">
              {connection === 'connecting'
                ? t('connection.connecting')
                : connection === 'closed'
                  ? t('connection.reconnecting', { attempt: reconnectAttempt })
                  : t('connection.notStarted')}
            </div>
            <div className="hud-muted">
              {t('connection.backend')} <code>trafficmcmt_map_gateway</code>
            </div>
            <div className="hud-muted">
              {t('connection.mock')} <code>npm run mock</code>
            </div>
          </div>
        )}
      </main>

      <footer className="app-footer">
        <span>deck.gl 9 · MapLibre GL JS · React 18</span>
        <span>{t('app.footer.stream', { ttl: appConfig.trackTtlMs / 1000 })}</span>
      </footer>
    </div>
  );
}
