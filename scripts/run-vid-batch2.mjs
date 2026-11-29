#!/usr/bin/env node
// Authorized Phase 2 Batch-2 runner for 3 climax 768P Metaso MiniMax-H3 shots:
//   - EP01-S03-VID01 (door_anomaly, 6s, native ambience)
//   - EP01-S06-VID01 (crossroads, 6s, native ambience)
//   - EP01-S08-VID01 (ending_meeting, 8s, native Mandarin dialogue with VOICE-001-master-r2)
// Strictly enforces: owner approval flag, official OSS SDK, no signed URLs/tokens in logs,
// max 1 attempt per shot, zero silent retries.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { stageAssetToPrivateOss } from '../providers/oss/oss-staging.mjs';
import {
  buildMetasoPayload,
  submitMetasoVideoJob,
  pollMetasoVideoJob,
  downloadCompletedVideo,
  METASO_DEFAULT_BASE_URL
} from '../providers/video/metaso-h3.mjs';

function loadDotEnv() {
  const candidates = ['.env', '/Users/yul/work/games/existence-paradox/.env'];
  const filePath = candidates.find((p) => existsSync(p));
  if (!filePath) throw new Error('No .env file found for OSS/Metaso credentials');
  const env = { ...process.env };
  const raw = readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim();
    if (!(k in env) || env[k] === '') env[k] = v;
  }
  return env;
}

function ffprobeSummary(filePath) {
  const res = spawnSync(
    'ffprobe',
    [
      '-v', 'error',
      '-protocol_whitelist', 'file',
      '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,sample_rate,channels',
      '-of', 'json',
      filePath
    ],
    { encoding: 'utf8' }
  );
  if (res.status !== 0) return { ok: false, error: res.stderr };
  return { ok: true, data: JSON.parse(res.stdout) };
}

