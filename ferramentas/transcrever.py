#!/usr/bin/env python3
"""HERUPU LEGENDÁRIO — Editor IA: transcreve um WAV (16 kHz mono) com o tempo de cada palavra.

Uso: python3 transcrever.py audio.wav [modelo] [texto_certo.txt]
Com o texto certo (vídeo narrado a partir de um roteiro), as palavras da legenda saem do roteiro
e o Whisper só dá o tempo de cada uma: nomes como HERUPU nunca saem errados.
Saída (stdout): {"palavras": [{"p": "olá", "i": 0.42, "f": 0.71}, ...], "texto": "..."}

Roda no próprio servidor, grátis (faster-whisper, CPU). Instalação: ver LEIA-ME.md, seção Editor IA.
"""
import difflib
import json
import re
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel


def ler_wav(caminho):
    with wave.open(caminho) as w:
        dados = w.readframes(w.getnframes())
    return np.frombuffer(dados, np.int16).astype(np.float32) / 32768.0


def norm(p):
    return re.sub(r"[^\w]", "", p.lower())


def alinhar(palavras, texto_certo):
    """Troca as palavras ouvidas pelas do roteiro, mantendo os tempos."""
    certas = texto_certo.split()
    if not palavras or not certas:
        return palavras
    sm = difflib.SequenceMatcher(None, [norm(p["p"]) for p in palavras], [norm(c) for c in certas], autojunk=False)
    saida = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            for k in range(i2 - i1):
                saida.append(dict(palavras[i1 + k], p=certas[j1 + k]))
        elif op in ("replace", "insert") and j2 > j1:
            if i2 > i1:
                ini, fim = palavras[i1]["i"], palavras[i2 - 1]["f"]
            else:
                ini = palavras[i1 - 1]["f"] if i1 > 0 else 0.0
                fim = palavras[i1]["i"] if i1 < len(palavras) else ini + 0.3 * (j2 - j1)
                fim = max(fim, ini + 0.12 * (j2 - j1))
            passo = (fim - ini) / (j2 - j1)
            for k in range(j2 - j1):
                saida.append({"p": certas[j1 + k], "i": round(ini + k * passo, 3), "f": round(ini + (k + 1) * passo, 3)})
    return saida


def main():
    arquivo = sys.argv[1]
    modelo = sys.argv[2] if len(sys.argv) > 2 else "small"
    texto_certo = ""
    if len(sys.argv) > 3:
        with open(sys.argv[3], encoding="utf-8") as f:
            texto_certo = f.read().strip()
    m = WhisperModel(modelo, device="cpu", compute_type="int8")
    dica = "HERUPU, Leão HERUPU, Macapá, Amapá, técnico, chamado, energia solar, câmeras. " + texto_certo[:600]
    segmentos, _ = m.transcribe(ler_wav(arquivo), language="pt", word_timestamps=True, vad_filter=False, beam_size=5, initial_prompt=dica)
    palavras, texto = [], []
    for s in segmentos:
        texto.append(s.text.strip())
        for p in s.words or []:
            t = p.word.strip()
            if t:
                palavras.append({"p": t, "i": round(p.start, 3), "f": round(p.end, 3)})
    if texto_certo:
        palavras = alinhar(palavras, texto_certo)
    print(json.dumps({"palavras": palavras, "texto": " ".join(texto)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
