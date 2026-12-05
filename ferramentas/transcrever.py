#!/usr/bin/env python3
"""HERUPU LEGENDÁRIO — Editor IA: transcreve um WAV (16 kHz mono) com o tempo de cada palavra.

Uso: python3 transcrever.py audio.wav [modelo]
Saída (stdout): {"palavras": [{"p": "olá", "i": 0.42, "f": 0.71}, ...], "texto": "..."}

Roda no próprio servidor, grátis (faster-whisper, CPU). Instalação: ver LEIA-ME.md, seção Editor IA.
"""
import json
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel


def ler_wav(caminho):
    with wave.open(caminho) as w:
        dados = w.readframes(w.getnframes())
    return np.frombuffer(dados, np.int16).astype(np.float32) / 32768.0


def main():
    arquivo = sys.argv[1]
    modelo = sys.argv[2] if len(sys.argv) > 2 else "small"
    m = WhisperModel(modelo, device="cpu", compute_type="int8")
    segmentos, _ = m.transcribe(ler_wav(arquivo), language="pt", word_timestamps=True, vad_filter=False, beam_size=5)
    palavras, texto = [], []
    for s in segmentos:
        texto.append(s.text.strip())
        for p in s.words or []:
            t = p.word.strip()
            if t:
                palavras.append({"p": t, "i": round(p.start, 3), "f": round(p.end, 3)})
    print(json.dumps({"palavras": palavras, "texto": " ".join(texto)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
