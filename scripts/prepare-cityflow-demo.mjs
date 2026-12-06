#!/usr/bin/env node
// Builds the four-camera CityFlow S02 demo assets.
//
//   node scripts/prepare-cityflow-demo.mjs
//
// Produces:
//   public/demo/cityflow-s02-c006.mp4 .. c009.mp4
//      125 s of each camera, trimmed to the same protocol-time window so the
//      four videos stay in step with the shared replay timestamps.
//   build/datasets/cityflow_s02_demo/gt_tracklets.jsonl
//      the same 125 s window of CityFlow GT tracklets (one file, four cameras).
//   build/datasets/cityflow_s02_demo/global_ids.jsonl
//      cross-camera global ids from the res101_384 association run, so the
//      map draws one marker per car and every camera shows the same id.
//
// The CityFlow `cam_timestamp/S02.txt` offsets are camera start times relative
// to the scenario clock: camera video position `t` corresponds to protocol
// timestamp `t + offset`. Trimming each clip at `start - offset` makes video
// position 0 equal to the scene epoch (30 s below) for all four cameras.
//
// Flags: --source <S02 dir>, --tracklets <gt_tracklets.jsonl>,
//        --association <associate_cluster.jsonl>, --out <dataset dir>,
//        --public <public/demo dir>, --start <s> (30), --duration <s> (125),
//        --crf <n> (24), --skip-video, --skip-tracklets.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mttRoot = path.resolve(root, '..', 'TrafficMCMT');

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const has = (name) => argv.includes(`--${name}`);

const sourceDir = path.resolve(
  flag('source', 'C:/work/dataset/CityFlow/archive/validation/S02'),
);
const trackletsPath = path.resolve(
  flag('tracklets', path.join(mttRoot, 'build/datasets/cityflow_s02_map/gt_tracklets.jsonl')),
);
const associationPath = path.resolve(
  flag(
    'association',
    path.join(mttRoot, 'build/datasets/cityflow_s02_mtmc_384/associate_cluster.jsonl'),
  ),
);
const outDir = path.resolve(flag('out', path.join(mttRoot, 'build/datasets/cityflow_s02_demo')));
const publicDir = path.resolve(flag('public', path.join(root, 'public/demo')));
const startS = Number(flag('start', '30'));
const durationS = Number(flag('duration', '125'));
const crf = flag('crf', '24');
const skipVideo = has('skip-video');
const skipTracklets = has('skip-tracklets');

const ORIENTATION_ORIGIN = { lat: 42.491916, lon: -90.723723 };
const METERS_PER_DEGREE_LAT = 111320.0;

const CAMERAS = [{ suffix: 'c006' }, { suffix: 'c007' }, { suffix: 'c008' }, { suffix: 'c009' }];

if (!(startS >= 0) || !(durationS > 0)) {
  throw new Error('expected --start >= 0 and --duration > 0');
}

/** Start offset of every CityFlow camera, seconds relative to the scenario. */
function loadCameraOffsets() {
  const timestampPath = path.resolve(sourceDir, '..', '..', 'cam_timestamp', 'S02.txt');
  const offsets = new Map();
  if (existsSync(timestampPath)) {
    for (const line of readFileSync(timestampPath, 'utf8').split(/\r?\n/)) {
      const match = line.trim().match(/^(\S+)\s+([0-9.+-]+)$/);
      if (match) {
        offsets.set(match[1], Number(match[2]));
      }
    }
  }
  for (const camera of CAMERAS) {
    if (!offsets.has(camera.suffix)) {
      throw new Error(`camera ${camera.suffix} missing from ${timestampPath}`);
    }
  }
  return offsets;
}

function encodeVideos(offsets) {
  if (!existsSync(path.join(sourceDir, CAMERAS[0].suffix))) {
    throw new Error(`CityFlow S02 directory not found: ${sourceDir}`);
  }
  mkdirSync(publicDir, { recursive: true });

  for (const camera of CAMERAS) {
    const input = path.join(sourceDir, camera.suffix, 'vdo.avi');
    const output = path.join(publicDir, `cityflow-s02-${camera.suffix}.mp4`);
    if (!existsSync(input)) {
      throw new Error(`video not found: ${input}`);
    }
    // The camera clip starts `offset` seconds after the shared scenario clock.
    const seek = Math.max(0, startS - offsets.get(camera.suffix));
    console.log(
      `video ${camera.suffix}: seek ${seek.toFixed(3)}s, ${durationS}s -> ${path.relative(root, output)}`,
    );
    const result = spawnSync('ffmpeg', [
      '-y',
      '-v', 'error',
      '-ss', seek.toFixed(3),
      '-i', input,
      '-t', String(durationS),
      '-an',
      '-vf', 'scale=1280:720:flags=lanczos',
      '-c:v', 'libx264',
      '-crf', crf,
      '-preset', 'medium',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      output,
    ], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (result.status !== 0) {
      throw new Error(`ffmpeg failed for ${camera.suffix} (exit ${result.status})`);
    }
  }
}

const MAX_U64 = (1n << 64n) - 1n;
const FNV_OFFSET = 1469598103934665603n;
const FNV_PRIME = 1099511628211n;
const textEncoder = new TextEncoder();

function fnv1a(hash, bytes) {
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MAX_U64;
  }
  return hash;
}

function u64le(value) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}

