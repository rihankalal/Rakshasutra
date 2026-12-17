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
    # Polly has no Marathi voice yet: Kajal reads the Marathi text with her Hindi voice (same script).
    # To use a human recording instead, replace frontend/public/voice/*-mr.mp3 with your own files.
    "kite-mr": ("hi-IN", "पुढे 300 मीटरच्या आत पतंग उडत आहेत. वेग कमी करा, मान झाका."),
    "string-mr": ("hi-IN", "पुढे 300 मीटरच्या आत रस्त्यावर मांजा आहे! लगेच वेग कमी करा, मान झाका."),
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
