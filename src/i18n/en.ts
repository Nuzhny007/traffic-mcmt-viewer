/**
 * English UI strings. This catalogue is the source of truth for message keys:
 * `ru.ts` is typed against it, so a missing or misspelled key fails typecheck.
 *
 * Placeholders use `{name}` and are filled in by `translate()`.
 */
export const en = {
  'common.reset': 'reset',

  'status.idle': 'idle',
  'status.connecting': 'connecting',
  'status.open': 'online',
  'status.closed': 'offline',

  'language.label': 'Interface language',

  'app.badge': 'stage 5 · filters and layers',
  'app.hint': 'LMB — select track · 1–6 — classes · H/Z — layers · Esc — reset',
  'app.footer.stream': 'WS stream 10 Hz · TTL {ttl} s · Gaussian puff (HBEFA)',

  'connection.title': 'WebSocket',
  'connection.connecting': 'Connecting…',
  'connection.reconnecting': 'Reconnecting (attempt {attempt})…',
  'connection.notStarted': 'Connection not started',
  'connection.backend': 'Backend:',
  'connection.mock': 'or mock:',

  'metric.fps': 'FPS',
  'metric.tracks': 'Tracks',
  'metric.messages': 'Msg/s',
  'metric.cameras': 'Cameras',

  'controls.title': 'Layers and filters',
  'controls.resetTitle': 'Reset filters',
  'controls.classTitle': '{label} — key {key}, double-click: only this class',
  'controls.cameraTitle': 'Camera: filter by zone',
  'controls.trails': 'Track trails',
  'controls.zones': 'Camera zones',
  'controls.minSpeed': 'Min. speed',
  'controls.searchPlaceholder': 'track #',
  'controls.searchAria': 'Find track by number',
  'controls.search': 'find',
  'controls.clearSearchTitle': 'Reset search',
  'controls.notFound': 'track #{id} not found',
  'controls.shown': 'showing {visible} of {total}',

  'unit.kmh': 'km/h',
  'unit.ugm3': 'µg/m³',
  'unit.g': 'g',
  'unit.kg': 'kg',
  'unit.gs': 'g/s',

  'emissions.title': 'Concentrations',
  'emissions.toggle': 'Show layer',
  'emissions.pollutantAria': 'Pollutant',
  'emissions.opacity': 'opacity',
  'emissions.max': 'max',
  'emissions.p95': 'p95',
  'emissions.mean': 'mean',
  'emissions.noField': 'no {label} field',
  'emissions.grid': 'grid {cols}×{rows}',
  'emissions.age': '{seconds} s ago',
  'emissions.frame': 'frame {time}',

  'pollutant.NOx': 'Nitrogen oxides',
  'pollutant.CO': 'Carbon monoxide',
  'pollutant.PM2.5': 'Fine particulate matter',
  'pollutant.PM10': 'Coarse particulate matter',
  'pollutant.CO2': 'Carbon dioxide',

  'class.car': 'Car',
  'class.truck': 'Truck',
  'class.bus': 'Bus',
  'class.person': 'Pedestrian',
  'class.bike': 'Bicycle',
  'class.unknown': 'Other',

  'track.title': 'Track #{id}',
  'track.class': 'Class',
  'track.camera': 'Camera',
  'track.position': 'Position',
  'track.speed': 'Speed',
  'track.trailPoints': 'Trail points',
  'track.updated': 'Updated',
  'track.updatedAgo': '{seconds} s ago',
  'track.hiddenNote': 'hidden by the current filter — not shown on the map',
  'track.clear': 'Clear selection',

  'demo.badge.single': 'demo · air monitoring from a traffic camera',
  'demo.badge.dual': 'demo · two synchronised cameras · air monitoring',
  'demo.badge.multi': 'demo · {count} synchronised cameras · air monitoring',
  'demo.stage.tracks': 'Stage 1 · Object detection and tracking',
  'demo.stage.nox': 'Stage 2 · NOx concentrations over the road',
  'demo.stage.pm25': 'Stage 3 · PM2.5 concentrations',
  'demo.stage.final': 'Stage 4 · Total emissions by type',
  'demo.footer.stream':
    'WS stream 10 Hz · Gaussian puff (HBEFA) · real-time concentrations and cumulative emissions',
  'demo.connection.waiting': 'Waiting for the stream…',
  'demo.videoUnavailable': 'Video unavailable: {url}',
  'demo.overlaySpeed': '#{id} · {speed} km/h',
  'demo.caption.aire':
    'Camera cam-01 · Aire, FR · MCMT tracking + back-projection onto the frame',
  'demo.caption.auburn1': 'Camera cam-01 · Auburn, AL · Toomer’s Corner',
  'demo.caption.auburn2': 'Camera cam-02 · Auburn, AL · College St',
  'demo.caption.cityflow': 'Camera {camera} · CityFlow S02 · shared intersection',

  'totals.title': 'Emissions · HBEFA, cumulative since stream start',
  'totals.total': 'Total emitted:',
  'totals.rate': '+{value} g/s',
} as const;

export type Messages = Record<keyof typeof en, string>;
export type MessageKey = keyof typeof en;
