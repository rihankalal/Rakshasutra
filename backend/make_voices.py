"""Generate the ride-mode voice alerts with Amazon Polly (neural voice Kajal).

Clips are made once and shipped with the app, so riding needs no network for audio.
Usage: python make_voices.py   (writes to ../frontend/public/voice/)
"""
from pathlib import Path

import boto3

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "voice"

# file name -> (Polly language code, text)
LINES = {
    "kite-en": ("en-IN", "Kites flying ahead, within 300 metres. Slow down, cover your neck."),
    "string-en": ("en-IN", "Manja string on the road ahead, within 300 metres. Slow down now, cover your neck."),
    "kite-hi": ("hi-IN", "आगे 300 मीटर के अंदर पतंगें उड़ रही हैं। धीरे चलें, गर्दन ढक लें।"),
    "string-hi": ("hi-IN", "आगे 300 मीटर के अंदर सड़क पर मांजा है! तुरंत गाड़ी धीमी करें, गर्दन ढक लें।"),
    # Marathi clips (kite-mr.mp3, string-mr.mp3) are a local rider's own recordings, not generated here.
}


def main() -> None:
    polly = boto3.client("polly", region_name="ap-south-1")
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (lang, text) in LINES.items():
        audio = polly.synthesize_speech(
            Engine="neural", VoiceId="Kajal", LanguageCode=lang, OutputFormat="mp3", Text=text
        )["AudioStream"].read()
        (OUT / f"{name}.mp3").write_bytes(audio)
        print(f"{name}.mp3  {len(audio) // 1024} KB")


if __name__ == "__main__":
    main()
