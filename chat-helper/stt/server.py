import asyncio
import os

import numpy as np
from aiohttp import web
from faster_whisper import WhisperModel

MODEL = os.environ.get("STT_MODEL", "base")
model = WhisperModel(MODEL, device="cpu", compute_type="int8")
lock = asyncio.Lock()


async def health(_):
    return web.json_response({"ok": True, "model": MODEL})


async def transcribe(req):
    pcm = await req.read()
    if not pcm:
        return web.json_response({"text": ""})
    if len(pcm) > 64 * 1024 * 1024:
        return web.json_response({"error": "too large"}, status=413)
    audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0
    async with lock:
        segs, _ = model.transcribe(audio, language="ru", beam_size=1, vad_filter=True)
        text = " ".join(s.text.strip() for s in segs).strip()
    return web.json_response({"text": text})


app = web.Application(client_max_size=80 * 1024 * 1024)
app.router.add_get("/health", health)
app.router.add_post("/transcribe", transcribe)

if __name__ == "__main__":
    web.run_app(app, host="0.0.0.0", port=9000)
