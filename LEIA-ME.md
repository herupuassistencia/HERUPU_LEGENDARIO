# HERUPU no seu servidor (Contabo), no seu domínio

Tudo roda no seu Contabo, pelo Termius. A chave do Google fica só no servidor.
Você atualiza no futuro com `git pull` + reiniciar — sem PC, sem Netlify.

## Passo 1 — baixar no servidor (Termius)
```
cd /opt
sudo git clone https://github.com/herupuassistencia/herupu-legendario.git
sudo chown -R $USER:$USER herupu-legendario
cd herupu-legendario
```

## Passo 2 — instalar e ligar
```
bash instalar.sh         # instala o Node e as dependências
nano .env                # cole sua GEMINI_API_KEY (a mesma do ALFRED)
bash instalar.sh         # agora cria o serviço e liga
```
No fim deve aparecer: `{"ok":true,"chave":true,"voz":true}`

## Passo 3 — domínio com HTTPS (obrigatório para o microfone)
1. No painel do seu domínio, aponte um registro **A** para o IP do Contabo.
2. No servidor:
```
sudo cp nginx-exemplo.conf /etc/nginx/sites-available/herupu
sudo nano /etc/nginx/sites-available/herupu     # troque SEU-DOMINIO.com
sudo ln -s /etc/nginx/sites-available/herupu /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d SEU-DOMINIO.com
```
(Se não tiver o certbot: `sudo apt-get install -y certbot python3-certbot-nginx`)

## Passo 4 — usar
Abra `https://SEU-DOMINIO.com` no celular. Toque na esfera, diga "Herupu".
Para virar app: menu do Chrome > Adicionar à tela inicial.

## Atualizar depois
```
cd /opt/herupu-legendario
git pull
npm install --omit=dev
sudo systemctl restart herupu-legendario
```

## Comandos úteis
- Ver se está no ar: `curl -s http://127.0.0.1:8790/saude`
- Ver o registro: `journalctl -u herupu-legendario -n 50 --no-pager`
- Reiniciar: `sudo systemctl restart herupu-legendario`

## Agente de Marketing
Painel em `https://ia.herupusistemas.com.br/marketing.html` (botão **Marketing** no menu de baixo).

- Cria posts para **Instagram** e **Facebook** com legenda escrita pela IA grátis do HERUPU.
- Imagens são ajustadas sozinhas para o formato do Instagram (JPG, 4:5 a 1,91:1) e carrossel até 10.
- **Agenda:** posts aprovados publicam sozinhos no horário, sem navegador e sem Claude.
  Um post nunca é publicado duas vezes na mesma rede.
- **Comentários:** lista os comentários sem resposta e a IA sugere a resposta pelo kit.
  Resposta automática opcional; reclamações e spam ficam sempre para o dono.
- **Relatório:** alcance, curtidas, comentários e salvos dos últimos posts.
- **Por voz:** "Herupu, cria um post sobre técnicos de refrigeração para sexta às 18h" cria um **rascunho**
  (nunca publica sozinho; você confere, coloca a imagem e aprova no painel).

Configuração no `.env`: `MKT_SENHA` e `META_APP_ID` (a Chave Secreta da Meta pode ser colada no painel). Veja `env-exemplo.txt`.

### Várias contas de Instagram/Facebook (Ajustes → Contas)
- Cada conta = uma Página do Facebook + o Instagram profissional ligado a ela. **+ Adicionar conta** abre o login da Meta,
  lista todas as Páginas que você administra e você marca quais entram (com apelido). Por conta: testar, reconectar,
  remover e definir como padrão. O painel avisa quando o acesso de uma conta está perto de vencer.
- Tokens só no servidor, em `dados/contas-meta.json` (permissão 600, fora do Git). A conexão antiga vira a conta 1 (padrão).
- **Piloto → Onde cada segmento publica:** contas por segmento e TikTok ligado/desligado por segmento. Conta marcada que
  ainda não está conectada (ex.: @herupusistemas) cai na conta padrão e o piloto registra aviso.
- **Novo/Editar post:** campo Contas (várias) e "Convidar colaborador (@)" (Collab pela API; se a Meta recusar, sai sem o convite e o motivo fica no card).
- **Nada repetido:** na mesma conta nunca; entre contas, o mesmo texto não sai no mesmo dia (cada conta extra recebe um texto reescrito pela IA).
- **Conta pessoal (@j_aecio_jr):** desligada do piloto por padrão, 1 post por dia, tom de fundador e sempre com Collab da conta da empresa do segmento.
  O Facebook pessoal não publica pela API: use a Página "Aécio Junior" ligada ao @j_aecio_jr (conta profissional de Criador).
