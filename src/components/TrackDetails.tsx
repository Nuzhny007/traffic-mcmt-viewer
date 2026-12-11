import { nowMs } from '../domain/clock';
import { classColor, classLabel } from '../domain/classes';
import { useTranslation } from '../i18n/useTranslation';
import type { LiveTrack } from '../net/trackBuffer';

interface TrackDetailsProps {
  track: LiveTrack;
  /** True when the current filter hides this track from the map. */
  hiddenByFilter: boolean;
  onClear: () => void;
}

export function TrackDetails({ track, hiddenByFilter, onClear }: TrackDetailsProps) {
  const { t } = useTranslation();
  const [r, g, b] = classColor(track.className);

  return (
    <aside className="hud hud-details">
      <div className="hud-title">{t('track.title', { id: track.id })}</div>
      <dl>
        <dt>{t('track.class')}</dt>
        <dd>
          <span className="legend-dot" style={{ backgroundColor: `rgb(${r}, ${g}, ${b})` }} />
          {classLabel(track.className, t)}
        </dd>
        <dt>{t('track.camera')}</dt>
        <dd>CAM {track.cameraId}</dd>
        <dt>{t('track.position')}</dt>
        <dd>
          {track.position[1].toFixed(5)}, {track.position[0].toFixed(5)}
        </dd>
        <dt>{t('track.speed')}</dt>
        <dd>
          {track.speedKmh.toFixed(1)} {t('unit.kmh')}
        </dd>
        <dt>{t('track.trailPoints')}</dt>
        <dd>{track.trail.length}</dd>
        <dt>{t('track.updated')}</dt>
        <dd>
          {t('track.updatedAgo', {
            seconds: ((nowMs() - track.lastSeen) / 1000).toFixed(1),
          })}
        </dd>
      </dl>
      {hiddenByFilter && (
        <div className="hud-muted details-note">{t('track.hiddenNote')}</div>
      )}
      <button type="button" onClick={onClear}>
        {t('track.clear')}
      </button>
    </aside>
  );
}
