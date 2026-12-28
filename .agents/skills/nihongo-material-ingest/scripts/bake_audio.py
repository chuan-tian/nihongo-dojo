#!/usr/bin/env python3
"""Hash-cached, resumable multi-engine Neural Audio Baker (edge-tts + local VOICEVOX)
for Nihongo Dojo (Milestone 3B & repeatable nihongo-material-ingest skill).

Bakes:
- 36 Real-Life Casual Conversations (per-turn MP3s + full stitched MP3)
- 20 Graded Readings (per-sentence MP3s + full stitched MP3)
- 197 Official Textbook CD Listening Drills (full stitched MP3)
- 2,922 Vocabulary items (pronunciation MP3)
Then verifies every MP3 with ffprobe and updates audio_path fields in data/extracted/*.json.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

import edge_tts
import httpx

from common import AUDIO_DIR, AUDIO_MANIFEST_PATH as MANIFEST_PATH, DATA_DIR, EXTRACTED_DIR, PROJECT_ROOT

VV_BIN = PROJECT_ROOT / "tools" / "voicevox_engine" / "linux-cpu-x64" / "run"
FFMPEG = "/home/chuantian/.local/bin/ffmpeg"
FFPROBE = "/home/chuantian/.local/bin/ffprobe"
VV_URL = "http://127.0.0.1:50021"

# Expressive VOICEVOX cast (verified IDs in VOICEVOX 0.26.2)
VV_FEMALE_CAST = [
    2,   # 四国めたん (ノーマル - expressive anime-style female)
    8,   # 春日部つむぎ (ノーマル - bright casual young female)
    14,  # 冥鳴ひまり (ノーマル - warm cool female)
    20,  # もち子さん (ノーマル - gentle friendly female)
    29,  # No.7 (ノーマル - calm adult narrator female)
    10,  # 雨晴はう (ノーマル - cheerful female)
]
VV_MALE_CAST = [
    11,  # 玄野武宏 (ノーマル - natural young adult male)
    13,  # 青山龍星 (ノーマル - deep calm adult male)
    21,  # 剣崎雌雄 (ノーマル - smooth polite male)
    12,  # 白上虎太郎 (ふつう - lively casual male)
]

# Reading overrides for tricky homographs before passing Japanese sentences to TTS
READING_OVERRIDES = [
    ("20歳", "はたち"),
    ("２０歳", "はたち"),
    ("２４時間", "二十四時間"),
    ("24時間", "二十四時間"),
    ("iPS細胞", "アイピーエスさいぼう"),
    ("猫山王", "ムサンキング"),
    ("ドアを開いてください", "ドアをあいてください"),
    ("『開く』", "『あく』"),
    ("勝手に開く", "勝手にあく"),
    ("開いていて", "あいていて"),
]


def clean_tts_text(text: str) -> str:
    t = text.strip()
    for src, dst in READING_OVERRIDES:
        t = t.replace(src, dst)
    # Remove textbook placeholder symbols that sound awkward if read aloud
    t = t.replace("～", "").replace("〜", "").replace("…", "、")
    return re.sub(r"\s+", " ", t).strip()


def compute_hash(engine: str, voice: str, text: str) -> str:
    return hashlib.sha256(f"{engine}|{voice}|{text}".encode("utf-8")).hexdigest()[:16]


def load_manifest() -> dict[str, str]:
    if MANIFEST_PATH.exists():
        try:
            return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_manifest(manifest: dict[str, str]) -> None:
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def wav_to_mp3(wav: Path, mp3: Path) -> None:
    mp3.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [FFMPEG, "-y", "-i", str(wav), "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "80k", str(mp3)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def stitch_mp3s(segment_mp3s: list[Path], out_mp3: Path, pause_ms: int = 420) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        silence = td_p / "silence.wav"
        subprocess.run(
            [
                FFMPEG, "-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                "-t", f"{pause_ms / 1000.0:.3f}", "-c:a", "pcm_s16le", str(silence),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        wavs: list[Path] = []
        for idx, seg in enumerate(segment_mp3s):
            w = td_p / f"seg_{idx:03d}.wav"
            subprocess.run(
                [FFMPEG, "-y", "-i", str(seg), "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(w)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            wavs.append(w)

        concat_txt = td_p / "concat.txt"
        lines: list[str] = []
        for i, w in enumerate(wavs):
            lines.append(f"file '{w}'")
            if i < len(wavs) - 1:
                lines.append(f"file '{silence}'")
        concat_txt.write_text("\n".join(lines), encoding="utf-8")

        subprocess.run(
            [
                FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c:a", "libmp3lame", "-b:a", "80k", str(out_mp3),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )


async def synth_edge_mp3(text: str, voice: str, out_mp3: Path, sem: asyncio.Semaphore) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    async with sem:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(text, voice).save(str(out_mp3))
                if out_mp3.exists() and out_mp3.stat().st_size > 200:
                    return
            except Exception:
                if attempt == 3:
                    raise
                await asyncio.sleep(1.5 * (attempt + 1))


def synth_voicevox_mp3(client: httpx.Client, text: str, speaker_id: int, out_mp3: Path) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    q = client.post(f"{VV_URL}/audio_query", params={"text": text, "speaker": speaker_id}, timeout=60)
    q.raise_for_status()
    s = client.post(f"{VV_URL}/synthesis", params={"speaker": speaker_id}, json=q.json(), timeout=120)
    s.raise_for_status()
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tf.write(s.content)
        tmp_wav = Path(tf.name)
    try:
        wav_to_mp3(tmp_wav, out_mp3)
    finally:
        tmp_wav.unlink(missing_ok=True)


def start_voicevox() -> subprocess.Popen:
    os.chmod(VV_BIN, 0o755)
    proc = subprocess.Popen([str(VV_BIN), "--host", "127.0.0.1", "--port", "50021"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(90):
        try:
            r = httpx.get(f"{VV_URL}/version", timeout=2)
            if r.status_code == 200:
                print(f"VOICEVOX engine online (v{r.text.strip()})")
                return proc
        except Exception:
            time.sleep(1)
    proc.terminate()
    raise RuntimeError("VOICEVOX engine did not start within 90s")


async def bake_all() -> None:
    manifest = load_manifest()
    sem = asyncio.Semaphore(8)

    casual_path = EXTRACTED_DIR / "casual_conversations.json"
    readings_path = EXTRACTED_DIR / "readings.json"
    listening_path = EXTRACTED_DIR / "listening_drills.json"
    vocab_path = EXTRACTED_DIR / "vocabulary.json"

    casual = json.loads(casual_path.read_text(encoding="utf-8"))
    readings = json.loads(readings_path.read_text(encoding="utf-8"))
    listening = json.loads(listening_path.read_text(encoding="utf-8"))
    vocab = json.loads(vocab_path.read_text(encoding="utf-8"))

    vv_proc = start_voicevox()
    try:
        with httpx.Client() as vv_client:
            # ---------------------------------------------------------
            # 1. Bake 36 Real-Life Casual Conversations (Mix of VOICEVOX anime-style cast & edge-tts!)
            # ---------------------------------------------------------
            print(f"Baking {len(casual)} Casual Conversations (per-turn + full stitched)...")
            for idx, conv in enumerate(casual):
                cid = conv["id"]
                use_vv = (idx % 3 != 0)  # 2/3 expressive VOICEVOX cast, 1/3 crisp edge-tts
                f_vv = VV_FEMALE_CAST[idx % len(VV_FEMALE_CAST)]
                m_vv = VV_MALE_CAST[idx % len(VV_MALE_CAST)]
                turn_mp3s: list[Path] = []
                any_changed = False

                for ti, turn in enumerate(conv["turns"], start=1):
                    rel = f"audio/casual/{cid}_t{ti:02d}.mp3"
                    out_mp3 = DATA_DIR / rel
                    text = clean_tts_text(turn["jp"])
                    gender = turn.get("gender", "female")
                    if use_vv:
                        eng, voice = "voicevox", str(f_vv if gender == "female" else m_vv)
                    else:
                        eng, voice = "edge", ("ja-JP-NanamiNeural" if gender == "female" else "ja-JP-KeitaNeural")
                    h = compute_hash(eng, voice, text)
                    if not (out_mp3.exists() and manifest.get(rel) == h):
                        if eng == "voicevox":
                            synth_voicevox_mp3(vv_client, text, int(voice), out_mp3)
                        else:
                            await synth_edge_mp3(text, voice, out_mp3, sem)
                        manifest[rel] = h
                        any_changed = True
                    turn["audio_path"] = rel
                    turn_mp3s.append(out_mp3)

                full_rel = f"audio/casual/{cid}_full.mp3"
                full_mp3 = DATA_DIR / full_rel
                if any_changed or not full_mp3.exists():
                    stitch_mp3s(turn_mp3s, full_mp3, pause_ms=400)
                conv["audio_path"] = full_rel
                conv["voice_engine"] = "voicevox" if use_vv else "edge-tts"
            save_manifest(manifest)
            casual_path.write_text(json.dumps(casual, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"  Done {len(casual)} Casual Conversations!")

            # ---------------------------------------------------------
            # 2. Bake 20 Graded Readings (per-sentence + full stitched, alternating edge-tts & calm VOICEVOX)
            # ---------------------------------------------------------
            print(f"Baking {len(readings)} Graded Readings (per-sentence + full stitched)...")
            for idx, rd in enumerate(readings):
                rid = rd["id"]
                use_vv = (idx % 2 == 1)
                vv_sid = 29 if (idx % 4 == 1) else 13  # No.7 calm female / Aoyama Ryusei calm male
                edge_v = "ja-JP-NanamiNeural" if (idx % 4 == 0) else "ja-JP-KeitaNeural"
                sent_mp3s: list[Path] = []
                any_changed = False

                for si, sent in enumerate(rd["sentences"], start=1):
                    rel = f"audio/readings/{rid}_s{si:02d}.mp3"
                    out_mp3 = DATA_DIR / rel
                    text = clean_tts_text(sent["jp"])
                    eng, voice = ("voicevox", str(vv_sid)) if use_vv else ("edge", edge_v)
                    h = compute_hash(eng, voice, text)
                    if not (out_mp3.exists() and manifest.get(rel) == h):
                        if eng == "voicevox":
                            synth_voicevox_mp3(vv_client, text, int(voice), out_mp3)
                        else:
                            await synth_edge_mp3(text, voice, out_mp3, sem)
                        manifest[rel] = h
                        any_changed = True
                    sent["audio_path"] = rel
                    sent_mp3s.append(out_mp3)

                full_rel = f"audio/readings/{rid}_full.mp3"
                full_mp3 = DATA_DIR / full_rel
                if any_changed or not full_mp3.exists():
                    stitch_mp3s(sent_mp3s, full_mp3, pause_ms=500)
                rd["audio_path"] = full_rel
            save_manifest(manifest)
            readings_path.write_text(json.dumps(readings, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"  Done {len(readings)} Graded Readings!")

            # ---------------------------------------------------------
            # 3. Bake 197 Official Textbook CD Listening Drills (Alternating edge-tts & VOICEVOX pairs)
            # ---------------------------------------------------------
            print(f"Baking {len(listening)} Textbook CD Listening Drills...")
            for idx, dr in enumerate(listening):
                did = dr["id"]
                rel = f"audio/listening/{did}.mp3"
                out_mp3 = DATA_DIR / rel
                use_vv = (idx % 2 == 1)
                f_vv = VV_FEMALE_CAST[idx % len(VV_FEMALE_CAST)]
                m_vv = VV_MALE_CAST[idx % len(VV_MALE_CAST)]

                sig_parts = []
                for t in dr["turns"]:
                    g = t.get("gender", "female")
                    v_tag = str(f_vv if g == "female" else m_vv) if use_vv else ("Nanami" if g == "female" else "Keita")
                    sig_parts.append(f"{v_tag}:{clean_tts_text(t['jp'])}")
                h = compute_hash("voicevox" if use_vv else "edge", "multi", "|".join(sig_parts))

                if not (out_mp3.exists() and manifest.get(rel) == h):
                    with tempfile.TemporaryDirectory() as td:
                        segs: list[Path] = []
                        for ti, t in enumerate(dr["turns"]):
                            text = clean_tts_text(t["jp"])
                            g = t.get("gender", "female")
                            seg_p = Path(td) / f"t{ti:02d}.mp3"
                            if use_vv:
                                synth_voicevox_mp3(vv_client, text, f_vv if g == "female" else m_vv, seg_p)
                            else:
                                await synth_edge_mp3(text, "ja-JP-NanamiNeural" if g == "female" else "ja-JP-KeitaNeural", seg_p, sem)
                            segs.append(seg_p)
                        if len(segs) == 1:
                            out_mp3.parent.mkdir(parents=True, exist_ok=True)
                            out_mp3.write_bytes(segs[0].read_bytes())
                        else:
                            stitch_mp3s(segs, out_mp3, pause_ms=450)
                    manifest[rel] = h
                dr["audio_path"] = rel
                if (idx + 1) % 40 == 0:
                    save_manifest(manifest)
                    print(f"  Listening progress: {idx + 1}/{len(listening)}")
            save_manifest(manifest)
            listening_path.write_text(json.dumps(listening, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"  Done {len(listening)} Listening Drills!")
    finally:
        # Shut down VOICEVOX immediately after VOICEVOX work finishes so it frees RAM during vocab edge-tts baking!
        vv_proc.terminate()
        try:
            vv_proc.wait(timeout=10)
        except Exception:
            vv_proc.kill()
        print("VOICEVOX engine stopped cleanly.")

    # ---------------------------------------------------------
    # 4. Bake 2,922 Vocabulary Items (edge-tts Nanami & Keita in parallel async batches, reading-safe!)
    # ---------------------------------------------------------
    print(f"Baking {len(vocab)} Vocabulary Pronunciation MP3s via edge-tts...")
    pending_tasks = []
    for idx, v in enumerate(vocab):
        vid = v["id"]
        rel = f"audio/vocab/{vid}.mp3"
        out_mp3 = DATA_DIR / rel
        # Use pure kana for single vocabulary clips so kanji homographs (橋/箸, 20歳, 1日, 辛い) NEVER misread!
        spoken_text = clean_tts_text(v["kana"])
        if not spoken_text:
            spoken_text = clean_tts_text(v.get("kanji") or "")
        voice = "ja-JP-NanamiNeural" if (v["lesson"] % 2 == 1) else "ja-JP-KeitaNeural"
        h = compute_hash("edge", voice, spoken_text)
        v["audio_path"] = rel
        if not (out_mp3.exists() and manifest.get(rel) == h):
            pending_tasks.append((rel, out_mp3, spoken_text, voice, h))

    print(f"  Vocabulary clips to synthesize: {len(pending_tasks)} (already cached: {len(vocab) - len(pending_tasks)})")
    batch_sz = 120
    for start in range(0, len(pending_tasks), batch_sz):
        batch = pending_tasks[start : start + batch_sz]
        await asyncio.gather(*(synth_edge_mp3(txt, vc, out_p, sem) for _, out_p, txt, vc, _ in batch))
        for rel, _, _, _, h in batch:
            manifest[rel] = h
        save_manifest(manifest)
        print(f"  Vocab progress: {min(start + batch_sz, len(pending_tasks))}/{len(pending_tasks)}")

    vocab_path.write_text(json.dumps(vocab, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---------------------------------------------------------
    # 5. Layer 1 Audio Integrity Check via ffprobe across all baked MP3s
    # ---------------------------------------------------------
    print("Running ffprobe integrity check across baked MP3 files...")
    all_mp3s = sorted(
        list((AUDIO_DIR / "casual").glob("*.mp3"))
        + list((AUDIO_DIR / "readings").glob("*.mp3"))
        + list((AUDIO_DIR / "listening").glob("*.mp3"))
        + list((AUDIO_DIR / "vocab").glob("*.mp3"))
    )
    bad: list[str] = []
    total_bytes = 0
    for mp3 in all_mp3s:
        sz = mp3.stat().st_size
        total_bytes += sz
        if sz < 200:
            bad.append(f"{mp3.name}: tiny size {sz}B")
            continue
        r = subprocess.run(
            [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(mp3)],
            capture_output=True, text=True,
        )
        if r.returncode != 0 or not r.stdout.strip():
            bad.append(f"{mp3.name}: ffprobe decode failed")
        else:
            try:
                dur = float(r.stdout.strip())
                if dur < 0.15:
                    bad.append(f"{mp3.name}: too short ({dur:.2f}s)")
            except ValueError:
                bad.append(f"{mp3.name}: invalid duration '{r.stdout.strip()}'")

    report = {
        "total_mp3_files": len(all_mp3s),
        "total_size_mb": round(total_bytes / 1024 / 1024, 1),
        "ffprobe_failures": len(bad),
        "sample_failures": bad[:20],
    }
    (EXTRACTED_DIR / "audio_validation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("AUDIO_BAKE_COMPLETE:", json.dumps(report, indent=2))


if __name__ == "__main__":
    asyncio.run(bake_all())
