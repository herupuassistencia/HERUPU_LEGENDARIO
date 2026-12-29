"""HERUPU — ouvido próprio: transforma a fala em texto dentro do servidor (Parakeet TDT 0.6b v3, NVIDIA, CC-BY-4.0).
Linhas JSON: entra {"id","pcm"} (base64, 16 kHz, 16 bits, mono); sai {"id","texto"}. Nada é gravado em disco."""
import base64, json, os, sys

saida = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)
import numpy as np
import onnx_asr

def enviar(o):
    saida.write(json.dumps(o) + "\n"); saida.flush()

m = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", os.environ.get("HERUPU_OUVIDO_PASTA", "/opt/herupu-voz/modelos/ouvido"), quantization="int8")
m.recognize(np.zeros(16000, dtype=np.float32), sample_rate=16000)
enviar({"pronto": True})
for linha in sys.stdin:
    p = {}
    try:
        p = json.loads(linha)
        a = np.frombuffer(base64.b64decode(p["pcm"]), dtype="<i2").astype(np.float32) / 32768
        a = a - a.mean()
        pico = float(np.abs(a).max()) if len(a) else 0
        if pico > 0: a = a * min(8.0, 0.7 / pico)  # voz baixa ou longe do microfone
        enviar({"id": p["id"], "texto": str(m.recognize(a, sample_rate=16000)).strip()})
    except Exception as e:
        enviar({"id": p.get("id"), "erro": str(e)[:200]})
