"""Speaks the calls in calls.txt with each candidate voice and writes out/listen.html.

uv run python bakeoff.py           Kokoro and Pocket TTS; downloads the models the first time
uv run --project qwen python bakeoff.py qwen     adds Qwen3-TTS (4.5 GB model, slow on a CPU)
python3 bakeoff.py --check         needs nothing: a page of test tones, to check the harness
python3 bakeoff.py --page          puts the calls already in out/listen.html into the current page.html
"""
import base64, hashlib, io, json, math, os, random, re, struct, subprocess, sys, time, urllib.request, wave
from pathlib import Path

HERE = Path(__file__).parent
KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
# A community conversion: only these exact files are loaded.
SHA256 = {
    "kokoro-v1.0.onnx": "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
VOICES = {
    "Kokoro female": ["af_heart", "af_bella"],
    "Kokoro male": ["am_michael", "am_fenrir"],
    # Pocket TTS does not label its voices; these are picked by name.
    "Pocket female": ["mary", "eve"],
    "Pocket male": ["michael", "george"],
    # Qwen3-TTS has no native English woman; these two are a Chinese-native voice each.
    "Qwen female": ["Vivian", "Serena"],
    "Qwen male": ["Ryan", "Aiden"],
}

# How a kind of call is delivered; kinds not named here are routine.
URGENCY = {"new": "alert", "merged": "alert", "threat": "urgent", "missile": "urgent"}
# Speed and pitch put on top of every engine's voice.
SHAPE = {"routine": (1.02, 1.0), "alert": (1.12, 1.03), "urgent": (1.22, 1.06)}
# Qwen3-TTS takes the delivery in words; the lines take turns so no two calls sound alike.
INSTRUCT = {
    "routine": [
        "A calm, clipped military radio controller giving routine information.",
        "A composed air battle manager on the radio, even and matter of fact.",
        "A relaxed but precise radio controller reading out positions.",
    ],
    "alert": [
        "An alert, energetic military radio controller. Raised voice, brisk, stress the key words.",
        "A tense fighter controller who needs the pilot's attention now. Fast and emphatic.",
    ],
    "urgent": [
        "Shouting an urgent warning over the radio. Very fast, high energy, hard stress on every word.",
        "An alarmed controller warning a pilot of immediate danger. Loud, sharp and pressing.",
    ],
}


def delivery(i, kind):
    """Urgency, speed, pitch and wording for call i: the same every run, a little different from call to call."""
    level = URGENCY.get(kind, "routine")
    tempo, pitch = SHAPE[level]
    dice = random.Random(i)
    return level, tempo * dice.uniform(0.97, 1.03), pitch * dice.uniform(0.985, 1.015), INSTRUCT[level][i % len(INSTRUCT[level])]


def shape(samples, rate, tempo, pitch):
    """Makes speech faster and higher, each on its own, with ffmpeg."""
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-",
         "-af", f"asetrate={round(rate * pitch)},aresample={rate},atempo={tempo / pitch:.4f}", "-f", "f32le", "-"],
        input=struct.pack(f"<{len(samples)}f", *samples), stdout=subprocess.PIPE, check=True,
    ).stdout
    return list(struct.unpack(f"<{len(raw) // 4}f", raw))


def merge(old, new):
    """The voices of a page, with those just generated replacing their earlier selves, in the order of VOICES."""
    order = [f"{group}: {name}" for group, names in VOICES.items() for name in names]
    by_name = {v["name"]: v for v in old + new}
    return [by_name[name] for name in order if name in by_name]


def saved():
    """The calls and voices already in out/listen.html."""
    file = HERE / "out" / "listen.html"
    if not file.exists():
        return {"calls": [], "voices": []}
    return json.loads(re.search(r"const data = (\{.*\});\n", file.read_text(encoding="utf-8")).group(1))


def read_calls(text):
    lines = [line for line in text.splitlines() if line and not line.startswith("#")]
    return [dict(zip(("kind", "text"), (part.strip() for part in line.split("|", 1)))) for line in lines]


def wav(samples, rate):
    """16-bit mono WAV, base64, from floats between -1 and 1."""
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setparams((1, 2, rate, 0, "NONE", ""))
        file.writeframes(struct.pack(f"<{len(samples)}h", *(int(max(-1.0, min(1.0, s)) * 32767) for s in samples)))
    return base64.b64encode(out.getvalue()).decode()


def page(calls, voices):
    data = json.dumps({"calls": calls, "voices": voices}).replace("<", "\\u003c")
    return (HERE / "page.html").read_text(encoding="utf-8").replace("/*DATA*/null", data)


def kokoro(names, calls):
    from kokoro_onnx import Kokoro

    models = HERE / "models"
    models.mkdir(exist_ok=True)
    for file, digest in SHA256.items():
        if not (models / file).exists():
            print("downloading", file)
            urllib.request.urlretrieve(KOKORO + file, models / (file + ".part"))
            (models / (file + ".part")).rename(models / file)
        if hashlib.sha256((models / file).read_bytes()).hexdigest() != digest:
            sys.exit(f"models/{file} is not the expected file; delete it and run this again")
    model = Kokoro(str(models / "kokoro-v1.0.onnx"), str(models / "voices-v1.0.bin"))
    model.create("Warm up.", voice=names[0])
    for name in names:
        clips, times = [], []
        for i, call in enumerate(calls):
            _, tempo, pitch, _ = delivery(i, call["kind"])
            start = time.perf_counter()
            # Kokoro returns a whole call at once, so that is also when the first sound is ready.
            samples, rate = model.create(call["text"], voice=name, speed=1.0, lang="en-us")
            samples = shape(samples.tolist(), rate, tempo, pitch)
            times.append(time.perf_counter() - start)
            clips.append(wav(samples, rate))
        yield name, clips, times


