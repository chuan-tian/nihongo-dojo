#!/usr/bin/env python3
"""Generates side-by-side Milestone 3A Voice Audition samples for edge-tts AND VOICEVOX
using identical Japanese test lines (Vocab, Intermediate Reading, and 2-Speaker Casual Dialogue).
"""
from __future__ import annotations

import argparse
import asyncio
import json
import subprocess
import tempfile
from pathlib import Path

import edge_tts
import httpx

PROJECT_ROOT = Path("/home/chuantian/projects/nihongo-dojo")
AUDITION_DIR = PROJECT_ROOT / "data" / "audio" / "audition"
FFMPEG = "/home/chuantian/.local/bin/ffmpeg"

SAMPLES = {
    "vocab": "間に合います。風邪が治るように、薬を飲みます。",
    "reading": "今朝、七時に起きたら、外はひどい雨でした。急いで家を出ましたが、傘を忘れてしまいました。",
    "casual_turns": [
        ("female", "いやー、居酒屋のあとの締めラーメン、やっぱ最高だね！マレーシアにもこういう夜中の定番ってあるの？"),
        ("male", "あるある！マレーシアだと、夜中に友達と「ママック」っていう二十四時間やってる屋台に行くのが定番なんだよ。"),
        ("female", "へえー、二十四時間！？めっちゃ楽しそうじゃん！何食べるの？"),
        ("male", "ロティチャナイっていう薄いパンと、テタレっていう甘いミルクティーを頼むことが多いかな。"),
    ],
}