- Máximo de 5 hashtags por post (as que passarem são cortadas).

### Vídeos reais grátis nos Reels
- O Pexels pausou chaves novas: use a chave grátis do **Pixabay** (Ajustes → Chave do Pixabay; pegue em pixabay.com/api/docs logado).
  Se houver chave antiga do Pexels, ela é tentada primeiro.

### TikTok em todas as postagens
- O piloto manda para o TikTok o Reel **e a arte** (a arte vira vídeo narrado). Liga/desliga por segmento e em
  "Artes também no TikTok". A conta pessoal só vai se você ligar "Também no TikTok da empresa".
- Teto de 15 vídeos por dia (regra do TikTok para posts pela API); o que passar fica com erro e sai no "Tentar de novo".

### Kit de criação (aba ✦ Criar) — copiar e colar
- Escolha segmento, formato (Reel, imagem, carrossel ou misturado), conta e quantidade. O agente entrega:
  prompts do **Google Flow / Veo** por cena (9:16, 8 s, Leão sempre descrito igual) + "vídeo único" para poucos créditos,
  prompts do **Gemini / Nano Banana** (4:5, com o Leão e o título da arte), e as legendas prontas de **Instagram e Facebook
  de cada conta** (textos diferentes) e do **TikTok**, sempre com 5 hashtags (incluindo #herupu). Tudo com botão Copiar.
- **Já criei → anexar e agendar:** vira rascunho com legenda, contas e TikTok; é só anexar a mídia criada no Google.
- Quando o piloto não consegue criar (estúdio falhou ou não há fundo próprio do segmento), o post já vem com esse kit no card
  ("✦ Prompts para criar no Google"). Em qualquer post dá para pedir o kit no botão "✦ Prompts p/ criar no Google".

### Conta Google PRO (Ajustes → Conta Google PRO)
- Cole a chave do Gemini criada em aistudio.google.com/apikey com herupuassistencia@gmail.com (projeto **sem faturamento**).
- Texto (roteiros, legendas, versões por conta) usa essa chave primeiro; se falhar, as IAs grátis de sempre.
- Fundos novos com o modelo de imagem do Gemini (até N por dia). Se a chave grátis não tiver cota de imagem ("limit: 0"),
  pausa sozinho por 24 h e usa Drive/modelos/Pexels, sem custo. Chave guardada em `dados/gemini-pro.json` (600).
- Flow/Veo não tem API para os créditos do plano: gere no Flow, salve nas pastas do Drive (conectado com a conta PRO) e o piloto usa.
Os dados ficam em `dados/` (fora do Git). Faça backup dessa pasta junto com o `.env`.

### Estratégia viral (aba ✦ Estratégia)
- **Diagnóstico:** a IA lê os números reais do Instagram e dos links e diz o que trava o alcance e o que fazer em 7 dias.
- **Plano da semana:** cria rascunhos com formato (Reels/carrossel/imagem/story), gancho, roteiro cena a cena, ideia de arte
  e legenda, sem repetir o que já foi publicado. O conhecimento da IA (produtos e regras de viralização) fica em `estrategia.js`.
- **Links rastreáveis:** `https://ia.herupusistemas.com.br/r/<nome>` conta cada clique e leva ao destino (cadastro, app, WhatsApp).

## Equipe de agentes (tela Agentes)
Painel em `/agentes.html`, com a mesma senha do Marketing. O **chefe** divide o pedido entre pesquisador, secretário, energia solar,
segurança, sistemas, marketing, plataforma, computador e programador, e junta tudo numa resposta. Código em `agentes.js`; dados em `dados/agentes.json`.
- **Saber:** o que você ensina (preços, serviços, regras) e a memória sobre você. **Agenda:** lembretes.
- Nenhum agente publica, envia ou compra: no Marketing eles só criam rascunho.

## Visual
Núcleo azul com a juba de circuitos verde neon do Leão (`site/juba.js`), que reage à voz; cores em `site/estilo.css` (variáveis no topo).
No computador a tela abre em três colunas. O painel da direita mostra só dados reais: cérebro que respondeu, tempo até falar, PC, equipe e lembrete.

## Voz própria
`sudo bash ferramentas/instalar-voz.sh` instala duas vozes em `/opt/herupu-voz` (Alex, mais natural; Faber, mais rápida). O servidor mede a velocidade
ao ligar e escolhe sozinho; em Ajustes → Voz dá para ouvir e trocar. A Antonio (Microsoft) fica de reserva: o serviço grátis dela falha com frequência.

## Cérebros (Agentes → Cérebro)
- **Conversa em tempo real** (`conversa.js`): ele fala cada frase enquanto ainda pensa no resto. Precisa entrar uma vez na tela Agentes em cada aparelho.
- **NVIDIA** ou **Gemini** primeiro; se um demorar ou falhar, o outro responde, e depois as IAs grátis de sempre. **Comparar** mede os dois.
- A chave da NVIDIA é de teste: só conversa e agentes do dono; o marketing não usa.
- **Claude** opcional e pago, só para o agente Programador, com teto mensal. Chaves em `dados/cerebros.json` (permissão 600, fora do Git).

## HERUPU no PC (Windows)
Agentes → PC → **Ligar um computador**: baixe o instalador no PC e digite o código (10 minutos, uso único). Precisa do Node.js.
O PC abre a conexão; nenhuma porta fica aberta. Permissões em `%USERPROFILE%\.herupu-pc\config.json`: "sempre", "perguntar" ou "nunca".
Sem o acesso total, rodar comandos sempre pede o Sim na tela do PC e os arquivos ficam só em `HERUPU-Projetos`. Com o **acesso total** (ligado só no PC, menu do ícone), valem todas as pastas e comandos; o que é sério ainda pergunta. Código: `pc.js` (servidor) e `site/pc/herupu-pc.js` (PC).

## App Android (pasta android/)
Kotlin puro, abre https://ia.herupusistemas.com.br e entrega ao site a ponte `HerupuNativo`:
abrir apps, música (Spotify/YouTube Music), alarme, timer, lanterna, volume, Acessibilidade (tocar, escrever, rolar,
voltar, ler a tela), palavra de chamada em segundo plano e esfera flutuante. Nunca age em apps de banco nem toca em
pagamento/apagar. Gerar: `cd android && ./gradlew assembleRelease` (SDK Android 35). O APK pronto fica em
`site/HERUPU.apk` → https://ia.herupusistemas.com.br/HERUPU.apk. O celular vira um aparelho do HERUPU (`Ligacao.kt`) e usa a tela em passos (`Piloto.kt`)
A chave de assinatura (android/assinatura) precisa ser a mesma em toda versão, senão o Android não atualiza por cima.

## Piloto automático (posts sozinhos, 3 por dia)
Aba **🤖 Piloto** do painel de marketing.

- Escolha os horários (padrão 09:00 Reel, 13:00 arte, 19:30 Reel), o foco de cada um e as redes (Instagram, Facebook, TikTok).
- O HERUPU monta sozinho os posts de **hoje e amanhã**, um a cada 10 minutos: roteiro e legenda pela IA grátis,
  arte ou Reel no estúdio (ffmpeg + voz do Antonio) e agenda. Não usa o Claude nem navegador.
- **Aprovação:** "Publicar sozinho" agenda direto; "Esperar eu aprovar" deixa como rascunho.
- **Modelos:** envie em "Meus modelos" as imagens e vídeos já criados (Gemini, Flow, Canva). Cada post usa um modelo
  diferente como fundo (o menos usado), com texto, chamada e narração novos. Vídeos são convertidos para 9:16 sem som.
- **Nunca repete:** passa pela mesma trava de legenda/imagem repetida dos posts manuais.
- **TikTok** só recebe vídeo: nos posts de arte, o piloto gera também um vídeo curto narrado só para o TikTok.
  Enquanto o app do TikTok não passa na auditoria, o TikTok só aceita os vídeos como **privados**.
- Conectar o TikTok: Ajustes → Chaves do app do TikTok → Conectar TikTok.

## Google Drive
Ajustes → Google Drive → Conectar. Depois disso o agente:
- **Busca os modelos no Drive** (a cada 6 h ou em "Sincronizar agora"): pasta "HERUPU Marketing - Lançamento Nacional"
  e a pasta criada por ele "HERUPU LEGENDÁRIO / Modelos / <segmento>" (com subpasta "Fundos limpos").
  Segmento e tipo vêm do nome da pasta/arquivo (cliente, técnico/modalidades, solar, segurança, programação).
  Imagens fora de "Fundos limpos" são artes prontas (entram inteiras no Reel). Pastas "versão antiga" são ignoradas.
  Apagou ou moveu no Drive → sai dos modelos na próxima sincronização.
- **Salva no Drive** tudo que cria: "HERUPU LEGENDÁRIO / Posts gerados / AAAA-MM".

## Editor de vídeo IA (aba 🎬 Editor do Marketing)
**Criar vídeo com IA (sem enviar nada):** escreva o tema (ex.: o nome do serviço ou do chamado) ou toque em **Sugerir temas com IA**,
escolha a duração e toque em **Gerar vídeo completo com IA**. A IA escreve o roteiro, o Antonio narra, as cenas saem das animações
e de vídeos reais grátis (Pixabay, se a chave estiver em Ajustes), a legenda usa o texto exato do roteiro, a trilha é criada no servidor
e o Leão HERUPU fecha o vídeo.

**Ou edite um vídeo seu:**
Grave o vídeo bruto no celular e envie pela aba **🎬 Editor**. O HERUPU devolve o Reels pronto, no próprio servidor, grátis e sem Claude:
corta as pausas, legenda palavra por palavra (palavra falada em destaque), zoom nos cortes, gancho no início, selo HERUPU,
trilha que abaixa quando você fala, animações dos comandos `/animar` e o Leão HERUPU no fim. Depois é só tocar em
**Criar post com este vídeo** (a IA já deixa a legenda pronta) e seguir como qualquer Reel.

Comandos (um por linha, no campo Comandos):
```
/animar mapa-rota 0:12 Técnico a caminho · Chega em 15 min
/animar jornal HERUPU chega ao Brasil inteiro
/animar lista Por que instalar câmeras: Proteção 24h; Ver pelo celular; Alarme no app
/animar desmonta Sistema solar: Placas; Inversor; Cabos; Quadro
/animar pagina-3d Peça o técnico pelo app
gancho: Seu celular pode te dar serviço hoje
chamada: Baixe o HERUPU Cliente
sem trilha · sem cortes · sem zoom · sem legenda · sem leão · legenda amarela
```
Sem tempo e sem texto, a IA escolhe onde a animação entra e escreve o texto. Trilhas: envie MP3 sem direitos autorais na própria aba.

Instalação (uma vez) — transcrição com faster-whisper num ambiente Python só dele:
```
sudo apt-get install -y ffmpeg python3-venv
sudo python3 -m venv /opt/herupu-whisper
sudo /opt/herupu-whisper/bin/pip install faster-whisper
```
Na primeira edição o modelo `small` (~460 MB) é baixado sozinho. 1 minuto de vídeo leva alguns minutos (um vídeo por vez).
Opcional no `.env`: `EDITOR_WHISPER_MODELO=base` (mais rápido, menos preciso), `EDITOR_SILENCIO_DB=-35`, `EDITOR_SILENCIO_SEG=0.5`.

## Ouvido sempre ligado e camisas

- `ouvido.js` + `ferramentas/ouvir.py`: transcrevem a fala dentro do servidor (cerca de 1,4 GB de memória). O áudio não é gravado. No navegador, `site/ouvido.js` manda só os trechos com fala. O botão **DESLIGAR ESCUTA** desliga o microfone.
- `camisas.js`: agente Estampas, mockup frente e costas e arquivo da estampa em PNG transparente de 3500 px. Fontes em `marca/fontes` (licença OFL).
- Atualizar, no Termius: `bash /opt/HERUPU-SERVIDOR/ferramentas/atualizar.sh`

## HERUPU no Windows (mouse e teclado)

- `site/pc/instalar-herupu-pc.cmd` baixa `HERUPU.cs` e `herupu-pc.js` e monta o `HERUPU.exe` no próprio PC, em `%LOCALAPPDATA%\HERUPU-PC`. Registro em `registro.txt`, na mesma pasta.
- `piloto.js` (servidor) lê a janela e pede os passos. Quem decide o que pode é o PC: enviar, publicar, comprar, pagar, apagar e instalar sempre perguntam; senha, banco e terminal são recusados.
- Parar: Esc, mexer o mouse, dizer "pare" ou menu do ícone perto do relógio.
- Permissões em `%USERPROFILE%\.herupu-pc\config.json`.

## Atendimento no WhatsApp (3 agentes)

- `atendimento.js` + `site/atendimento.html`: Comercial, Negociação e Clientes. Preço só da tabela, total calculado no código, horário só da agenda. Começa em modo "aprovar".
- Webhook da Meta: `/api/whatsapp` (assinatura conferida com a chave secreta do app). Chaves em `dados/whatsapp.json`, conversas em `dados/atendimento.json`.
- Não usa a chave de teste da NVIDIA: clientes passam pelo Gemini e pelas IAs de reserva.

## Programa do Windows com janela própria

- `HERUPU.exe` (montado no PC a partir de `site/pc/HERUPU.cs`) abre a mesma tela do servidor em janela própria, com o WebView2 da Microsoft (`site/pc/janela`, licença junto). Fechar no X deixa a esfera flutuante ouvindo; "Sair", no ícone perto do relógio, desliga.
- Entrou com a senha uma vez, o PC se liga sozinho, sem código. Sem o WebView2, abre pelo Edge.
- `site/casca.js`: Agentes, Atendimento e Marketing abrem dentro da tela principal, para a conversa por voz não parar.
