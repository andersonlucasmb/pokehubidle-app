# PokeHubIdle (app para celular e PC)

App próprio do PokeHubIdle: as 4 contas do PokeIdle conectadas direto do celular Android, sem
depender do PC. Depois da viagem, o mesmo código vira também a versão de PC.

Não oficial. Sem ligação com o Pokeidle.io nem com a The Pokémon Company.

## Como está organizado

| Pasta | O que tem |
| --- | --- |
| `nucleo/` | A parte do hub que não depende de plataforma: conexão leve das contas, Guardião, Onde caçar, reabastecer, avisos, lembrete de VPN. Roda igual no Node e na WebView do Android. |
| `adaptadores/node/` | O que o Node precisa para rodar o núcleo: conexão com o jogo (pacote `ws`) e armazém numa pasta. |
| `web/` | As telas do app (na etapa 1, só a conferência do núcleo). |
| `android/` | O projeto Android (Capacitor). |
| `tests/` | Os testes do núcleo, vindos do hub. |
| `ferramentas/` | Montar a pasta `www/` e conferir os dados do jogo no PC. |
| `desktop/` | A versão de PC (Electron): faz o papel da parte nativa do Android. |

O núcleo veio do PokeHubIdle 1.1.2 (`pokeidle-hub`). Arquivos que mudaram para rodar fora do Electron:
`hub.js`, `sessao.js`, `hunt/jogo-online.js`, `hunt/consulta.js`; novos: `emissor.js`, `armazem.js`.

## Versão de PC

O mesmo app roda no PC (Electron), com as mesmas telas e o mesmo núcleo: `iniciar-pc.bat` (na
primeira vez ele instala o necessário). Use um ou outro: cada conta aceita uma conexão só, então feche o
hub antigo e não deixe o celular ligado nas mesmas contas ao mesmo tempo. No PC a sessão fica no cofre
do Windows; as lives tocam em janelas escondidas, com o som da janela desligado.

## Visual e temas

- O visual é o do hub do PC: xadrez, madeira, visor creme, letra pixelada (Pixelify Sans) nos títulos e Atkinson Hyperlegible no texto. As duas letras vêm em `web/fontes/`, com as licenças.
- Os seis temas do hub (PokeIdle, PokeIdle escuro, Clássico, Campeonato, Mística e Pokébola) ficam em `web/tema.css`, com as mesmas cores; a escolha fica em Ajustes > Tema.
- A marca (emblema "Visor PH") sai de `ferramentas/marca.py`, que gera o ícone e a tela de abertura do Android, o ícone do PC e os SVG da tela.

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
- **Hunt melhor que a de agora**: conferida a cada 30 min por conta; a troca é sempre você quem faz.
- **Novidades** e **Relatar um problema** (sem sessões, senhas, e-mails nem nicks) em Ajustes.

## Regras que continuam valendo

As mesmas do hub do PC: sem VPN, VPS ou proxy; até 4 contas por pessoa, rede e aparelho; login
sempre feito por você; a sessão das contas só no cofre do aparelho, nunca em log, tela, backup ou
repositório; diamantes nunca gastos; troca de hunt só com o seu toque; nada de código ou dados do
jogo no repositório (o app baixa os dados públicos do site na hora).
