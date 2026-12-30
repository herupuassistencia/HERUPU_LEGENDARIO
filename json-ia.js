/* HERUPU — lê o JSON que as IAs grátis escrevem, mesmo com os defeitos comuns: quebra de linha e aspas soltas no texto, vírgula sobrando, cerca de código. */
"use strict";
function consertar(s) {
  let fora = "", dentro = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!dentro) {
      if (c === '"') dentro = true;
      else if (c === "," && /^\s*[}\]]/.test(s.slice(i + 1))) continue; // vírgula sobrando
      fora += c; continue;
    }
    if (c === "\\") { // escape: mantém os válidos, conserta os inventados (\* \_ \')
      const p = s[i + 1] || "";
      if (/["\\/bfnrt]/.test(p) || (p === "u" && /^[0-9a-f]{4}/i.test(s.slice(i + 2)))) fora += c + p; else fora += p === "\n" ? "\\n" : p;
      i++; continue;
    }
    if (c === '"') { // fecha o texto só se o que vem depois é estrutura do JSON
      if (/^\s*(:|[}\]]|$|,\s*["{[\d\-tfn}\]])/.test(s.slice(i + 1, i + 60))) { dentro = false; fora += c; } else fora += '\\"';
      continue;
    }
    fora += c === "\n" ? "\\n" : c === "\r" ? "" : c === "\t" ? "\\t" : c < " " ? "" : c;
  }
  return fora;
}
function lerJson(bruto) {
  const s = String(bruto || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  const alvo = s.slice(a, b + 1);
  for (const t of [alvo, consertar(alvo)]) { try { const o = JSON.parse(t); if (o && typeof o === "object") return o; } catch { /* tenta o próximo */ } }
  return null;
}
// a IA às vezes devolve listas e objetos onde devia vir um texto
function emTexto(v, nivel = 0) {
  if (v == null) return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return v.map((x) => "- " + emTexto(x, nivel + 1).trim()).join("\n");
  return Object.entries(v).map(([k, x]) => `${k.replace(/_/g, " ")}:${x && typeof x === "object" ? "\n" : " "}${emTexto(x, nivel + 1)}`).join("\n");
}
module.exports = { lerJson, emTexto };
