#!/usr/bin/env bash
# HERUPU — instala a voz e o ouvido próprios em /opt/herupu-voz (uns 1,6 GB). Pode rodar de novo: aproveita o que já está pronto.
set -e
P=/opt/herupu-voz
command -v python3 >/dev/null || apt-get install -y python3
python3 -c "import ensurepip" 2>/dev/null || { apt-get update -qq; apt-get install -y python3-venv; }
mkdir -p "$P/modelos/ouvido"
[ -x "$P/venv/bin/python" ] || python3 -m venv "$P/venv"
"$P/venv/bin/pip" install -q --disable-pip-version-check kokoro-onnx==0.7.0 piper-tts==1.9.3 soundfile==0.14.0 'onnx-asr[cpu]==0.13.0'
baixar() { # endereço, nome, conferência, subpasta
  cd "$P/modelos/${4:-}"
  echo "$3  $2" | sha256sum -c --status 2>/dev/null && return 0
  echo "Baixando $2..."; curl -fL --retry 5 -sS -o "$2.parte" "$1/$2"
  echo "$3  $2.parte" | sha256sum -c --status || { echo "Arquivo $2 veio errado"; exit 1; }
  mv "$2.parte" "$2"
}
baixar https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0 kokoro-v1.0.int8.onnx 6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb
baixar https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0 voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
baixar https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium pt_BR-faber-medium.onnx 75e913eb463db0b6ac7ddf68d3e4c9ac19ace36dc3b710a81039b448352b8ffc
baixar https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium pt_BR-faber-medium.onnx.json 6b6801319e5a70aa4d75c63343515f55d1cd671ecd1ac511586bc16216812261
baixar https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e config.json eaab520009b972fb278a2ecdadb80661031aac7d14cda8b23b6a89eefe1ddd1c ouvido
baixar https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e vocab.txt d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d ouvido
baixar https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e decoder_joint-model.int8.onnx 4a4a463225c6fb65618ce2d26b4a38e825a372a170b7dcbc1cd23a3e6d6dc5b0 ouvido
baixar https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e encoder-model.int8.onnx 9aae7296cc0207f48dab8f983a8a359ec21cf7bdc224d0e70af1a817681cc441 ouvido
echo "VOZ E OUVIDO INSTALADOS"
