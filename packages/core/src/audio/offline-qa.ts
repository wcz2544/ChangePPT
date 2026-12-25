import type { AudioCueDef, DeckDef } from '../authoring/types.js';
import { buildTimeline } from '../player/clock.js';
import { AUDIO_SAMPLE_RATE, AudioBufferBank } from './bank.js';
import {
  createMasteringBus,
  isValidBedId,
  isValidFoleyId,
  isValidSynthId,
  planFoleyBurst,
  resolveCueOffsetSec,
} from './engine.js';
import { DEFAULT_MASTERING_PARAMS, type BedId, type OfflineAudioQAReport } from './types.js';

function rmsToDbfs(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 1e-10) return -140;
  return 20 * Math.log10(rms);
}

/**
 * Deterministic OfflineAudioContext (2ch, 48 kHz) QA verifier.
 * Derives its schedule directly from `buildTimeline(deck)` using sequential scene traversal
 * with compressed hold windows (keeping total render compact ~6–10s), sequential bed crossfades
 * (with real bedless fade-outs — never piling all beds simultaneously), honoring `beatId`,
 * `trigger`, and `offsetSec`/`offsetTicks`, plus a natural decay tail into silence.
 */
export async function renderOfflineAudioQA(deck: DeckDef): Promise<OfflineAudioQAReport> {
  const OfflineCtxCtor =
    (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext ||
    (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;

  if (!OfflineCtxCtor) {
    return {
      supported: false,
      passed: false,
      sampleRate: AUDIO_SAMPLE_RATE,
      channels: 2,
      durationSec: 0,
      activeWindowSec: [0, 0],
      silenceWindowSec: [0, 0],
      allFinite: false,
      peak: 0,
      activeRmsDbfs: -140,
      silenceRmsDbfs: -140,
      cueCount: 0,
      bedCount: 0,
      families: { foley: 0, synth: 0, bed: 0 },
      irReady: { hall: false, room: false },
      error: 'OfflineAudioContext unavailable in this browser.',
    };
  }

  const timeline = buildTimeline(deck);
  let declaredCueCount = 0;
  let totalBeats = 0;
  for (const sc of timeline.scenes) {
    declaredCueCount += sc.def.audio?.length ?? 0;
    totalBeats += sc.beats.length;
  }
  const totalTransitions = timeline.transitions.length;

  // Compact compressed hold windows so active window stays ~2.0–6.2s even for 13+ scene decks
  const beatWindowSec = totalBeats > 0 ? Math.max(0.16, Math.min(0.65, 4.8 / totalBeats)) : 0.5;
  const trWindowSec = 0.12;
  const leadInSec = 0.08;

  // Precompute exact compressed timeline slots directly from buildTimeline(deck)
  interface ScheduledSceneSlot {
    scene: typeof timeline.scenes[number];
    startSec: number;
    endSec: number;
    beatStarts: Map<string, number>;
    trStartSec: number | null;
    trEndSec: number | null;
  }
  const slots: ScheduledSceneSlot[] = [];
  let cursorSec = leadInSec;
  for (const sc of timeline.scenes) {
    const startSec = cursorSec;
    const beatStarts = new Map<string, number>();
    for (const bt of sc.beats) {
      beatStarts.set(bt.id, cursorSec);
      cursorSec += beatWindowSec;
    }
    const endSec = cursorSec;
    let trStartSec: number | null = null;
    let trEndSec: number | null = null;
    if (sc.exitTransition) {
      trStartSec = cursorSec;
      cursorSec += trWindowSec;
      trEndSec = cursorSec;
    }
    slots.push({ scene: sc, startSec, endSec, beatStarts, trStartSec, trEndSec });
  }

  const activeEndSec =
    declaredCueCount > 0 ? Math.max(1.4, cursorSec + 0.15) : Math.max(1.6, totalTransitions * trWindowSec + 1.0);
  // Wait long enough for natural reverb tail decay & fade-out after sources stop
  const silenceStartSec = activeEndSec + 4.9;
  const totalSec = silenceStartSec + 1.0;
  const totalFrames = Math.ceil(totalSec * AUDIO_SAMPLE_RATE);

  const offline = new OfflineCtxCtor(2, totalFrames, AUDIO_SAMPLE_RATE);
  const bank = new AudioBufferBank(AUDIO_SAMPLE_RATE);
  const bus = createMasteringBus(offline, bank, DEFAULT_MASTERING_PARAMS);
  const irReady = {
    hall: Boolean(bus.hallConvolver.buffer && bus.hallConvolver.buffer.length > 0),
    room: Boolean(bus.roomConvolver.buffer && bus.roomConvolver.buffer.length > 0),
  };

  let foleyCount = 0;
  let synthCount = 0;
  let bedCount = 0;

  const scheduleOneShotCue = (cue: AudioCueDef, startTime: number, maxSpanSec: number) => {
    const clampedStart = Math.max(0.02, Math.min(activeEndSec - 0.12, startTime));
    if (cue.kind === 'foley' && isValidFoleyId(cue.instrument)) {
      const hits = cue.burst
        ? planFoleyBurst(cue.instrument, cue.gain ?? 0.55, cue.pan ?? 0, cue.burst)
        : [
            {
              instrument: cue.instrument,
              delaySec: 0,
              gain: Math.max(0, Math.min(1.5, cue.gain ?? 0.55)),
              rate: 1,
              pan: Math.max(-1, Math.min(1, cue.pan ?? 0)),
              converged: false,
            },
          ];

      for (const hit of hits) {
        const hitStart = clampedStart + hit.delaySec;
        if (hitStart >= activeEndSec - 0.06) break;
        const buf = bank.getAudioBuffer(offline, `foley:${hit.instrument}`);
        const src = offline.createBufferSource();
        src.buffer = buf;
        if (hit.rate !== 1) src.playbackRate.value = Math.max(0.25, Math.min(4, hit.rate));
        const g = offline.createGain();
        g.gain.value = Math.max(0, Math.min(1.5, hit.gain));
        const pan = offline.createStereoPanner();
        pan.pan.value = Math.max(-1, Math.min(1, hit.pan));
        src.connect(g);
        g.connect(pan);
        pan.connect(bus.dryBus);

        const hs = offline.createGain();
        hs.gain.value = cue.hallSend ?? 0.16;
        pan.connect(hs);
        hs.connect(bus.hallSend);

        const rs = offline.createGain();
        rs.gain.value = cue.roomSend ?? 0.24;
        pan.connect(rs);
        rs.connect(bus.roomSend);

        const effectiveBufDur = buf.duration / Math.max(0.25, hit.rate);
        const dur = Math.min(effectiveBufDur, Math.max(0.05, Math.min(maxSpanSec, activeEndSec - hitStart)));
        src.start(hitStart);
        src.stop(hitStart + dur);
        foleyCount += 1;
      }
    } else if (cue.kind === 'synth' && isValidSynthId(cue.instrument)) {
      const notes =
        cue.notes && cue.notes.length > 0
          ? cue.notes
          : [cue.note ?? (typeof cue.pitch === 'number' ? cue.pitch : 60)];
      const rawDur =
        cue.durationSec ?? (cue.durationTicks !== undefined ? cue.durationTicks / AUDIO_SAMPLE_RATE : 1.0);
      const dur = Math.min(1.2, Math.max(0.12, rawDur));
      const gainPer = Math.max(0, Math.min(1.2, (cue.gain ?? 0.34) / Math.sqrt(notes.length)));
      const arp = Math.max(0, Math.min(0.14, cue.arpeggioSec ?? 0));

      for (let n = 0; n < notes.length; n++) {
        const noteStart = Math.min(activeEndSec - 0.14, clampedStart + n * arp);
        const noteDur = Math.min(dur, Math.max(0.1, activeEndSec - noteStart));
        const buf = bank.getSynthBuffer(offline, cue.instrument, notes[n]!, noteDur, Boolean(cue.reverse));
        const src = offline.createBufferSource();
        src.buffer = buf;
        const g = offline.createGain();
        g.gain.value = gainPer;
        const pan = offline.createStereoPanner();
        const spread = notes.length > 1 ? ((n / (notes.length - 1)) * 2 - 1) * 0.28 : 0;
        pan.pan.value = Math.max(-1, Math.min(1, (cue.pan ?? 0) + spread));
        src.connect(g);
        g.connect(pan);
        pan.connect(bus.dryBus);

        const hallVal = cue.hallSend ?? (cue.instrument === 'pad' || cue.instrument === 'bell' ? 0.55 : 0.25);
        if (hallVal > 0) {
          const hs = offline.createGain();
          hs.gain.value = hallVal;
          pan.connect(hs);
          hs.connect(bus.hallSend);
        }

        const roomVal = cue.roomSend ?? 0.18;
        if (roomVal > 0) {
          const rs = offline.createGain();
          rs.gain.value = roomVal;
          pan.connect(rs);
          rs.connect(bus.roomSend);
        }

        src.start(noteStart);
      }
      synthCount += 1;
    }
  };

  // Sequential bed state across timeline slots (matches live engine crossfades & bedless clears!)
  let activeBed: { id: BedId; src: AudioBufferSourceNode; gain: GainNode; startSec: number; targetGain: number } | null =
    null;

  const stopActiveBedAt = (atSec: number, fadeSec: number) => {
    if (!activeBed) return;
    const prev = activeBed;
    activeBed = null;
    const fadeStart = Math.max(prev.startSec + 0.02, atSec);
    const fadeEnd = fadeStart + fadeSec;
    prev.gain.gain.cancelScheduledValues(fadeStart);
    prev.gain.gain.setValueAtTime(prev.targetGain, fadeStart);
    prev.gain.gain.linearRampToValueAtTime(0, fadeEnd);
    prev.src.stop(fadeEnd + 0.02);
  };

  for (const slot of slots) {
    const cues = slot.scene.def.audio ?? [];
    const crossfadeSec = Math.min(0.14, beatWindowSec * 0.45);

    // 1. Sequential bed transition on scene entry
    const bedCue = cues.find((c) => c.kind === 'bed' && isValidBedId(c.instrument));
    if (bedCue && isValidBedId(bedCue.instrument)) {
      const targetGain = Math.max(0, Math.min(0.65, bedCue.gain ?? 0.16));
      if (activeBed && activeBed.id === bedCue.instrument) {
        // Keep playing identical bed seamlessly, adjusting gain
        activeBed.gain.gain.setValueAtTime(activeBed.targetGain, slot.startSec);
        activeBed.gain.gain.linearRampToValueAtTime(targetGain, slot.startSec + crossfadeSec);
        activeBed.targetGain = targetGain;
      } else {
        stopActiveBedAt(slot.startSec, crossfadeSec);
        const buf = bank.getAudioBuffer(offline, `bed:${bedCue.instrument}`);
        const src = offline.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        const filter = offline.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 2400;

        const g = offline.createGain();
        g.gain.setValueAtTime(0, slot.startSec);
        g.gain.linearRampToValueAtTime(targetGain, slot.startSec + crossfadeSec);

        src.connect(filter);
        filter.connect(g);
        g.connect(bus.dryBus);

        const hallVal = bedCue.hallSend ?? 0.42;
        if (hallVal > 0) {
          const hs = offline.createGain();
          hs.gain.value = hallVal;
          g.connect(hs);
          hs.connect(bus.hallSend);
        }

        src.start(slot.startSec);
        activeBed = { id: bedCue.instrument, src, gain: g, startSec: slot.startSec, targetGain };
      }
      bedCount += 1;
    } else if (activeBed) {
      // Real fade-out when entering a bedless scene
      stopActiveBedAt(slot.startSec, crossfadeSec);
    }

    // 2. Scene-scoped & beat-scoped cues honoring beatId, trigger, and offsetSec/offsetTicks
    for (const cue of cues) {
      if (cue.kind === 'bed') continue;
      if (cue.trigger === 'transition') continue;
      if (cue.trigger === 'scene') {
        const off = Math.min(beatWindowSec * 0.45, resolveCueOffsetSec(cue));
        scheduleOneShotCue(cue, slot.startSec + off, Math.max(0.2, slot.endSec - slot.startSec));
      } else if (cue.beatId) {
        const bStart = slot.beatStarts.get(cue.beatId);
        if (bStart !== undefined) {
          const off = Math.min(beatWindowSec * 0.45, resolveCueOffsetSec(cue));
          scheduleOneShotCue(cue, bStart + off, Math.max(0.25, activeEndSec - (bStart + off)));
        }
      } else {
        // Default: fire on first beat of scene (matches live engine beat entry)
        const off = Math.min(beatWindowSec * 0.45, resolveCueOffsetSec(cue));
        scheduleOneShotCue(cue, slot.startSec + off, Math.max(0.25, activeEndSec - (slot.startSec + off)));
      }
    }

    // 3. Transition cues honoring trigger === 'transition' and offsetSec/offsetTicks
    if (slot.trStartSec !== null && slot.trEndSec !== null) {
      for (const cue of cues) {
        if (cue.kind === 'bed' || cue.trigger !== 'transition') continue;
        const off = Math.min(trWindowSec * 0.45, resolveCueOffsetSec(cue));
        scheduleOneShotCue(cue, slot.trStartSec + off, Math.max(0.18, activeEndSec - (slot.trStartSec + off)));
      }
    }
  }

  // Smoothly fade out final active bed before natural reverb tail decay into silence window
  if (activeBed) {
    stopActiveBedAt(Math.max(leadInSec + 0.2, activeEndSec - 0.18), 0.16);
  }

  // Let natural source envelopes + ir.hall (4.6s) reverb decay cleanly into silence (no artificial hard gate!)
  bus.masterGain.gain.setValueAtTime(DEFAULT_MASTERING_PARAMS.masterGain, 0);

  const rendered = await offline.startRendering();
  const chL = rendered.getChannelData(0);
  const chR = rendered.getChannelData(1);

  let allFinite = true;
  let peak = 0;
  for (let i = 0; i < rendered.length; i++) {
    const l = chL[i]!;
    const r = chR[i]!;
    if (!Number.isFinite(l) || !Number.isFinite(r)) {
      allFinite = false;
      break;
    }
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > peak) peak = a;
  }

  const activeStart = Math.floor(0.1 * AUDIO_SAMPLE_RATE);
  const activeEnd = Math.min(rendered.length, Math.floor(activeEndSec * AUDIO_SAMPLE_RATE));
  let activeSq = 0;
  let activeN = 0;
  for (let i = activeStart; i < activeEnd; i++) {
    activeSq += chL[i]! * chL[i]! + chR[i]! * chR[i]!;
    activeN += 2;
  }
  const activeRmsDbfs = rmsToDbfs(Math.sqrt(activeSq / Math.max(1, activeN)));

  const silStart = Math.floor((silenceStartSec + 0.1) * AUDIO_SAMPLE_RATE);
  const silEnd = Math.min(rendered.length, Math.floor(totalSec * AUDIO_SAMPLE_RATE));
  let silSq = 0;
  let silN = 0;
  for (let i = silStart; i < silEnd; i++) {
    silSq += chL[i]! * chL[i]! + chR[i]! * chR[i]!;
    silN += 2;
  }
  const silenceRmsDbfs = rmsToDbfs(Math.sqrt(silSq / Math.max(1, silN)));

  bank.dispose();

  const totalCues = foleyCount + synthCount + bedCount;
  const passed =
    allFinite &&
    peak <= 0.99 &&
    irReady.hall &&
    irReady.room &&
    silenceRmsDbfs < -60 &&
    (declaredCueCount === 0 || (totalCues > 0 && activeRmsDbfs > -60));

  return {
    supported: true,
    passed,
    sampleRate: rendered.sampleRate,
    channels: rendered.numberOfChannels,
    durationSec: Number(totalSec.toFixed(2)),
    activeWindowSec: [0.1, Number(activeEndSec.toFixed(2))],
    silenceWindowSec: [Number((silenceStartSec + 0.1).toFixed(2)), Number(totalSec.toFixed(2))],
    allFinite,
    peak: Number(peak.toFixed(4)),
    activeRmsDbfs: Number(activeRmsDbfs.toFixed(2)),
    silenceRmsDbfs: Number(silenceRmsDbfs.toFixed(2)),
    cueCount: totalCues,
    bedCount,
    families: {
      foley: foleyCount,
      synth: synthCount,
      bed: bedCount,
    },
    irReady,
  };
}