def stitch_audio(segment_files: list[Path], out_mp3: Path, pause_ms: int = 420) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        silence = td_path / "silence.wav"
        subprocess.run(
            [
                FFMPEG, "-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                "-t", f"{pause_ms / 1000.0:.3f}", "-c:a", "pcm_s16le", str(silence),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        wavs: list[Path] = []
        for idx, seg in enumerate(segment_files):
            w = td_path / f"seg_{idx}.wav"
            subprocess.run(
                [FFMPEG, "-y", "-i", str(seg), "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(w)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            wavs.append(w)

        concat_txt = td_path / "concat.txt"
        lines: list[str] = []
        for i, w in enumerate(wavs):
            lines.append(f"file '{w}'")
            if i < len(wavs) - 1:
                lines.append(f"file '{silence}'")
        concat_txt.write_text("\n".join(lines), encoding="utf-8")

        subprocess.run(
            [
                FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c:a", "libmp3lame", "-b:a", "96k", str(out_mp3),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )


async def run_edge() -> None:
    AUDITION_DIR.mkdir(parents=True, exist_ok=True)
    # 1. Vocab (Nanami female & Keita male)
    await edge_tts.Communicate(SAMPLES["vocab"], "ja-JP-NanamiNeural").save(str(AUDITION_DIR / "edge_vocab_nanami.mp3"))
    await edge_tts.Communicate(SAMPLES["vocab"], "ja-JP-KeitaNeural").save(str(AUDITION_DIR / "edge_vocab_keita.mp3"))
    # 2. Reading (Nanami female & Keita male)
    await edge_tts.Communicate(SAMPLES["reading"], "ja-JP-NanamiNeural").save(str(AUDITION_DIR / "edge_reading_nanami.mp3"))
    await edge_tts.Communicate(SAMPLES["reading"], "ja-JP-KeitaNeural").save(str(AUDITION_DIR / "edge_reading_keita.mp3"))
    # 3. 2-Speaker Casual Dialogue (Nanami + Keita)
    with tempfile.TemporaryDirectory() as td:
        segs: list[Path] = []
        for idx, (gender, text) in enumerate(SAMPLES["casual_turns"]):
            voice = "ja-JP-NanamiNeural" if gender == "female" else "ja-JP-KeitaNeural"
            p = Path(td) / f"turn_{idx}.mp3"
            await edge_tts.Communicate(text, voice).save(str(p))
            segs.append(p)
        stitch_audio(segs, AUDITION_DIR / "edge_casual_dialogue.mp3", pause_ms=420)
    print("Generated all edge-tts audition clips!")


def voicevox_synth(client: httpx.Client, text: str, speaker_id: int, out_wav: Path, base_url: str = "http://127.0.0.1:50021") -> None:
    q = client.post(f"{base_url}/audio_query", params={"text": text, "speaker": speaker_id}, timeout=60)
    q.raise_for_status()
    s = client.post(f"{base_url}/synthesis", params={"speaker": speaker_id}, json=q.json(), timeout=120)
    s.raise_for_status()
    out_wav.write_bytes(s.content)


def wav_to_mp3(wav: Path, mp3: Path) -> None:
    subprocess.run(
        [FFMPEG, "-y", "-i", str(wav), "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "96k", str(mp3)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def run_voicevox(base_url: str = "http://127.0.0.1:50021") -> None:
    AUDITION_DIR.mkdir(parents=True, exist_ok=True)
    with httpx.Client() as client:
        # Discover calm realistic adult speakers in VOICEVOX:
        # Common natural adult voices: 四国めたん(2), 春日部つむぎ(8), 雨晴はう(10), 玄野武宏(11 male), 青山龍星(13 male), 冥鳴ひまり(14 female), もち子さん(20 female), 剣崎雌雄(21 male), No.7(29 calm female), 雀松朱司(52 male)
        speakers = client.get(f"{base_url}/speakers", timeout=30).json()
        style_map: dict[str, int] = {}
        for sp in speakers:
            for st in sp["styles"]:
                style_map[f"{sp['name']}:{st['name']}"] = st["id"]

        # Pick 2 natural female + 2 natural male styles available
        f_natural = style_map.get("No.7:ノーマル") or style_map.get("四国めたん:ノーマル") or 2
        f_casual = style_map.get("春日部つむぎ:ノーマル") or style_map.get("冥鳴ひまり:ノーマル") or 8
        m_natural = style_map.get("青山龍星:ノーマル") or style_map.get("玄野武宏:ノーマル") or 13
        m_casual = style_map.get("玄野武宏:ノーマル") or style_map.get("剣崎雌雄:ノーマル") or 11

        print("Selected VOICEVOX speaker IDs:", {"f_natural": f_natural, "f_casual": f_casual, "m_natural": m_natural, "m_casual": m_casual})
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            # Vocab
            w1 = td_p / "vv_v1.wav"
            voicevox_synth(client, SAMPLES["vocab"], f_natural, w1, base_url)
            wav_to_mp3(w1, AUDITION_DIR / "voicevox_vocab_female.mp3")

            w2 = td_p / "vv_v2.wav"
            voicevox_synth(client, SAMPLES["vocab"], m_natural, w2, base_url)
            wav_to_mp3(w2, AUDITION_DIR / "voicevox_vocab_male.mp3")

            # Reading
            w3 = td_p / "vv_r1.wav"
            voicevox_synth(client, SAMPLES["reading"], f_natural, w3, base_url)
            wav_to_mp3(w3, AUDITION_DIR / "voicevox_reading_female.mp3")

            w4 = td_p / "vv_r2.wav"
            voicevox_synth(client, SAMPLES["reading"], m_natural, w4, base_url)
            wav_to_mp3(w4, AUDITION_DIR / "voicevox_reading_male.mp3")

            # 2-Speaker Casual Dialogue (Tsumugi female + Takehiro male)
            segs: list[Path] = []
            for idx, (gender, text) in enumerate(SAMPLES["casual_turns"]):
                sid = f_casual if gender == "female" else m_casual
                w = td_p / f"vv_t{idx}.wav"
                voicevox_synth(client, text, sid, w, base_url)
                segs.append(w)
            stitch_audio(segs, AUDITION_DIR / "voicevox_casual_dialogue.mp3", pause_ms=420)
    print("Generated all VOICEVOX audition clips!")


def write_audition_html() -> None:
    html = """<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Nihongo Dojo — Milestone 3A Voice Audition</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Yu Gothic', sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; background: #faf8f5; color: #1f2937; }
    h1 { color: #0f766e; margin-bottom: 0.25rem; }
    .sub { color: #4b5563; margin-bottom: 1.5rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 1.1rem 1.25rem; box-shadow: 0 2px 6px rgba(0,0,0,0.04); }
    .badge { display: inline-block; font-size: 0.78rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: 999px; margin-bottom: 0.5rem; }
    .edge { background: #dbeafe; color: #1d4ed8; }
    .vv { background: #dcfce7; color: #15803d; }
    .jp { font-size: 1.02rem; background: #f9fafb; padding: 0.65rem 0.85rem; border-radius: 8px; margin: 0.5rem 0 0.9rem; line-height: 1.6; }
    audio { width: 100%; margin: 0.35rem 0 0.75rem; }
    label { font-size: 0.88rem; font-weight: 600; color: #374151; display: block; margin-top: 0.4rem; }
  </style>
</head>
<body>
  <h1>Nihongo Dojo — Milestone 3A Voice Audition</h1>
  <p class="sub">Compare <strong>Microsoft Neural (edge-tts)</strong> vs. <strong>Local VOICEVOX</strong> side-by-side on identical Vocabulary, Reading, and 2-Speaker Casual Banter clips.</p>

  <h2>1. Vocabulary &amp; Example Sentence</h2>
  <div class="jp">間に合います。風邪が治るように、薬を飲みます。</div>
  <div class="grid">
    <div class="card">
      <span class="badge edge">Microsoft Neural (edge-tts)</span>
      <label>Nanami (Female Adult)</label><audio controls src="edge_vocab_nanami.mp3"></audio>
      <label>Keita (Male Adult)</label><audio controls src="edge_vocab_keita.mp3"></audio>
    </div>
    <div class="card">
      <span class="badge vv">Local VOICEVOX (0.26.2)</span>
      <label>No.7 / Calm Female</label><audio controls src="voicevox_vocab_female.mp3"></audio>
      <label>Aoyama Ryusei / Calm Male</label><audio controls src="voicevox_vocab_male.mp3"></audio>
    </div>
  </div>

  <h2>2. Intermediate Reading Passage Narration</h2>
  <div class="jp">今朝、七時に起きたら、外はひどい雨でした。急いで家を出ましたが、傘を忘れてしまいました。</div>
  <div class="grid">
    <div class="card">
      <span class="badge edge">Microsoft Neural (edge-tts)</span>
      <label>Nanami (Female Adult)</label><audio controls src="edge_reading_nanami.mp3"></audio>
      <label>Keita (Male Adult)</label><audio controls src="edge_reading_keita.mp3"></audio>
    </div>
    <div class="card">
      <span class="badge vv">Local VOICEVOX (0.26.2)</span>
      <label>No.7 / Calm Female</label><audio controls src="voicevox_reading_female.mp3"></audio>
      <label>Aoyama Ryusei / Calm Male</label><audio controls src="voicevox_reading_male.mp3"></audio>
    </div>
  </div>

  <h2>3. 2-Speaker Real-Life Casual Banter (cc-19: Mamak vs. Izakaya!)</h2>
  <div class="jp">
    <strong>ユイ (F):</strong> いやー、居酒屋のあとの締めラーメン、やっぱ最高だね！マレーシアにもこういう夜中の定番ってあるの？<br/>
    <strong>CT (M):</strong> あるある！マレーシアだと、夜中に友達と「ママック」っていう２４時間やってる屋台に行くのが定番なんだよ。<br/>
    <strong>ユイ (F):</strong> へえー、２４時間！？めっちゃ楽しそうじゃん！何食べるの？<br/>
    <strong>CT (M):</strong> ロティチャナイっていう薄いパンと、テタレっていう甘いミルクティーを頼むことが多いかな。
  </div>
  <div class="grid">
    <div class="card">
      <span class="badge edge">Microsoft Neural (edge-tts)</span>
      <label>Nanami (F) + Keita (M) — 420ms pauses</label><audio controls src="edge_casual_dialogue.mp3"></audio>
    </div>
    <div class="card">
      <span class="badge vv">Local VOICEVOX (0.26.2)</span>
      <label>Kasukabe Tsumugi (F) + Kurono Takehiro (M) — 420ms pauses</label><audio controls src="voicevox_casual_dialogue.mp3"></audio>
    </div>
  </div>
</body>
</html>
"""
    (AUDITION_DIR / "audition.html").write_text(html, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", choices=["edge", "voicevox", "html"], required=True)
    args = parser.parse_args()
    if args.engine == "edge":
        asyncio.run(run_edge())
    elif args.engine == "voicevox":
        run_voicevox()
    elif args.engine == "html":
        write_audition_html()
        print("Wrote audition.html")


if __name__ == "__main__":
    main()
