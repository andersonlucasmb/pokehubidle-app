# PokeHubIdle (app para celular)

Feito por **Anderson Lucas Moreira** (PernasTortas no PokeIdle) · contato: [andersonlucasmb@gmail.com](mailto:andersonlucasmb@gmail.com)

App para celular Android que mantém as suas contas do PokeIdle caçando **sem abrir o jogo**, direto do celular,
sem depender do PC: o farm das contas, Onde caçar, as Lives e o Reabastecer de poções e bolas.
No PC, use o [PokeHubIdle](https://github.com/andersonlucasmb/PokeHubIdle), que tem tudo
(mercado, vitrine, Bolsa, galeria, Passe, chocadeira, Torre, Guerra, objetivos, finanças, Discord e Telegram).

> **Projeto não oficial, feito por um jogador.** Não tem ligação, patrocínio nem aprovação do Pokeidle.io (FASI Sistemas e Tecnologias), não é o Idle Hub nem o Deck oficiais do jogo, e não tem ligação com a Nintendo, a Game Freak, a Creatures ou a The Pokémon Company. Este repositório não traz imagens, código nem dados do jogo.

## Instalar

1. Na página de **versões** ([Releases](https://github.com/andersonlucasmb/pokehubidle-app/releases)), baixe `PokeHubIdle-<versão>.apk` no celular.
2. Abra o arquivo. O Android vai pedir para **permitir instalar apps desta fonte** (o navegador ou o gerenciador de arquivos): permita só para isso.
3. O **Play Protect** pode avisar que o app é desconhecido (ele não está na Play Store). Toque em **Mais detalhes › Instalar mesmo assim**. O código está todo aqui para quem quiser conferir, e cada versão publica o SHA-256 do APK.
4. Nas próximas versões, o app avisa e o botão **Ajustes › Versão e novidades › Baixar o APK** baixa a nova; instale por cima (o login continua). Instalar é sempre você.

No Redmi/Xiaomi (MIUI): em **Ajustes › Tela apagada**, deixe a bateria "Sem restrições" e o Início automático ligado, para o Android não fechar o app com a tela apagada.

## O que faz e o que não faz

| Faz | Não faz (nunca) |
| --- | --- |
| Mantém as contas caçando pela conexão leve, com os mesmos comandos da tela do jogo | Responder a verificação de humano, fazer login ou resolver captcha por você |
| Avisa no celular o que pede a sua atenção (com o botão **Ver o jogo** na verificação de humano) | Gastar diamantes, comprar incubadora, lâmpada ou Passe Premium |
| Reabastece poções e bolas com ouro, dentro dos seus limites | Comprar no Mercado, anunciar, vender ou sacrificar pokémon |
| Toca as lives oficiais da Twitch e da Kick com um player de verdade, mudo | Assistir live sem player, resgatar pontos de canal por você |
| Mostra o Depot e a Coleção, os treinadores online e o ritmo de cada conta | Rodar em VPN, VPS ou proxy; passar de 4 contas |

## Regras do jogo que valem para você

Termos do PokeIdle, versão de 14/12/2026 (vale sempre o que está nos [Termos](https://pokeidle.io/terms)):

- **Até 4 contas por pessoa, somando o celular e o PC.** Na mesma rede, no máximo 4 conectadas ao mesmo tempo; mais de 4 no mesmo aparelho conta como multiconta. Se o hub do PC e o app do celular estão na mesma casa, eles somam.
- **Grupo de Vínculo:** as suas contas precisam estar declaradas no Grupo de Vínculo do jogo. O app pergunta antes de cada conta nova.
- **Sem VPN, VPS ou proxy.** O app avisa quando o Android mostra uma VPN, mas não troca a sua rede.
- **Verificação de humano:** quando o jogo pede, as ações daquela conta param até você confirmar no jogo. O app para de mandar comandos por ela e avisa; quem confirma é você.

Na primeira abertura, o app mostra essas regras e pede que você confirme que leu.

## Novo na 2.1

- Verificação de humano com aviso e botão **Ver o jogo**; o app não manda nada pela conta até você confirmar.
- Avisos de limite de 4 contas (celular + PC na mesma rede) e de conta aberta nos dois.
- **Depot N / 5.000** e Coleção no cartão, com aviso em 95%.
- **Drops raros:** a lista vem do jogo e você escolhe quais avisam.
- **Treinadores online** no topo, com pessoas diferentes e o recorde.
- **Ajustes** com um resumo em cada seção; **Aplicar em todas as contas** nas automações; **Todas na conexão leve** com um botão.
- **Cartão da conta** com o pokémon em campo (quem desmaiou fica com um X), nível, sessão, custos e Depot, e você escolhe o que aparece.
- **Lives** em outras contas (4 no total no celular, cada conta com o próprio login), prioridade por canal (sub primeiro), **"Lives 3/4 contando"** na notificação e aviso de live parada há 15 min.
- Telas revistas para celular pequeno, deitado e com fonte grande.

## Como está organizado

| Pasta | O que tem |
| --- | --- |
| `nucleo/` | A parte do hub que não depende de plataforma: conexão leve das contas, Guardião, Onde caçar, reabastecer, avisos, lembrete de VPN. Roda igual no Node e na WebView do Android. |
| `adaptadores/node/` | O que o Node precisa para rodar o núcleo: conexão com o jogo (pacote `ws`) e armazém numa pasta. |
| `web/` | As telas do app: Contas, Onde caçar, Lives e Ajustes. |
| `android/` | O projeto Android (Capacitor). |
| `tests/` | Os testes do núcleo, vindos do hub. |
| `ferramentas/` | Montar a pasta `www/` e conferir os dados do jogo no PC. |

O núcleo veio do PokeHubIdle 1.1.2 (`pokeidle-hub`). Arquivos que mudaram para rodar fora do Electron:
`hub.js`, `sessao.js`, `hunt/jogo-online.js`, `hunt/consulta.js`; novos: `emissor.js`, `armazem.js`.

## Visual e temas

- O visual é o do hub do PC: xadrez, madeira, visor creme, letra pixelada (Pixelify Sans) nos títulos e Atkinson Hyperlegible no texto. As duas letras vêm em `web/fontes/`, com as licenças.
- Os seis temas do hub (PokeIdle, PokeIdle escuro, Clássico, Campeonato, Mística e Pokébola) ficam em `web/tema.css`, com as mesmas cores; a escolha fica em Ajustes > Tema.
- A marca (emblema "Visor PH") sai de `ferramentas/marca.py`, que gera o ícone e a tela de abertura do Android e os SVG da tela.

## Comandos

```
npm install
npm test               # testes do núcleo
npm run conferir-jogo  # baixa os dados públicos do jogo para uma pasta temporária e confere
npm run web            # monta www/ (telas + núcleo)
```

## APK pelo GitHub Actions

Cada envio para a `main` roda os testes e gera o APK de teste, que fica para baixar na aba
**Actions** do repositório (seção *Artifacts*).

O APK de teste muda de assinatura a cada build: para instalar um novo, desinstale o anterior.
Para atualizar por cima sem perder o login, o APK precisa ser assinado sempre com a mesma chave.
A chave é criada uma vez, no seu PC, com a sua senha, e fica só nos segredos do GitHub:

1. Gerar a chave (pede a senha que você escolher):
   `keytool -genkeypair -v -keystore pokehubidle.jks -alias pokehubidle -keyalg RSA -keysize 4096 -validity 10000`
2. Guardar `pokehubidle.jks` fora da pasta do projeto, com backup. Sem ela, nenhuma atualização instala por cima.
3. No GitHub: *Settings > Secrets and variables > Actions*, criar:
   `POKEHUB_KEYSTORE_BASE64` (o arquivo em base64), `POKEHUB_KEYSTORE_SENHA`, `POKEHUB_CHAVE_ALIAS` (`pokehubidle`), `POKEHUB_CHAVE_SENHA`.

Com os segredos, o Actions gera também o APK assinado; numa tag `v*`, publica numa Release com o SHA-256.

## Publicar uma versão

1. Suba `version` no `package.json` e escreva o que mudou em `NOVIDADES_APP` (`nucleo/app/versoes.js`); um teste confere que a versão está lá.
2. Commit, push e a tag da versão: `git tag v1.0.0` e `git push origin v1.0.0`.
3. O Actions confere que a tag é a versão do `package.json`, roda os testes, gera o APK assinado e publica na página de versões (*Releases*) com as Novidades e o SHA-256.
4. O app confere a última versão a cada 12 h (Ajustes > Versão e novidades) e avisa uma vez; baixar e instalar é sempre você.

## O que a 1.0 tem além do hub de celular

- **Parar tudo** no topo: nenhum comando sai para o jogo até você tocar em Retomar.
- **Atividade** (aba Contas): os últimos 60 avisos.
- **Detalhes da conta**: caça ao vivo, bônus de XP, próximo nível, chance de captura e de shiny, **Planejar a ausência** e as **automações do jogo** (bola, poção e revive; bola só com VIP).
- **Novidades** e **Relatar um problema** (sem sessões, senhas, e-mails nem nicks) em Ajustes.

## Regras que continuam valendo

As mesmas do hub do PC: sem VPN, VPS ou proxy; até 4 contas por pessoa, rede e aparelho; login
sempre feito por você; a sessão das contas só no cofre do aparelho, nunca em log, tela, backup ou
repositório; diamantes nunca gastos; troca de hunt só com o seu toque; nada de código ou dados do
jogo no repositório (o app baixa os dados públicos do site na hora).
