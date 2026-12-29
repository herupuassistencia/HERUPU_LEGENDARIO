"""HERUPU — voz própria, dentro do servidor (sem Microsoft, sem cota).

Alex  = Kokoro (mais natural, mais pesada)   |   Faber = Piper (mais simples, muito rápida)
Fala só com o servidor do HERUPU, por linhas JSON: entra {"id","texto","voz"}; sai {"id","mp3" em base64,"voz"}.
"""
import base64, io, json, os, re, sys, time

PASTA = os.environ.get("HERUPU_VOZ_PASTA", "/opt/herupu-voz/modelos")
saida = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)  # mensagens das bibliotecas não se misturam com as respostas

import numpy as np
import soundfile as sf

def enviar(o):
    saida.write(json.dumps(o) + "\n"); saida.flush()

def preparar(t):
    t = re.sub(r"R\$\s*(\d[\d.]*)(?:,(\d{2}))?", lambda m: m[1].replace(".", "") + " reais" + (f" e {int(m[2])} centavos" if m[2] and int(m[2]) else ""), t)
    t = re.sub(r"(\d)%", r"\1 por cento", t)
    t = re.sub(r"(?<=\d)\.(?=\d{3}\b)", "", t)
    for a, b in (("Aécio", "Aéssio"), ("(?i:herupu)", "erupú"), ("CFTV", "cê éfe tê vê"), ("WhatsApp", "uótisap"), ("NVIDIA", "envídia"), ("IA", "i á")):
        t = re.sub(rf"\b{a}\b", b, t)
    return t.strip()

vozes = {}
def carregar():
    try:
        from kokoro_onnx import Kokoro
        k = Kokoro(f"{PASTA}/kokoro-v1.0.int8.onnx", f"{PASTA}/voices-v1.0.bin")
        vozes["alex"] = lambda t: k.create(t, voice="pm_alex", speed=1.08, lang="pt-br")
    except Exception as e: print("voz Alex indisponível:", e, file=sys.stderr)
    try:
        from piper import PiperVoice
        p = PiperVoice.load(f"{PASTA}/pt_BR-faber-medium.onnx")
        def faber(t):
            partes = list(p.synthesize(t))
            return np.concatenate([c.audio_float_array for c in partes]), partes[0].sample_rate
        vozes["faber"] = faber
    except Exception as e: print("voz Faber indisponível:", e, file=sys.stderr)
    # escolhe pela velocidade deste servidor: a voz precisa sair bem mais rápido do que é ouvida
    razao = None
    if "alex" in vozes:
        vozes["alex"]("Oi.")
        t0 = time.time(); a, sr = vozes["alex"]("Vamos montar esse projeto juntos agora.")
        razao = (time.time() - t0) / (len(a) / sr)
    padrao = "alex" if razao is not None and (razao < 0.6 or "faber" not in vozes) else "faber"
    if not vozes: raise SystemExit("nenhuma voz disponível")
    enviar({"pronto": True, "padrao": padrao, "vozes": sorted(vozes), "razao": razao and round(razao, 2)})
    return padrao

padrao = carregar()
for linha in sys.stdin:
    p = {}
    try:
        p = json.loads(linha)
        qual = p.get("voz") if p.get("voz") in vozes else padrao
        a, sr = vozes[qual](preparar(str(p["texto"])[:1500]))
        b = io.BytesIO(); sf.write(b, a, sr, format="MP3")
        enviar({"id": p["id"], "mp3": base64.b64encode(b.getvalue()).decode(), "voz": qual})
    except Exception as e:
        enviar({"id": p.get("id"), "erro": str(e)[:200]})
