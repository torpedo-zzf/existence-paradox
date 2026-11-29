#!/usr/bin/env node
// Authorized Phase 2 Batch-3 runner for the final 3 remaining static scenes (8/8 full video):
//   - EP01-S02-VID01 (terminal_check, 6s, native ambience)
//   - EP01-S04-VID01 (clinic_clue, 6s, native ambience)
//   - EP01-S07-VID01 (ending_archive, 6s, native ambience: unlock chime + handle slowly depressing)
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
  if (!process.argv.includes('--approve-batch3')) {
    console.error('Refusing live OSS/Metaso batch without --approve-batch3 flag.');
    process.exit(2);
  }

  const env = loadDotEnv();
  const apiKey = env.METASO_API_KEY;
  if (!apiKey) throw new Error('METASO_API_KEY missing in .env');

  const toStage = [
    { asset_id: 'LOC-002-r2', localPath: 'assets/inbox/LOC-002/LOC-002-r2.png' },
    { asset_id: 'LOC-003-r1', localPath: 'assets/inbox/LOC-003/LOC-003-r1.png' }
  ];

  const stagedUrls = new Map();
  const ossReceipts = [];
  for (const item of toStage) {
    const out = stageAssetToPrivateOss({ localPath: item.localPath, env, approved: true });
    stagedUrls.set(item.asset_id, out.ephemeralSignedUrl);
    ossReceipts.push({ asset_id: item.asset_id, local_path: item.localPath, ...out.receipt });
    console.log(`OSS staged ${item.asset_id}: key=${out.receipt.object_key} http=${out.receipt.reachability_http_status} dedup=${out.receipt.deduplicated}`);
  }

  const specs = [
    {
      assetId: 'EP01-S02-VID01',
      sceneId: 'terminal_check',
      outputPath: 'assets/generated/video/EP01-S02-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S02-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Realistic 35mm cinematic slow push-in on the oak living room desk at dawn in a quiet 2042 apartment. Soft cool gray morning light shifts across the dark felt desk mat as the compact hinged folding terminal gently wakes with a subtle pale amber indicator glow, casting soft reflections on the unmarked ceramic mug. Native ambient audio only: quiet apartment dawn room tone, soft electronic wake chime, faint cooling hum. No dialogue, no background music, no text overlay.',
        resolution: '768P',
        duration: 6,
        ratio: '16:9',
        audioMode: 'native_ambience',
        firstFrameUrl: stagedUrls.get('LOC-002-r2')
      })
    },
    {
      assetId: 'EP01-S04-VID01',
      sceneId: 'clinic_clue',
      outputPath: 'assets/generated/video/EP01-S04-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S04-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Tight cinematic handheld 35mm thriller shot angling slightly closer over the desk folding terminal in dim cool gray dawn light. A subtle pale cyan glow pulses softly across the desk surface while distant city morning mist drifts past the side window. Native ambient audio only: tense quiet room silence, faint electronic decryption click, followed by a sudden persistent smartphone buzz off-screen. No dialogue, no background music, no text overlay.',
        resolution: '768P',
        duration: 6,
        ratio: '16:9',
        audioMode: 'native_ambience',
        firstFrameUrl: stagedUrls.get('LOC-002-r2')
      })
    },
    {
      assetId: 'EP01-S07-VID01',
      sceneId: 'ending_archive',
      outputPath: 'assets/generated/video/EP01-S07-VID01-768p.mp4',
      intentFile: 'docs/media/handoffs/video/EP01-S07-VID01.intent.json',
      payload: buildMetasoPayload({
        prompt:
          'Chilling static 35mm suspense shot of the closed modern apartment front door and biometric smart lock in dim cold dawn light. Suddenly the smart lock status light turns crisp green with a soft electronic unlock beep, and the metallic door handle slowly, deliberately depresses downward in complete silence as the door begins to crack open. Native ambient audio only: quiet room silence, soft electronic unlock chime, subtle metallic latch click and slow handle turn. No dialogue, no background music, no text overlay.',
        resolution: '768P',
        duration: 6,
        ratio: '16:9',
        audioMode: 'native_ambience',
        firstFrameUrl: stagedUrls.get('LOC-003-r1')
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
    'docs/media/handoffs/video/VID-203-batch3.json',
    JSON.stringify(
      {
        task_id: 'VID-203-batch3',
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
  console.log('Saved docs/media/handoffs/video/VID-203-batch3.json');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