/** Mirror of `tmcmt::MakeTrackletId` (FNV-1a over the identity tuple). */
function trackletHash(sessionId, camera, localTrackId, sequence) {
  let hash = FNV_OFFSET;
  const session = textEncoder.encode(sessionId);
  const cam = textEncoder.encode(camera);
  hash = fnv1a(hash, u64le(session.length));
  hash = fnv1a(hash, session);
  hash = fnv1a(hash, u64le(cam.length));
  hash = fnv1a(hash, cam);
  hash = fnv1a(hash, u64le(localTrackId));
  hash = fnv1a(hash, u64le(sequence));
  return hash === 0n ? 1n : hash;
}

/** Reads `associate_cluster.jsonl` without losing 64-bit tracklet ids. */
function loadGlobalIds() {
  if (!existsSync(associationPath)) {
    throw new Error(`association output not found: ${associationPath}`);
  }
  const ids = new Map();
  for (const line of readFileSync(associationPath, 'utf8').split(/\r?\n/)) {
    // JSON.parse would round the uint64 tracklet id through a double.
    const match = line.match(/"tracklet"\s*:\s*"?(\d+)"?.*?"global_id"\s*:\s*(\d+)/);
    if (match) {
      ids.set(match[1], Number(match[2]));
    }
  }
  if (ids.size === 0) {
    throw new Error(`no tracklet assignments in ${associationPath}`);
  }
  return ids;
}

function rounded(value) {
  return Number(value.toFixed(9));
}

async function prepareTracklets() {
  if (!existsSync(trackletsPath)) {
    throw new Error(`GT tracklets not found: ${trackletsPath}`);
  }
  mkdirSync(outDir, { recursive: true });

  const startMs = Math.round(startS * 1000);
  const endMs = startMs + Math.round(durationS * 1000);
  const globalIds = loadGlobalIds();
  let nextFallbackId = Math.max(0, ...globalIds.values()) + 1;

  const outputPath = path.join(outDir, 'gt_tracklets.jsonl');
  const idsPath = path.join(outDir, 'global_ids.jsonl');
  const output = [];
  const idLines = [];
  let tracks = 0;
  let observations = 0;

  const reader = createInterface({
    input: createReadStream(trackletsPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of reader) {
    if (!line.trim()) {
      continue;
    }
    const record = JSON.parse(line);
    const kept = (record.observations ?? []).filter((observation) => {
      const timestamp = Number(observation.timestamp_ms);
      return timestamp >= startMs && timestamp <= endMs;
    });
    if (kept.length === 0) {
      continue;
    }

    const hash = trackletHash(
      record.session_id,
      record.camera_id,
      record.local_track_id,
      record.sequence ?? '0',
    ).toString();
    const globalId = globalIds.get(hash) ?? nextFallbackId++;
    idLines.push(JSON.stringify({
      session_id: record.session_id,
      camera: record.camera_id,
      local_track_id: Number(record.local_track_id),
      global_id: globalId,
    }));

    // Keep the embedding: the gateway decodes every tracklet through the
    // protobuf schema, which rejects an absent/empty embedding message.
    output.push(JSON.stringify({
      ...record,
      begin_ms: String(kept[0].timestamp_ms),
      end_ms: String(kept[kept.length - 1].timestamp_ms),
      observations: kept,
    }));
    tracks += 1;
    observations += kept.length;
  }

  writeFileSync(outputPath, `${output.join('\n')}\n`, 'utf8');
  writeFileSync(idsPath, `${idLines.join('\n')}\n`, 'utf8');
  console.log(
    `tracklets: ${tracks} tracks / ${observations} observations in ` +
      `${startS}..${startS + durationS}s -> ${path.relative(root, outputPath)}`,
  );
  console.log(`global ids: ${path.relative(root, idsPath)}`);

  // Control points for the browser overlays. Picking the GT ground centres
  // nearest to four spread targets keeps the DLT well conditioned and exactly
  // consistent with the calibration used to produce `world`.
  const targets = [
    [0.15, 0.62],
    [0.85, 0.62],
    [0.85, 0.98],
    [0.15, 0.98],
  ];
  const controlPoints = new Map();
  for (const line of output) {
    const record = JSON.parse(line);
    const list = controlPoints.get(record.camera_id) ?? [];
    for (const observation of record.observations) {
      const world = observation.world;
      if (!world?.valid) {
        continue;
      }
      list.push({
        px: (observation.bbox.x + observation.bbox.w / 2) / 1920,
        py: (observation.bbox.y + observation.bbox.h) / 1080,
        east: world.x,
        north: world.y,
      });
    }
    controlPoints.set(record.camera_id, list);
  }

  const metersPerDegreeLon =
    METERS_PER_DEGREE_LAT * Math.cos((ORIENTATION_ORIGIN.lat * Math.PI) / 180);
  console.log('\nDemo control points (paste into CITYFLOW_S02_DEMO in src/demo/demoData.ts):');
  for (const camera of CAMERAS) {
    const points = controlPoints.get(`cf-s02-${camera.suffix}`) ?? [];
    console.log(`  ${camera.suffix}:`);
    for (const [tx, ty] of targets) {
      const point = points.reduce((best, candidate) => {
        const distance = (candidate.px - tx) ** 2 + (candidate.py - ty) ** 2;
        const bestDistance = (best.px - tx) ** 2 + (best.py - ty) ** 2;
        return distance < bestDistance ? candidate : best;
      });
      console.log(
        `    { lat: ${rounded(ORIENTATION_ORIGIN.lat + point.north / METERS_PER_DEGREE_LAT)}, ` +
          `lon: ${rounded(ORIENTATION_ORIGIN.lon + point.east / metersPerDegreeLon)}, ` +
          `px: ${rounded(point.px)}, py: ${rounded(point.py)} },`,
      );
    }
  }
}

if (!skipVideo) {
  encodeVideos(loadCameraOffsets());
}
if (!skipTracklets) {
  await prepareTracklets();
}