async function main() {
  if (!process.argv.includes('--approve-batch2')) {
    console.error('Refusing live OSS/Metaso batch without --approve-batch2 flag.');
    process.exit(2);
  }

  const env = loadDotEnv();
  const apiKey = env.METASO_API_KEY;
  if (!apiKey) throw new Error('METASO_API_KEY missing in .env');

  // 1. Stage approved local references to private OSS (ephemeral signed GET, never persisted)
  const toStage = [
    { asset_id: 'LOC-003-r1', localPath: 'assets/inbox/LOC-003/LOC-003-r1.png' },
    { asset_id: 'LOC-004-r1', localPath: 'assets/inbox/LOC-004/LOC-004-r1.png' },
    { asset_id: 'CHAR-002-r2', localPath: 'assets/inbox/CHAR-002/CHAR-002-r2.png' },
    { asset_id: 'VOICE-001-master-r2', localPath: 'assets/inbox/voice/VOICE-001-master-r2.wav' }
  ];

  const stagedUrls = new Map();
  const ossReceipts = [];
  for (const item of toStage) {
    const out = stageAssetToPrivateOss({ localPath: item.localPath, env, approved: true });
    stagedUrls.set(item.asset_id, out.ephemeralSignedUrl);
    ossReceipts.push({ asset_id: item.asset_id, local_path: item.localPath, ...out.receipt });
    console.log(`OSS staged ${item.asset_id}: key=${out.receipt.object_key} http=${out.receipt.reachability_http_status} dedup=${out.receipt.deduplicated}`);
  }

  // 2. Build & submit 3 approved 768P Metaso MiniMax-H3 jobs (1 attempt each)
  const specs = [
    {
      assetId: 'EP01-S03-VID01',
      sceneId: 'door_anomaly',
      outputPath: 'assets/generated/video/EP01-S03-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S03-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Realistic 35mm cinematic slow push-in toward the biometric smart lock on the dark apartment front door in cool gray-blue dawn light. The subtle red status LED on the door lock pulses quietly in the dim entryway. Native ambient audio only: hushed apartment silence, faint electronic lock hum, and a sudden muffled smartphone vibration nearby. No dialogue, no background music, no text overlay.',
        resolution: '768P',
        duration: 6,
        ratio: '16:9',
        audioMode: 'native_ambience',
        firstFrameUrl: stagedUrls.get('LOC-003-r1')
      })
    },
    {
      assetId: 'EP01-S06-VID01',
      sceneId: 'crossroads',
      outputPath: 'assets/generated/video/EP01-S06-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S06-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Tense low-angle 35mm thriller shot inside a dimly lit apartment entryway facing the closed front door at dawn. Subtle light shifts beneath the door gap as a silhouette approaches outside in the corridor. Native ambient audio only: a soft distant elevator arrival chime down the hallway, followed by slow, steady, unhurried footsteps walking toward the door and stopping right outside. No dialogue, no background music, no text overlay.',
        resolution: '768P',
        duration: 6,
        ratio: '16:9',
        audioMode: 'native_ambience',
        firstFrameUrl: stagedUrls.get('LOC-003-r1')
      })
    },
    {
      assetId: 'EP01-S08-VID01',
      sceneId: 'ending_meeting',
      outputPath: 'assets/generated/video/EP01-S08-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S08-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Realistic 35mm cinematic medium close-up of the East Asian young woman in the charcoal raincoat standing under a convenience store awning on a misty gray dawn street corner. She looks urgently into camera with restrained shock and fear, whispering clearly in natural Mandarin Chinese using the reference voice: "别回头，千万别惊动他。你现在正站在马路对面，拿着备用钥匙，看着我们。" In the blurred foggy street behind her, a lone dark-coated figure stands still across the crosswalk. Subtle wet city dawn ambience, no background music, no text overlay, single consistent female voice.',
        resolution: '768P',
        duration: 8,
        ratio: '16:9',
        audioMode: 'native_reference_dialogue',
        referenceImageUrls: [stagedUrls.get('CHAR-002-r2'), stagedUrls.get('LOC-004-r1')],
        referenceAudioUrls: [stagedUrls.get('VOICE-001-master-r2')]
      })
    }
  ];

  const submitted = [];
  for (const job of specs) {
    const sub = await submitMetasoVideoJob({
      baseUrl: METASO_DEFAULT_BASE_URL,
      apiKey,
      payload: job.payload,
      intentFile: job.intentFile,
      assetId: job.assetId,
      approved: true
    });
    console.log(`Submitted ${job.assetId}: task_id=${sub.taskId}`);
    submitted.push({ ...job, taskId: sub.taskId });
  }

  // 3. Poll all 3 jobs in parallel and download locally
  const deliverables = await Promise.all(
    submitted.map(async (job) => {
      const polled = await pollMetasoVideoJob({
        baseUrl: METASO_DEFAULT_BASE_URL,
        apiKey,
        taskId: job.taskId,
        intervalMs: 8000,
        maxPolls: 45
      });
      console.log(`Completed ${job.assetId}: status=${polled.status}`);
      const dl = await downloadCompletedVideo({
        downloadUrl: polled.downloadUrl,
        outputPath: job.outputPath
      });
      const probe = ffprobeSummary(job.outputPath);
      console.log(`Downloaded ${job.assetId}: ${dl.sizeBytes} bytes sha256=${dl.sha256}`);
      return {
        asset_id: job.assetId,
        scene_id: job.sceneId,
        task_id: job.taskId,
        resolution: job.payload.resolution,
        duration: job.payload.duration,
        usage: polled.usage ?? null,
        output_path: job.outputPath,
        size_bytes: dl.sizeBytes,
        sha256: dl.sha256,
        ffprobe: probe
      };
    })
  );

  mkdirSync('docs/media/handoffs/video', { recursive: true });
  writeFileSync(
    'docs/media/handoffs/video/VID-203-batch2.json',
    JSON.stringify(
      {
        task_id: 'VID-203-batch2',
        status: 'review',
        provider: 'metaso',
        model: 'MiniMax-H3',
        transport: 'direct_http',
        comfyui_used: false,
        oss_staged_assets: ossReceipts,
        deliverables
      },
      null,
      2
    ) + '\n'
  );
  console.log('Saved docs/media/handoffs/video/VID-203-batch2.json');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