def pocket(names, calls):
    from pocket_tts import TTSModel

    model = TTSModel.load_model()
    for name in names:
        voice = model.get_state_for_audio_prompt(name)
        clips, times = [], []
        for i, call in enumerate(calls):
            _, tempo, pitch, _ = delivery(i, call["kind"])
            start = time.perf_counter()
            chunks = []
            for chunk in model.generate_audio_stream(voice, call["text"]):
                if not chunks:
                    # shortcut: shaping after the fact; to stream in the app, shape each chunk.
                    times.append(time.perf_counter() - start)
                chunks.append(chunk)
            clips.append(wav(shape([s for chunk in chunks for s in chunk.tolist()], model.sample_rate, tempo, pitch), model.sample_rate))
        yield name, clips, times


def qwen(names, calls):
    import torch
    from qwen_tts import Qwen3TTSModel

    model = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice", device_map="cpu", dtype=torch.float32)
    for name in names:
        clips, times = [], []
        for i, call in enumerate(calls):
            _, tempo, pitch, instruct = delivery(i, call["kind"])
            torch.manual_seed(i)
            start = time.perf_counter()
            audio, rate = model.generate_custom_voice(text=call["text"], language="English", speaker=name, instruct=instruct)
            times.append(time.perf_counter() - start)
            # The wording already carries the urgency, so only the small variation is added.
            level_tempo, level_pitch = SHAPE[URGENCY.get(call["kind"], "routine")]
            clips.append(wav(shape(audio[0].tolist(), rate, tempo / level_tempo, pitch / level_pitch), rate))
            print(f"  {name} {i + 1}/{len(calls)} in {times[-1]:.0f} s", flush=True)
        yield name, clips, times


def speak(calls, engines):
    voices = []
    for group, names in VOICES.items():
        engine = {"Kokoro": kokoro, "Pocket": pocket, "Qwen": qwen}[group.split()[0]]
        if group.split()[0].lower() not in engines:
            continue
        for name, clips, times in engine(names, calls):
            first = round(sorted(times)[len(times) // 2], 2)
            print(f"{group} {name}: first sound after {first} s (median), {max(times):.2f} s at worst")
            voices.append({"name": f"{group}: {name}", "first": first, "clips": clips})
    return voices


def check():
    calls = read_calls((HERE / "calls.txt").read_text(encoding="utf-8"))
    assert len(calls) == 15 and all(c["kind"] and c["text"] for c in calls), "calls.txt"
    tone = [0.3 * math.sin(2 * math.pi * 440 * i / 8000) for i in range(4000)] + [2.0, -2.0]
    with wave.open(io.BytesIO(base64.b64decode(wav(tone, 8000)))) as file:
        assert (file.getnframes(), file.getframerate()) == (4002, 8000)
    voices = [{"name": "Test tone", "first": 0, "clips": [wav(tone, 8000)] * len(calls)}]
    assert [delivery(i, k)[0] for i, k in enumerate(("picture", "merged", "threat"))] == ["routine", "alert", "urgent"]
    assert delivery(6, "threat") == delivery(6, "threat") and delivery(6, "threat")[1] != delivery(7, "threat")[1]
    assert abs(len(shape(tone, 8000, 1.25, 1.06)) - len(tone) / 1.25) < 400
    assert [v["name"] for v in merge([{"name": "Qwen male: Ryan"}, {"name": "Kokoro female: af_heart", "old": 1}], [{"name": "Kokoro female: af_heart"}])] == ["Kokoro female: af_heart", "Qwen male: Ryan"]
    html = page(calls + [{"kind": "x", "text": "</script>"}], voices)
    assert "/*DATA*/" not in html and html.count("</script>") == 1
    return page(calls, voices)


if __name__ == "__main__":
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    testing = "--check" in sys.argv
    if testing:
        html = check()
    else:
        calls = read_calls((HERE / "calls.txt").read_text(encoding="utf-8"))
        old = saved()
        if "--page" in sys.argv:
            # The clips belong to the calls they were made from, so those stay.
            html = page(old["calls"], old["voices"])
        else:
            engines = sys.argv[1:] or ["kokoro", "pocket"]
            if unknown := set(engines) - {"kokoro", "pocket", "qwen"}:
                sys.exit(f"unknown engine: {', '.join(unknown)}")
            # Clips of other calls would play under the wrong line: drop them.
            keep = old["voices"] if old["calls"] == calls else []
            html = page(calls, merge(keep, speak(calls, engines)))
    out = HERE / "out"
    out.mkdir(exist_ok=True)
    (out / ("check.html" if testing else "listen.html")).write_text(html, encoding="utf-8")
    print("wrote", out / ("check.html" if testing else "listen.html"))
